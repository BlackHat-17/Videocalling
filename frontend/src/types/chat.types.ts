export type MessageType = 'text' | 'file' | 'system' | 'ai_suggestion';

export interface ChatMessage {
  id: string;
  sessionId?: string;
  senderId?: string;
  senderGuestId?: string;
  senderName: string;
  senderRole: 'agent' | 'customer' | 'system';
  messageType: MessageType;
  content?: string;
  fileId?: string;
  metadata?: Record<string, unknown>;
  sentAt: string;
}

export interface FileAttachment {
  id: string;
  originalName: string;
  mimeType: string;
  fileSizeBytes: number;
  downloadUrl?: string;
}
