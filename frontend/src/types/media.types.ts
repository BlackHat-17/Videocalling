export type QualityProfile = '720p' | '480p' | '360p' | '180p';

export interface NetworkStats {
  packetLoss: number;
  rttMs: number;
  jitterMs: number;
  bitrateKbps: number;
  frameDropRate: number;
  qualityScore: number;
}

export interface RTCStatsSnapshot {
  sessionId: string;
  participantId: string;
  stats: NetworkStats;
  timestamp: number;
}

export interface RemoteStream {
  participantId: string;
  displayName: string;
  role: 'agent' | 'customer';
  stream: MediaStream;
  audioMuted: boolean;
  videoDisabled: boolean;
  qualityProfile: QualityProfile;
}
