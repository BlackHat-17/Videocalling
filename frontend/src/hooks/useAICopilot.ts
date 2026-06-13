import { useEffect, useRef, useCallback } from 'react';
import { useCopilotStore } from '../stores/copilotStore';
import { useAuthStore } from '../stores/authStore';
import type { Suggestion, TranscriptSegment, EscalationAlert } from '../stores/copilotStore';

const AI_SERVICE_URL = import.meta.env.VITE_AI_SERVICE_URL ?? 'http://localhost:4004';

const RECONNECT_DELAY_MS = 3_000;
const MAX_RECONNECT_ATTEMPTS = 10;

/**
 * Connects to the AI Copilot WebSocket endpoint and routes incoming messages
 * into the copilot store.
 *
 * Message types handled (AI service sends flat objects with an `event` key):
 *  - `suggestion`        → addSuggestion
 *  - `transcript`        → addTranscript
 *  - `transcript_update` → addTranscript
 *  - `escalation`        → setEscalation
 *  - `ai:suggestion`     → addSuggestion  (legacy alias)
 *  - `ai:escalation`     → setEscalation  (legacy alias)
 *  - `ping`              → no-op (keepalive)
 */
export function useAICopilot(sessionId: string | null): void {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const { addSuggestion, addTranscript, setEscalation, setConnected } = useCopilotStore();
  const token = useAuthStore((s) => s.token);

  const connect = useCallback(() => {
    if (!sessionId || !token || !mountedRef.current) return;

    const wsBase = AI_SERVICE_URL.replace(/^https?/, (m) =>
      m === 'https' ? 'wss' : 'ws'
    );
    const url = `${wsBase}/ws/copilot/${sessionId}?token=${encodeURIComponent(token)}`;

    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      reconnectAttemptsRef.current = 0;
      setConnected(true);
    };

    ws.onmessage = (event: MessageEvent<string>) => {
      try {
        // AI service sends flat JSON: { event: "suggestion", type, content, confidence, ... }
        const msg = JSON.parse(event.data) as Record<string, unknown>;
        const eventKey = (msg.event as string) ?? (msg.type as string) ?? '';

        switch (eventKey) {
          case 'suggestion':
          case 'ai:suggestion': {
            // Build a normalised Suggestion from the flat payload
            const suggestion: Suggestion = {
              id: (msg.id as string) ?? `${Date.now()}-${Math.random()}`,
              type: (msg.type as string) ?? 'suggestion',
              content: (msg.content as string) ?? '',
              confidence: typeof msg.confidence === 'number' ? msg.confidence : 0.5,
              timestamp: (msg.timestamp as string) ?? new Date().toISOString(),
              agentName: msg.agentName as string | undefined,
            };
            addSuggestion(suggestion);
            break;
          }

          case 'transcript':
          case 'transcript_update': {
            const segment: TranscriptSegment = {
              id: (msg.id as string) ?? `${Date.now()}-${Math.random()}`,
              speakerLabel: (msg.speakerLabel as string) ?? (msg.speaker as string) ?? '',
              text: (msg.text as string) ?? '',
              startMs: typeof msg.startMs === 'number' ? msg.startMs : (msg.start_ms as number) ?? 0,
              endMs: typeof msg.endMs === 'number' ? msg.endMs : (msg.end_ms as number) ?? undefined,
              sessionId: msg.session_id as string | undefined,
              confidence: typeof msg.confidence === 'number' ? msg.confidence : undefined,
              segmentText: msg.segmentText as string | undefined,
            };
            addTranscript(segment);
            break;
          }

          case 'escalation':
          case 'ai:escalation': {
            const alert: EscalationAlert = {
              reason: (msg.reason as string) ?? 'Low confidence',
              summary: (msg.summary as string) ?? (msg.content as string) ?? '',
              sessionId: msg.sessionId as string | undefined,
              confidence: typeof msg.confidence === 'number' ? msg.confidence : undefined,
              timestamp: (msg.timestamp as string) ?? new Date().toISOString(),
            };
            setEscalation(alert);
            break;
          }

          case 'ping':
            // Keepalive — no action needed
            break;

          default:
            // Ignore unknown event types
            break;
        }
      } catch {
        // Ignore malformed messages
      }
    };

    ws.onclose = () => {
      setConnected(false);
      if (!mountedRef.current) return;

      if (reconnectAttemptsRef.current < MAX_RECONNECT_ATTEMPTS) {
        reconnectAttemptsRef.current += 1;
        const delay = RECONNECT_DELAY_MS * Math.min(reconnectAttemptsRef.current, 5);
        reconnectTimerRef.current = setTimeout(connect, delay);
      }
    };

    ws.onerror = () => {
      // onclose will fire after onerror, triggering reconnect
      setConnected(false);
    };
  }, [sessionId, token, addSuggestion, addTranscript, setEscalation, setConnected]);

  useEffect(() => {
    mountedRef.current = true;
    connect();

    return () => {
      mountedRef.current = false;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
      setConnected(false);
    };
  }, [connect, setConnected]);
}
