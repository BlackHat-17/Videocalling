import { Request, Response } from 'express';
import { pool } from '../../db/postgres';
import { logger } from '../../shared/logger';

export async function getLiveSessions(req: Request, res: Response): Promise<void> {
  try {
    const result = await pool.query(`
      SELECT s.id, s.title, s.status, s.created_at, s.started_at,
             u.email as agent_email, u.full_name as agent_name,
             COALESCE(p.cnt, 0)::integer as participant_count,
             EXTRACT(EPOCH FROM (NOW() - COALESCE(s.started_at, s.created_at)))::integer as duration_seconds,
             lq.quality_profile, lq.quality_score
      FROM sessions s
      LEFT JOIN users u ON u.id = s.agent_id
      LEFT JOIN (
        SELECT session_id, COUNT(*) as cnt
        FROM session_participants WHERE is_active=true
        GROUP BY session_id
      ) p ON p.session_id = s.id
      LEFT JOIN LATERAL (
        SELECT quality_profile, quality_score FROM network_quality_events
        WHERE session_id = s.id ORDER BY recorded_at DESC LIMIT 1
      ) lq ON true
      WHERE s.status IN ('waiting', 'active')
      ORDER BY s.created_at DESC
      LIMIT 50
    `);
    res.json({ sessions: result.rows });
  } catch (err) {
    logger.error({ service: 'admin', message: 'getLiveSessions error', error: (err as Error).message });
    res.status(500).json({ error: 'Internal server error' });
  }
}

export async function getAllSessions(req: Request, res: Response): Promise<void> {
  try {
    const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10));
    const limit = Math.min(100, parseInt(String(req.query.limit ?? '20'), 10));
    const offset = (page - 1) * limit;
    const status = req.query.status as string | undefined;
    const agent_id = req.query.agent_id as string | undefined;

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (status) { conditions.push(`s.status = $${params.length + 1}`); params.push(status); }
    if (agent_id) { conditions.push(`s.agent_id = $${params.length + 1}`); params.push(agent_id); }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

    const [sessionsResult, countResult] = await Promise.all([
      pool.query(
        `SELECT s.id, s.title, s.status, s.created_at, s.started_at, s.ended_at, s.duration_seconds,
                u.email as agent_email, u.full_name as agent_name
         FROM sessions s LEFT JOIN users u ON u.id = s.agent_id
         ${where} ORDER BY s.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
      ),
      pool.query(`SELECT COUNT(*)::text as total FROM sessions s ${where}`, params)
    ]);

    res.json({
      sessions: sessionsResult.rows,
      total: parseInt(countResult.rows[0]?.total ?? '0', 10),
      page, limit
    });
  } catch (err) {
    logger.error({ service: 'admin', message: 'getAllSessions error', error: (err as Error).message });
    res.status(500).json({ error: 'Internal server error' });
  }
}

export async function forceEndSession(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    await pool.query(
      "UPDATE sessions SET status='ended', ended_at=NOW(), updated_at=NOW() WHERE id=$1",
      [id]
    );
    res.json({ message: 'Session ended successfully' });
  } catch (err) {
    logger.error({ service: 'admin', message: 'forceEndSession error', error: (err as Error).message });
    res.status(500).json({ error: 'Internal server error' });
  }
}

export async function getMetrics(req: Request, res: Response): Promise<void> {
  try {
    const [activeSessions, activeParticipants] = await Promise.all([
      pool.query("SELECT COUNT(*)::text as count FROM sessions WHERE status IN ('waiting','active')"),
      pool.query("SELECT COUNT(*)::text as count FROM session_participants WHERE is_active=true"),
    ]);
    res.json({
      activeSessions: parseInt(activeSessions.rows[0]?.count ?? '0', 10),
      activeParticipants: parseInt(activeParticipants.rows[0]?.count ?? '0', 10),
      errorRate: 0,
    });
  } catch (err) {
    logger.error({ service: 'admin', message: 'getMetrics error', error: (err as Error).message });
    res.status(500).json({ error: 'Internal server error' });
  }
}

export async function getTicketMetrics(req: Request, res: Response): Promise<void> {
  try {
    const result = await pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE status = 'open')::integer as open_count,
        COUNT(*) FILTER (WHERE status = 'resolved')::integer as resolved_count,
        COUNT(*) FILTER (WHERE status = 'escalated')::integer as escalated_count,
        COUNT(*) FILTER (WHERE status = 'unresolved')::integer as unresolved_count,
        ROUND(AVG(EXTRACT(EPOCH FROM (resolved_at - created_at)) / 60) FILTER (WHERE resolved_at IS NOT NULL))::integer as avg_resolution_minutes
      FROM tickets
    `);
    res.json(result.rows[0]);
  } catch (err) {
    logger.error({ service: 'admin', message: 'getTicketMetrics error', error: (err as Error).message });
    res.status(500).json({ error: 'Internal server error' });
  }
}

export async function getAgentPerformance(req: Request, res: Response): Promise<void> {
  try {
    const result = await pool.query(`
      SELECT u.id, u.email, u.full_name,
             COUNT(DISTINCT s.id) as sessions_handled,
             ROUND(AVG(s.duration_seconds))::integer as avg_duration_seconds,
             COUNT(DISTINCT t.id) FILTER (WHERE t.status = 'escalated') as escalations
      FROM users u
      LEFT JOIN sessions s ON s.agent_id = u.id AND s.status = 'ended'
      LEFT JOIN tickets t ON t.agent_id = u.id
      WHERE u.role = 'agent'
      GROUP BY u.id, u.email, u.full_name
      ORDER BY sessions_handled DESC
    `);
    res.json({ agents: result.rows });
  } catch (err) {
    logger.error({ service: 'admin', message: 'getAgentPerformance error', error: (err as Error).message });
    res.status(500).json({ error: 'Internal server error' });
  }
}

export async function getRecordingsList(req: Request, res: Response): Promise<void> {
  try {
    const result = await pool.query(`
      SELECT r.id, r.session_id, r.status, r.start_time, r.end_time, r.duration_seconds,
             r.file_size_bytes, r.minio_key, s.title as session_title,
             u.email as agent_email
      FROM recordings r
      LEFT JOIN sessions s ON s.id = r.session_id
      LEFT JOIN users u ON u.id = s.agent_id
      ORDER BY r.created_at DESC
      LIMIT 100
    `);
    res.json({ recordings: result.rows });
  } catch (err) {
    logger.error({ service: 'admin', message: 'getRecordingsList error', error: (err as Error).message });
    res.status(500).json({ error: 'Internal server error' });
  }
}
