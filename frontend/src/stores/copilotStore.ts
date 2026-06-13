import { create } from 'zustand';

export interface Suggestion {
  id: string;
  type: string;
  content: string;
  confidence: number;
  timestamp: string;
  agentName?: string;
}

export interface TranscriptSegment {
  id: string;
  speakerLabel: string;
  text: string;
  startMs: number;
  endMs?: number;
  sessionId?: string;
  participantId?: string;
  confidence?: number;
  segmentText?: string;
}

export interface EscalationAlert {
  reason: string;
  summary: string;
  sessionId?: string;
  confidence?: number;
  timestamp?: string;
}

interface CopilotState {
  suggestions: Suggestion[];
  transcript: TranscriptSegment[];
  /** Backward-compat alias */
  transcriptSegments: TranscriptSegment[];
  escalation: EscalationAlert | null;
  isConnected: boolean;

  addSuggestion: (s: Suggestion) => void;
  addTranscript: (t: TranscriptSegment) => void;
  /** Backward-compat alias */
  addTranscriptSegment: (t: TranscriptSegment) => void;
  setEscalation: (e: EscalationAlert | null) => void;
  setConnected: (connected: boolean) => void;
  clear: () => void;
  /** Backward-compat alias */
  clearCopilot: () => void;
}

export const useCopilotStore = create<CopilotState>((set) => ({
  suggestions: [],
  transcript: [],
  transcriptSegments: [],
  escalation: null,
  isConnected: false,

  addSuggestion: (s) =>
    set((st) => ({
      suggestions: [s, ...st.suggestions].slice(0, 50),
    })),

  addTranscript: (t) =>
    set((st) => ({
      transcript: [...st.transcript, t],
      transcriptSegments: [...st.transcriptSegments, t],
    })),

  addTranscriptSegment: (t) =>
    set((st) => ({
      transcript: [...st.transcript, t],
      transcriptSegments: [...st.transcriptSegments, t],
    })),

  setEscalation: (escalation) => set({ escalation }),
  setConnected: (isConnected) => set({ isConnected }),

  clear: () =>
    set({ suggestions: [], transcript: [], transcriptSegments: [], escalation: null }),

  clearCopilot: () =>
    set({
      suggestions: [],
      transcript: [],
      transcriptSegments: [],
      escalation: null,
      isConnected: false,
    }),
}));
