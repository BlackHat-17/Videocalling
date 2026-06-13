export type SuggestionType =
  | 'troubleshooting'
  | 'knowledge'
  | 'vision'
  | 'escalation'
  | 'summary'
  | 'file_analysis';

export interface AISuggestion {
  id: string;
  type: SuggestionType;
  content: string;
  confidence: number;
  agentName?: string;
  timestamp: string;
}

export interface EscalationAlert {
  sessionId?: string;
  summary: string;
  reason: string;
  confidence?: number;
  timestamp?: string;
}

export interface TranscriptSegment {
  id: string;
  sessionId?: string;
  participantId?: string;
  speakerLabel?: string;
  /** Canonical field name */
  text?: string;
  /** Backward-compat field name used by some backend events */
  segmentText?: string;
  startTimeMs?: number;
  endTimeMs?: number;
  /** Alias used by copilot store */
  startMs?: number;
  confidence?: number;
  createdAt?: string;
}
