/**
 * CopilotSidebar — AI Copilot panel for the agent dashboard.
 *
 * Displays:
 *  - Connection status dot
 *  - EscalationAlert when an escalation is triggered
 *  - Suggestion cards with confidence badges (including vision cards)
 *  - Live transcript feed (last 5 segments)
 *
 * Visible only to users with role === 'agent' (Req 10.7).
 * Vision card rendering added in Task 16 (Req 11).
 */
import React from 'react';
import { useCopilotStore } from '../../stores/copilotStore';
import { useAuthStore } from '../../stores/authStore';
import EscalationAlert from './EscalationAlert';
import TranscriptFeed from './TranscriptFeed';

/** Colour-coded confidence badge — green ≥ 80%, yellow ≥ 60%, red < 60%. */
function ConfidenceBadge({ score }: { score: number }) {
  const color =
    score >= 0.8
      ? 'bg-green-500'
      : score >= 0.6
      ? 'bg-yellow-500'
      : 'bg-red-500';
  return (
    <span
      className={`text-xs px-2 py-0.5 rounded-full text-white font-mono ${color}`}
      aria-label={`Confidence: ${Math.round(score * 100)}%`}
    >
      {(score * 100).toFixed(0)}%
    </span>
  );
}

/** Shape of a single detected object from the vision pipeline. */
interface DetectedObject {
  name: string;
  confidence: number;
}

/**
 * VisionCard — renders vision-analysis results surfaced by the vision_agent.
 *
 * Shows the natural-language interpretation and, if present, an expandable
 * list of all detected objects with their individual confidence scores.
 * Fault detections (if any) are highlighted in amber.
 *
 * Requirement 11 — display vision results as a dedicated card in the sidebar.
 */
function VisionCard({ suggestion }: { suggestion: any }) {
  const detectedObjects: DetectedObject[] = suggestion.detected_objects ?? [];
  const detectedFaults: DetectedObject[] = suggestion.detected_faults ?? [];
  const hasFaults = detectedFaults.length > 0;

  return (
    <div
      className={`rounded-lg p-3 border ${
        hasFaults ? 'bg-amber-900/40 border-amber-600' : 'bg-gray-700 border-gray-600'
      }`}
      role="region"
      aria-label="Vision analysis result"
    >
      {/* Card header */}
      <div className="flex items-center justify-between mb-2">
        <span className="flex items-center gap-1 text-xs font-medium text-purple-400">
          {/* Camera icon */}
          <svg
            className="w-3 h-3"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M3 8a2 2 0 012-2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8z"
            />
          </svg>
          Vision Analysis
        </span>
        <ConfidenceBadge score={suggestion.confidence ?? 0} />
      </div>

      {/* Interpretation text */}
      {suggestion.content && (
        <p className="text-xs text-gray-200 leading-relaxed mb-2">{suggestion.content}</p>
      )}

      {/* Detected objects list */}
      {detectedObjects.length > 0 && (
        <details className="mt-1" open={detectedObjects.length <= 5}>
          <summary className="text-xs text-gray-400 cursor-pointer select-none mb-1">
            Detected objects ({detectedObjects.length})
          </summary>
          <ul className="space-y-0.5 mt-1" aria-label="Detected objects">
            {detectedObjects.map((obj, idx) => {
              const isFault = detectedFaults.some((f) => f.name === obj.name);
              return (
                <li
                  key={`${obj.name}-${idx}`}
                  className={`flex items-center justify-between text-xs px-2 py-0.5 rounded ${
                    isFault ? 'bg-amber-800/60 text-amber-200' : 'bg-gray-600/60 text-gray-300'
                  }`}
                >
                  <span className="capitalize truncate max-w-[120px]" title={obj.name}>
                    {isFault && (
                      <span className="mr-1" aria-label="Fault indicator">
                        ⚠️
                      </span>
                    )}
                    {obj.name}
                  </span>
                  <span className="font-mono shrink-0 ml-2">
                    {(obj.confidence * 100).toFixed(0)}%
                  </span>
                </li>
              );
            })}
          </ul>
        </details>
      )}

      {/* Fault summary (shown even if objects list is collapsed) */}
      {hasFaults && (
        <p className="text-xs text-amber-400 mt-2 font-medium">
          ⚠️ {detectedFaults.length} fault{detectedFaults.length > 1 ? 's' : ''} detected
        </p>
      )}

      {suggestion.agentName && (
        <p className="text-xs text-gray-500 mt-1">via {suggestion.agentName}</p>
      )}
      <time
        className="text-xs text-gray-500 block mt-1"
        dateTime={suggestion.timestamp}
      >
        {new Date(suggestion.timestamp).toLocaleTimeString()}
      </time>
    </div>
  );
}

/** Generic suggestion card for non-vision suggestion types. */
function SuggestionCard({ suggestion }: { suggestion: any }) {
  return (
    <div className="bg-gray-700 rounded-lg p-3">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-medium text-blue-400 capitalize">
          {suggestion.type}
        </span>
        <ConfidenceBadge score={suggestion.confidence} />
      </div>
      <p className="text-xs text-gray-200 leading-relaxed">{suggestion.content}</p>
      {suggestion.agentName && (
        <p className="text-xs text-gray-500 mt-0.5">via {suggestion.agentName}</p>
      )}
      <time
        className="text-xs text-gray-500 block mt-1"
        dateTime={suggestion.timestamp}
      >
        {new Date(suggestion.timestamp).toLocaleTimeString()}
      </time>
    </div>
  );
}

export default function CopilotSidebar() {
  const { suggestions, escalation, isConnected } = useCopilotStore();
  const { user } = useAuthStore();

  // Only render for agents (Req 10.7)
  if (user?.role !== 'agent') return null;

  return (
    <aside
      className="flex flex-col h-full bg-gray-800 border-l border-gray-700 w-80 shrink-0"
      aria-label="AI Copilot sidebar"
    >
      {/* Header with connection status dot */}
      <div className="px-4 py-3 border-b border-gray-700 flex items-center gap-2 shrink-0">
        <span
          className={`w-2 h-2 rounded-full ${
            isConnected ? 'bg-green-400 animate-pulse' : 'bg-gray-500'
          }`}
          aria-hidden="true"
        />
        <h3 className="text-sm font-semibold text-gray-200">AI Copilot</h3>
        <span className="ml-auto text-xs text-gray-500">
          {isConnected ? 'Connected' : 'Disconnected'}
        </span>
      </div>

      {/* Escalation alert — shown prominently above suggestions */}
      {escalation && <EscalationAlert />}

      {/* Suggestion cards */}
      <div
        className="flex-1 overflow-y-auto px-3 py-3 space-y-3"
        aria-live="polite"
        aria-label="AI suggestions"
      >
        {suggestions.length === 0 ? (
          <p className="text-xs text-gray-500 text-center mt-8 italic">
            Waiting for AI suggestions…
          </p>
        ) : (
          suggestions.map((s) =>
            s.type === 'vision' ? (
              <VisionCard key={s.id} suggestion={s} />
            ) : (
              <SuggestionCard key={s.id} suggestion={s} />
            )
          )
        )}
      </div>

      {/* Live transcript feed — last 5 segments */}
      <TranscriptFeed />
    </aside>
  );
}
