/**
 * Chat Handler — real-time message broadcasting with DB persistence.
 */
import type { Server, Socket } from 'socket.io';
import { pool } from '../../db/postgres';
import { logger } from '../../shared/logger';

export function registerChatHandler(io: Server, socket: Socket): void {

  // ── chat:message ────────────────────────────────────────────────────────────
  socket.on(
    'chat:message',
    async (payload: {
      sessionId: string;
      content: string;
      messageType?: 'text' | 'file' | 'system' | 'ai_suggestion';
    }) => {
      try {
        const { sessionId, content, messageType = 'text' } = payload;
        const { userId, role, email } = socket.data.user;

        // Sanitize content: strip HTML tags to prevent XSS
        const sanitizedContent = content.replace(/<[^>]*>/g, '');

        // Persist to PostgreSQL
        const result = await pool.query<{
          id: string;
          sent_at: Date;
        }>(
          `INSERT INTO chat_messages
             (session_id, sender_id, sender_name, sender_role, message_type, content)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, sent_at`,
          [sessionId, userId ?? null, email ?? null, role, messageType, sanitizedContent]
        );

        const { id, sent_at } = result.rows[0];

        // Broadcast to all session participants
        io.to(sessionId).emit('chat:message', {
          id,
          sessionId,
          senderId: userId,
          senderName: email,
          senderRole: role,
          content: sanitizedContent,
          messageType,
          sentAt: sent_at,
        });
      } catch (err) {
        logger.error({
          service: 'signaling',
          message: 'chat:message error',
          error: (err as Error).message,
        });
      }
    }
  );

  // ── chat:file ───────────────────────────────────────────────────────────────
  socket.on(
    'chat:file',
    async (payload: { sessionId: string; fileId: string }) => {
      try {
        const { sessionId, fileId } = payload;
        const { userId, role, email } = socket.data.user;

        // Verify the file belongs to this session
        const fileCheck = await pool.query<{ id: string; original_name: string; minio_key: string }>(
          `SELECT id, original_name, minio_key FROM session_files WHERE id = $1 AND session_id = $2`,
          [fileId, sessionId]
        );

        if (fileCheck.rowCount === 0) {
          logger.warn({
            service: 'signaling',
            message: 'chat:file — file not found in session',
            fileId,
            sessionId,
          });
          return;
        }

        const file = fileCheck.rows[0];

        // Insert a chat message of type 'file'
        const result = await pool.query<{ id: string; sent_at: Date }>(
          `INSERT INTO chat_messages
             (session_id, sender_id, sender_name, sender_role, message_type, content, file_id)
           VALUES ($1, $2, $3, $4, 'file', $5, $6)
           RETURNING id, sent_at`,
          [sessionId, userId ?? null, email ?? null, role, file.original_name, fileId]
        );

        const { id, sent_at } = result.rows[0];

        io.to(sessionId).emit('chat:message', {
          id,
          sessionId,
          senderId: userId,
          senderName: email,
          senderRole: role,
          content: file.original_name,
          messageType: 'file',
          fileId,
          sentAt: sent_at,
        });
      } catch (err) {
        logger.error({
          service: 'signaling',
          message: 'chat:file error',
          error: (err as Error).message,
        });
      }
    }
  );
}
