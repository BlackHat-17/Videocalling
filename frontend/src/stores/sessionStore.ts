import { create } from 'zustand';

export type SessionStatus = 'waiting' | 'active' | 'ended' | 'abandoned';

export interface Participant {
  id: string;
  sessionId?: string;
  userId?: string;
  guestId?: string;
  displayName: string;
  role: 'agent' | 'customer';
  isActive: boolean;
  joinedAt?: string;
  leftAt?: string;
  socketId?: string;
}

export interface Session {
  id: string;
  agentId: string;
  title: string | null;
  status: SessionStatus;
  inviteToken?: string;
  inviteUrl?: string;
  createdAt?: string;
  startedAt?: string;
  endedAt?: string;
}

interface SessionState {
  /** Current active session */
  session: Session | null;
  /** Alias for backward compat */
  currentSession: Session | null;
  participants: Participant[];
  setSession: (s: Session) => void;
  addParticipant: (p: Participant) => void;
  removeParticipant: (id: string) => void;
  updateParticipant: (id: string, updates: Partial<Participant>) => void;
  clearSession: () => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  session: null,
  currentSession: null,
  participants: [],
  setSession: (session) => set({ session, currentSession: session }),
  addParticipant: (p) =>
    set((s) => ({
      participants: [
        ...s.participants.filter((existing) => existing.id !== p.id),
        p,
      ],
    })),
  removeParticipant: (id) =>
    set((s) => ({ participants: s.participants.filter((p) => p.id !== id) })),
  updateParticipant: (id, updates) =>
    set((s) => ({
      participants: s.participants.map((p) =>
        p.id === id ? { ...p, ...updates } : p
      ),
    })),
  clearSession: () => set({ session: null, currentSession: null, participants: [] }),
}));
