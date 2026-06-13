/**
 * TranscriptFeed — shows the last 5 live transcript segments at the bottom
 * of the CopilotSidebar.
 *
 * Updates reactively via the copilotStore transcript array.
 */
import React from 'react';
import { useCopilotStore } from '../../stores/copilotStore';
import type { TranscriptSegment } from '../../stores/copilotStore';

export default function TranscriptFeed() {
  const transcript = useCopilotStore((s) => s.transcript);

  if (transcript.length === 0) return null;

  const recent: TranscriptSegment[] = transcript.slice(-5);

  return (
    <section
      className="border-t border-gray-700 px-3 py-2 max-h-32 overflow-y-auto shrink-0"
      aria-label="Live transcript"
    >
      <p className="text-xs text-gray-500 font-medium mb-1 uppercase tracking-wide">
        Live Transcript
      </p>
      {recent.map((t) => (
        <p key={t.id} className="text-xs text-gray-300 leading-relaxed">
          {t.speakerLabel && (
            <span className="text-gray-500 font-medium mr-1">{t.speakerLabel}:</span>
          )}
          {t.text ?? t.segmentText ?? ''}
        </p>
      ))}
    </section>
  );
}
