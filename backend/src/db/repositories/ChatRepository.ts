import { query } from '../postgres';

// ─── Interfaces ──────────────────────────────────────────────────────────────

export interface ChatMessageRow {
  id: string;
  session_id: string;
  sender_id: string | null;
  sender_guest_id: string | null;
  sender_name: string | null;
  sender_role: string;
  message_type: 'text' | 'file' | 'system' | 'ai_suggestion';
  content: string | null;
  file_id: string | null;
  metadata: Record<string, unknown> | null;
  sent_at: Date;
  delivered: boolean;
}

export interface SaveMessageData {
  sessionId: string;
  senderId?: string | null;
  senderGuestId?: string | null;
  senderName?: string | null;
  senderRole: string;
  messageType?: 'text' | 'file' | 'system' | 'ai_suggestion';
  content?: string | null;
  fileId?: string | null;
  metadata?: Record<string, unknown> | null;
}

// ─── Repository ───────────────────────────────────────────────────────────────

export class ChatRepository {
  /**
   * Insert a new chat message into the chat_messages table.
   */
  async saveMessage(data: SaveMessageData): Promise<ChatMessageRow> {
    const {
      sessionId,
      senderId = null,
      senderGuestId = null,
      senderName = null,
      senderRole,
      messageType = 'text',
      content = null,
      fileId = null,
      metadata = null,
    } = data;

    const result = await query<ChatMessageRow>(
      `INSERT INTO chat_messages
         (session_id, sender_id, sender_guest_id, sender_name, sender_role,
          message_type, content, file_id, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        sessionId,
        senderId,
        senderGuestId,
        senderName,
        senderRole,
        messageType,
        content,
        fileId,
        metadata ? JSON.stringify(metadata) : null,
      ]
    );

    return result.rows[0];
  }

  /**
   * Retrieve all messages for a session, ordered by sent_at ASC.
   * Optionally filter to messages sent after a given timestamp (for pagination/replay).
   */
  async getSessionMessages(
    sessionId: string,
    afterTimestamp?: Date
  ): Promise<ChatMessageRow[]> {
    if (afterTimestamp) {
      const result = await query<ChatMessageRow>(
        `SELECT * FROM chat_messages
         WHERE session_id = $1 AND sent_at > $2
         ORDER BY sent_at ASC`,
        [sessionId, afterTimestamp]
      );
      return result.rows;
    }

    const result = await query<ChatMessageRow>(
      `SELECT * FROM chat_messages
       WHERE session_id = $1
       ORDER BY sent_at ASC`,
      [sessionId]
    );
    return result.rows;
  }
}

export const chatRepository = new ChatRepository();
