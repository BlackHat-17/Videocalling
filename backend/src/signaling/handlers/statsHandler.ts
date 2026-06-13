/**
 * Stats Handler — receives WebRTC quality stats and persists them.
 * Also forwards stats to the AI service (fire-and-forget).
 */
import type { Server, Socket } from 'socket.io';
import { pool } from '../../db/postgres';
import { config } from '../../shared/config';
import { logger } from '../../shared/logger';

export interface NetworkStats {
  packetLoss: number;
  rtt: number;
  jitter: number;
  bitrate: number;
  frameDropRate: number;
}

export function registerStatsHandler(_io: Server, socket: Socket): void {

  // ── stats:report ────────────────────────────────────────────────────────────
  socket.on(
    'stats:report',
    async (payload: {
      sessionId: string;
      participantId: string;
      stats: NetworkStats;
    }) => {
      try {
        const { sessionId, participantId, stats } = payload;
        const { packetLoss, rtt, jitter, bitrate, frameDropRate } = stats;

        // Insert into network_quality_events
        await pool.query(
          `INSERT INTO network_quality_events
             (session_id, participant_id, packet_loss_pct, rtt_ms, jitter_ms, bitrate_kbps, frame_drop_rate)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [sessionId, participantId ?? null, packetLoss, rtt, jitter, bitrate, frameDropRate]
        );

        // POST to AI service — on success, emit quality:changed to the room
        const aiServiceUrl = `${process.env.AI_SERVICE_URL ?? 'http://ai-service:8000'}/api/ai/network-stats`;
        fetch(aiServiceUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, participantId, stats }),
          signal: AbortSignal.timeout(5000),
        }).then(async (res) => {
          if (res.ok) {
            const data = await res.json() as { profile?: string; cooldown_active?: boolean; score?: number };
            if (data.profile && !data.cooldown_active) {
              // Emit quality:changed to the session room via internal broadcast
              fetch(`http://localhost:${process.env.SIGNALING_PORT ?? 4001}/internal/broadcast`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  sessionId,
                  event: 'quality:changed',
                  data: { participantId, profile: data.profile, score: data.score },
                }),
              }).catch(() => {});
            }
          }
        }).catch((err: Error) => {
          logger.warn({ service: 'signaling', message: 'AI network-stats call failed', error: err.message });
        });
      } catch (err) {
        logger.error({
          service: 'signaling',
          message: 'stats:report error',
          error: (err as Error).message,
        });
      }
    }
  );
}
