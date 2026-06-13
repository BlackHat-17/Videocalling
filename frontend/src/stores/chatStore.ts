import { create } from 'zustand';

export interface ChatMessage {
  id: string;
  sessionId?: string;
  senderId?: string;
  senderGuestId?: string;
  senderName: string;
  senderRole: string;
  messageType: string;
  content?: string;
  sentAt: string;
  fileId?: string;
  metadata?: Record<string, unknown>;
}

interface ChatState {
  messages: ChatMessage[];
  addMessage: (m: ChatMessage) => void;
  setMessages: (msgs: ChatMessage[]) => void;
  clear: () => void;
  /** Backward-compat alias */
  clearMessages: () => void;
}

export const useChatStore = create<ChatState>((set) => ({
  messages: [],
  addMessage: (m) =>
    set((s) => ({ messages: [...s.messages, m] })),
  setMessages: (messages) => set({ messages }),
  clear: () => set({ messages: [] }),
  clearMessages: () => set({ messages: [] }),
}));
