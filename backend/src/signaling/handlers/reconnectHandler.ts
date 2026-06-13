/**
 * Reconnect Handler — saves/restores session context in Redis for 30-second grace window.
 *
 * On disconnect: serialize participant's session context into Redis with 30s TTL.
 * On session:join with an existing participantId: check Redis, restore context and
 *   replay missed chat messages without emitting join events to the room.
 */
import type { Server, Socket } from 'socket.io';
import { redis } from '../../db/redis';
import { pool } from '../../db/postgres';
import { roomManager } from '../rooms/RoomManager';
import { logger } from '../../shared/logger';

const RECONNECT_TTL_SECONDS = 30;

interface ReconnectState {
  sessionId: string;
  producerIds: string[];
  consumerIds: string[];
  lastSeenAt: string; // ISO timestamp
}

export function registerReconnectHandler(io: Server, socket: Socket): void {

  // ── Disconnect: persist state to Redis ────────────────────────────────────
  socket.on('disconnect', async () => {
    const { userId } = socket.data.user;
    const participantId = roomManager.getParticipantId(socket.id);
    if (!participantId) return;

    // Find the session this socket was in
    let sessionId: string | undefined;
    for (const [sid, sockets] of roomManager.rooms.entries()) {
      if (sockets.has(socket.id)) {
        sessionId = sid;
        break;
      }
    }
    if (!sessionId) return;

    const resources = roomManager.getSessionResources(sessionId);

    const state: ReconnectState = {
      sessionId,
      producerIds: [...resources.producerIds],
      consumerIds: [...resources.consumerIds],
      lastSeenAt: new Date().toISOString(),
    };

    const key = `reconnect:${participantId}`;
    await redis
      .set(key, JSON.stringify(state), 'EX', RECONNECT_TTL_SECONDS)
      .catch((err) => {
        logger.error({
          service: 'signaling',
          message: 'Failed to persist reconnect state',
          error: (err as Error).message,
        });
      });

    logger.info({
      service: 'signaling',
      message: 'Reconnect state stored',
      participantId,
      sessionId,
      ttl: RECONNECT_TTL_SECONDS,
    });
  });

  // ── session:rejoin: restore context if reconnecting within grace window ───
  socket.on(
    'session:rejoin',
    async (
      payload: { sessionId: string; participantId: string },
      callback?: Function
    ) => {
      try {
        const { sessionId, participantId } = payload;

        const key = `reconnect:${participantId}`;
        const raw = await redis.get(key);

        if (!raw) {
          // No active reconnect window; fall through to normal join
          if (typeof callback === 'function') {
            callback({ reconnected: false, message: 'No active reconnect window' });
          }
          return;
        }

        const state: ReconnectState = JSON.parse(raw);

        if (state.sessionId !== sessionId) {
          if (typeof callback === 'function') {
            callback({ reconnected: false, message: 'Session mismatch' });
          }
          return;
        }

        // Restore room membership silently (no join event emitted to room)
        roomManager.joinRoom(sessionId, socket.id, participantId);
        socket.join(sessionId);

        // Delete the reconnect key so the grace window is consumed
        await redis.del(key);

        // Replay missed chat messages since lastSeenAt
        const missedMessages = await pool.query<{
          id: string;
          sender_name: string;
          sender_role: string;
          content: string;
          message_type: string;
          sent_at: Date;
          file_id: string | null;
        }>(
          `SELECT id, sender_name, sender_role, content, message_type, sent_at, file_id
           FROM chat_messages
           WHERE session_id = $1
             AND sent_at > $2
           ORDER BY sent_at ASC`,
          [sessionId, state.lastSeenAt]
        );

        logger.info({
          service: 'signaling',
          message: 'Participant reconnected — replaying missed messages',
          participantId,
          sessionId,
          missedCount: missedMessages.rowCount,
        });

        if (typeof callback === 'function') {
          callback({
            reconnected: true,
            previousProducerIds: state.producerIds,
            previousConsumerIds: state.consumerIds,
            missedMessages: missedMessages.rows,
          });
        }
      } catch (err) {
        logger.error({
          service: 'signaling',
          message: 'session:rejoin error',
          error: (err as Error).message,
        });
        if (typeof callback === 'function') {
          callback({ error: (err as Error).message });
        }
      }
    }
  );
}
