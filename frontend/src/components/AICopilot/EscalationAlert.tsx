/**
 * EscalationAlert — prominent red alert banner shown when the AI judge
 * determines confidence is too low and recommends escalating the session
 * (Req 17.3).
 *
 * Consumes the escalation state from copilotStore and renders a dismissible
 * alert card.
 */
import React from 'react';
import { useCopilotStore } from '../../stores/copilotStore';

export default function EscalationAlert() {
  const { escalation, setEscalation } = useCopilotStore();

  if (!escalation) return null;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="mx-3 mt-3 p-3 bg-red-900/50 border border-red-500 rounded-lg shrink-0"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold text-red-400 flex items-center gap-1">
            <span aria-hidden="true">⚠</span>
            Escalation Recommended
          </p>
          {escalation.reason && (
            <p className="text-xs text-red-300 mt-1">{escalation.reason}</p>
          )}
          {escalation.summary && (
            <p className="text-xs text-red-200 mt-1 leading-relaxed">{escalation.summary}</p>
          )}
          {escalation.confidence !== undefined && (
            <p className="text-xs text-red-400 mt-1 font-mono">
              Confidence: {(escalation.confidence * 100).toFixed(0)}%
            </p>
          )}
          {escalation.timestamp && (
            <time
              className="text-xs text-red-500 block mt-1"
              dateTime={escalation.timestamp}
            >
              {new Date(escalation.timestamp).toLocaleTimeString()}
            </time>
          )}
        </div>
        <button
          type="button"
          onClick={() => setEscalation(null)}
          className="text-red-400 hover:text-red-200 transition-colors text-base leading-none shrink-0"
          aria-label="Dismiss escalation alert"
        >
          ×
        </button>
      </div>
    </div>
  );
}
