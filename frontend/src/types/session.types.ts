export type SessionStatus = 'waiting' | 'active' | 'ended' | 'abandoned';

export interface Session {
  id: string;
  agentId: string;
  title?: string | null;
  status: SessionStatus;
  inviteToken?: string;
  inviteUrl?: string;
  tokenExpiresAt?: string;
  startedAt?: string;
  endedAt?: string;
  durationSeconds?: number;
  createdAt?: string;
}

export interface Participant {
  id: string;
  sessionId?: string;
  userId?: string;
  guestId?: string;
  displayName: string;
  role: 'agent' | 'customer';
  joinedAt?: string;
  leftAt?: string;
  isActive: boolean;
  socketId?: string;
  reconnectCount?: number;
}

export interface CreateSessionRequest {
  title?: string;
  tokenExpiresInHours?: number;
  singleUseToken?: boolean;
}

export interface JoinSessionRequest {
  sessionId: string;
  inviteToken: string;
  displayName: string;
}

export interface JoinSessionResponse {
  sessionId: string;
  participantId: string;
  guestId?: string;
  sessionToken: string;
  signalingUrl?: string;
}
