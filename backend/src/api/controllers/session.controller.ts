import { Request, Response } from "express";
import crypto from "crypto";
import { v4 as uuidv4 } from "uuid";
import jwt from "jsonwebtoken";
import { sessionRepository } from "../../db/repositories/SessionRepository";
import { pool } from "../../db/postgres";
import { config } from "../../shared/config";
import { logger } from "../../shared/logger";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function generateInviteToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

// ─── Controllers ─────────────────────────────────────────────────────────────

/**
 * POST /api/sessions
 * Agent only — creates a new support session with a crypto invite token.
 */
export async function createSession(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const { title } = req.body as { title?: string };
  const agentId = req.user.userId;

  const sessionId = uuidv4();
  const inviteToken = generateInviteToken();
  const tokenExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // NOW + 24h

  // Insert session with explicit UUID
  const result = await pool.query(
    `INSERT INTO sessions (id, agent_id, title, invite_token, token_expires_at)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [sessionId, agentId, title ?? null, inviteToken, tokenExpiresAt]
  );

  const session = result.rows[0];

  const inviteUrl = `http://localhost:5173/join/${session.id}?token=${inviteToken}`;

  logger.info({
    service: "session",
    message: "Session created",
    sessionId: session.id,
    agentId,
  });

  res.status(201).json({
    session,
    inviteUrl,
  });
}

/**
 * GET /api/sessions
 * Agent — paginated list of sessions with participant counts.
 */
export async function listSessions(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10));
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? "20"), 10)));

  const { sessions, total } = await sessionRepository.findByAgent(req.user.userId, {
    page,
    limit,
  });

  res.json({
    sessions,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
}

/**
 * GET /api/sessions/:id
 * Any authenticated user — returns session + participants + duration.
 */
export async function getSession(req: Request, res: Response): Promise<void> {
  const { id } = req.params;

  const session = await sessionRepository.findById(id);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  const participants = await sessionRepository.findParticipants(id);

  res.json({ session, participants });
}

/**
 * POST /api/sessions/join
 * Public (no auth required) — validate token, create participant, issue short-lived JWT.
 */
export async function joinSession(req: Request, res: Response): Promise<void> {
  const { sessionId, token, displayName } = req.body as {
    sessionId?: string;
    token?: string;
    displayName?: string;
  };

  if (!sessionId || !token) {
    res.status(400).json({ error: "sessionId and token are required" });
    return;
  }

  // Fetch session by ID first, then verify token matches
  const session = await sessionRepository.findById(sessionId);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  if (session.invite_token !== token) {
    res.status(401).json({ error: "Invalid invite token" });
    return;
  }

  // Check expiry (410 Gone for expired tokens per Requirement 2.10)
  if (new Date(session.token_expires_at) < new Date()) {
    res.status(410).json({ error: "Invite token has expired" });
    return;
  }

  // Reject if session already ended
  if (session.status === "ended" || session.status === "abandoned") {
    res.status(410).json({ error: "Session has already ended" });
    return;
  }

  // Determine participant identity
  const existingUser = req.user; // optional — auth middleware not applied on this route
  const guestId = existingUser ? null : `guest-${uuidv4()}`;
  const userId = existingUser?.userId ?? null;
  const name = displayName ?? existingUser?.email ?? "Guest";

  const participant = await sessionRepository.addParticipant({
    sessionId: session.id,
    userId,
    guestId,
    displayName: name,
    role: "customer",
  });

  await sessionRepository.logEvent(session.id, participant.id, "join", {
    displayName: name,
    isGuest: !existingUser,
  });

  // Issue short-lived session token (2h)
  const sessionToken = jwt.sign(
    {
      participantId: participant.id,
      sessionId: session.id,
      role: "customer",
      userId: userId ?? guestId,
    },
    config.JWT_SECRET,
    { expiresIn: "2h", algorithm: "HS256" }
  );

  logger.info({
    service: "session",
    message: "Participant joined",
    sessionId: session.id,
    participantId: participant.id,
    isGuest: !existingUser,
  });

  res.json({
    sessionToken,
    session: {
      id: session.id,
      title: session.title,
      status: session.status,
      agent_id: session.agent_id,
    },
    participant,
  });
}

/**
 * DELETE /api/sessions/:id
 * Agent only — ends the session, logs the event.
 */
export async function endSession(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const { id } = req.params;

  const session = await sessionRepository.findById(id);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  // Only the owning agent may end a session
  if (session.agent_id !== req.user.userId) {
    res.status(403).json({ error: "You do not own this session" });
    return;
  }

  if (session.status === "ended" || session.status === "abandoned") {
    res.status(409).json({ error: "Session is already ended" });
    return;
  }

  const endedAt = new Date();
  const durationSeconds = session.started_at
    ? Math.floor((endedAt.getTime() - new Date(session.started_at).getTime()) / 1000)
    : null;

  const updated = await sessionRepository.updateStatus(id, "ended", {
    endedAt,
    durationSeconds: durationSeconds ?? undefined,
  });

  await sessionRepository.logEvent(id, null, "session_ended", {
    endedAt: endedAt.toISOString(),
    durationSeconds,
    endedBy: req.user.userId,
  });

  logger.info({
    service: "session",
    message: "Session ended",
    sessionId: id,
    agentId: req.user.userId,
    durationSeconds,
  });

  res.json({ session: updated });
}

/**
 * GET /api/sessions/:id/chat
 * Authenticated — returns all chat messages ordered by sent_at.
 */
export async function getSessionChat(req: Request, res: Response): Promise<void> {
  const { id } = req.params;

  const session = await sessionRepository.findById(id);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  const result = await pool.query(
    `SELECT cm.*,
            u.full_name AS sender_full_name,
            u.email     AS sender_email
     FROM chat_messages cm
     LEFT JOIN users u ON u.id = cm.sender_id
     WHERE cm.session_id = $1
     ORDER BY cm.sent_at ASC`,
    [id]
  );

  res.json({ messages: result.rows });
}

/**
 * GET /api/sessions/:id/files
 * Authenticated — returns all session files (minio_key returned; presigned URL deferred).
 */
export async function getSessionFiles(req: Request, res: Response): Promise<void> {
  const { id } = req.params;

  const session = await sessionRepository.findById(id);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  const result = await pool.query(
    `SELECT * FROM session_files WHERE session_id = $1 ORDER BY uploaded_at ASC`,
    [id]
  );

  res.json({ files: result.rows });
}

/**
 * GET /api/sessions/:id/summary
 * Authenticated — returns session_summaries row if exists, 404 if not.
 */
export async function getSessionSummary(req: Request, res: Response): Promise<void> {
  const { id } = req.params;

  const session = await sessionRepository.findById(id);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  const result = await pool.query(
    `SELECT * FROM session_summaries WHERE session_id = $1 LIMIT 1`,
    [id]
  );

  if (result.rows.length === 0) {
    res.status(404).json({ error: "Summary not yet available" });
    return;
  }

  res.json({ summary: result.rows[0] });
}

/**
 * GET /api/sessions/:id/transcript
 * Authenticated — returns session_transcripts ordered by start_time_ms.
 */
export async function getSessionTranscript(req: Request, res: Response): Promise<void> {
  const { id } = req.params;

  const session = await sessionRepository.findById(id);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  const result = await pool.query(
    `SELECT * FROM session_transcripts WHERE session_id = $1 ORDER BY start_time_ms ASC NULLS LAST`,
    [id]
  );

  res.json({ transcript: result.rows });
}

// ─── Cleanup Job ──────────────────────────────────────────────────────────────

/**
 * Runs every hour and marks expired waiting sessions as abandoned.
 */
export function startCleanupJob(): void {
  const INTERVAL_MS = 60 * 60 * 1000; // 1 hour

  const run = async () => {
    try {
      const result = await pool.query(
        `UPDATE sessions
         SET status     = 'abandoned',
             updated_at = NOW()
         WHERE status          = 'waiting'
           AND token_expires_at < NOW()
         RETURNING id`
      );
      if (result.rowCount && result.rowCount > 0) {
        logger.info({
          service: "session-cleanup",
          message: `Marked ${result.rowCount} session(s) as abandoned`,
        });
      }
    } catch (err) {
      logger.error({
        service: "session-cleanup",
        message: "Cleanup job error",
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  // Run immediately on startup, then on interval
  void run();
  setInterval(() => void run(), INTERVAL_MS);

  logger.info({ service: "session-cleanup", message: "Cleanup job started (interval: 1h)" });
}
