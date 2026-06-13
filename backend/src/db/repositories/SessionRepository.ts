import { pool } from "../../db/postgres";

// ─── Interfaces ──────────────────────────────────────────────────────────────

export interface Session {
  id: string;
  agent_id: string;
  title: string | null;
  status: "waiting" | "active" | "ended" | "abandoned";
  invite_token: string;
  token_expires_at: Date;
  token_single_use: boolean;
  token_used: boolean;
  started_at: Date | null;
  ended_at: Date | null;
  duration_seconds: number | null;
  mediasoup_router_id: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface SessionWithParticipantCount extends Session {
  participant_count: number;
}

export interface SessionParticipant {
  id: string;
  session_id: string;
  user_id: string | null;
  guest_id: string | null;
  display_name: string | null;
  role: "agent" | "customer";
  joined_at: Date;
  left_at: Date | null;
  duration_seconds: number | null;
  reconnect_count: number;
  socket_id: string | null;
  is_active: boolean;
}

export interface AddParticipantData {
  sessionId: string;
  userId?: string | null;
  guestId?: string | null;
  displayName?: string | null;
  role: "agent" | "customer";
}

export interface UpdateParticipantData {
  leftAt?: Date | null;
  durationSeconds?: number | null;
  isActive?: boolean;
}

export interface UpdateStatusData {
  startedAt?: Date | null;
  endedAt?: Date | null;
  durationSeconds?: number | null;
}

export interface PaginationOptions {
  page: number;
  limit: number;
}

// ─── Repository ───────────────────────────────────────────────────────────────

export class SessionRepository {
  /**
   * Create a new session record.
   */
  async create(
    agentId: string,
    inviteToken: string,
    tokenExpiresAt: Date,
    title?: string
  ): Promise<Session> {
    const result = await pool.query<Session>(
      `INSERT INTO sessions (agent_id, title, invite_token, token_expires_at)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [agentId, title ?? null, inviteToken, tokenExpiresAt]
    );
    return result.rows[0];
  }

  /**
   * Find a session by ID, including active participant count.
   */
  async findById(id: string): Promise<SessionWithParticipantCount | null> {
    const result = await pool.query<SessionWithParticipantCount>(
      `SELECT s.*,
              COALESCE(p.cnt, 0)::integer AS participant_count
       FROM sessions s
       LEFT JOIN (
         SELECT session_id, COUNT(*) AS cnt
         FROM session_participants
         WHERE is_active = true
         GROUP BY session_id
       ) p ON p.session_id = s.id
       WHERE s.id = $1`,
      [id]
    );
    return result.rows[0] ?? null;
  }

  /**
   * Find sessions belonging to an agent (paginated).
   */
  async findByAgent(
    agentId: string,
    { page, limit }: PaginationOptions
  ): Promise<{ sessions: SessionWithParticipantCount[]; total: number }> {
    const offset = (page - 1) * limit;

    const [sessionsResult, countResult] = await Promise.all([
      pool.query<SessionWithParticipantCount>(
        `SELECT s.*,
                COALESCE(p.cnt, 0)::integer AS participant_count
         FROM sessions s
         LEFT JOIN (
           SELECT session_id, COUNT(*) AS cnt
           FROM session_participants
           GROUP BY session_id
         ) p ON p.session_id = s.id
         WHERE s.agent_id = $1
         ORDER BY s.created_at DESC
         LIMIT $2 OFFSET $3`,
        [agentId, limit, offset]
      ),
      pool.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM sessions WHERE agent_id = $1`,
        [agentId]
      ),
    ]);

    return {
      sessions: sessionsResult.rows,
      total: parseInt(countResult.rows[0]?.total ?? "0", 10),
    };
  }

  /**
   * Update session status and optional timestamps/duration.
   */
  async updateStatus(
    id: string,
    status: "waiting" | "active" | "ended" | "abandoned",
    data: UpdateStatusData = {}
  ): Promise<Session | null> {
    const result = await pool.query<Session>(
      `UPDATE sessions
       SET status            = $2,
           started_at        = COALESCE($3, started_at),
           ended_at          = COALESCE($4, ended_at),
           duration_seconds  = COALESCE($5, duration_seconds),
           updated_at        = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        status,
        data.startedAt ?? null,
        data.endedAt ?? null,
        data.durationSeconds ?? null,
      ]
    );
    return result.rows[0] ?? null;
  }

  /**
   * Add a participant to a session.
   */
  async addParticipant(data: AddParticipantData): Promise<SessionParticipant> {
    const { sessionId, userId, guestId, displayName, role } = data;
    const result = await pool.query<SessionParticipant>(
      `INSERT INTO session_participants (session_id, user_id, guest_id, display_name, role)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [sessionId, userId ?? null, guestId ?? null, displayName ?? null, role]
    );
    return result.rows[0];
  }

  /**
   * Update a participant record (leave time, duration, active flag).
   */
  async updateParticipant(
    id: string,
    data: UpdateParticipantData
  ): Promise<SessionParticipant | null> {
    const fields: string[] = [];
    const values: unknown[] = [id];
    let idx = 2;

    if (data.leftAt !== undefined) {
      fields.push(`left_at = $${idx++}`);
      values.push(data.leftAt);
    }
    if (data.durationSeconds !== undefined) {
      fields.push(`duration_seconds = $${idx++}`);
      values.push(data.durationSeconds);
    }
    if (data.isActive !== undefined) {
      fields.push(`is_active = $${idx++}`);
      values.push(data.isActive);
    }

    if (fields.length === 0) {
      return null;
    }

    const result = await pool.query<SessionParticipant>(
      `UPDATE session_participants
       SET ${fields.join(", ")}
       WHERE id = $1
       RETURNING *`,
      values
    );
    return result.rows[0] ?? null;
  }

  /**
   * Log a session event.
   */
  async logEvent(
    sessionId: string,
    participantId: string | null | undefined,
    eventType: string,
    eventData?: Record<string, unknown>
  ): Promise<void> {
    await pool.query(
      `INSERT INTO session_events (session_id, participant_id, event_type, event_data)
       VALUES ($1, $2, $3, $4)`,
      [sessionId, participantId ?? null, eventType, eventData ? JSON.stringify(eventData) : null]
    );
  }

  /**
   * Find a session by its invite token.
   */
  async findByInviteToken(token: string): Promise<Session | null> {
    const result = await pool.query<Session>(
      `SELECT * FROM sessions WHERE invite_token = $1`,
      [token]
    );
    return result.rows[0] ?? null;
  }

  /**
   * Fetch all participants for a session.
   */
  async findParticipants(sessionId: string): Promise<SessionParticipant[]> {
    const result = await pool.query<SessionParticipant>(
      `SELECT * FROM session_participants WHERE session_id = $1 ORDER BY joined_at ASC`,
      [sessionId]
    );
    return result.rows;
  }
}

export const sessionRepository = new SessionRepository();
