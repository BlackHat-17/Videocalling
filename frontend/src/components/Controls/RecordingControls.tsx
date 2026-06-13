import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useAuthStore } from '../../stores/authStore';
import { useSocket } from '../../hooks/useSocket';
import { api } from '../../services/api';

// ─── Types ────────────────────────────────────────────────────────────────────

type RecordingStatus = 'idle' | 'recording' | 'processing' | 'ready';

interface RecordingControlsProps {
  /** The current session ID */
  sessionId: string;
}

// ─── Socket event payloads ────────────────────────────────────────────────────

interface RecordingStartedPayload {
  recordingId: string;
  sessionId: string;
  startTime: string;
}

interface RecordingStoppedPayload {
  recordingId: string;
  sessionId: string;
}

interface RecordingReadyPayload {
  recordingId: string;
  sessionId: string;
  url: string;
}

// ─── Component ────────────────────────────────────────────────────────────────

/**
 * RecordingControls — shown only to agent role.
 *
 * Allows an agent to start/stop session recording and shows:
 * - A red pulsing dot + elapsed timer while recording
 * - A processing indicator while the MP4 is being finalised
 * - A download link once the recording is ready
 */
export default function RecordingControls({ sessionId }: RecordingControlsProps) {
  const { user } = useAuthStore();
  const socket = useSocket();

  const [status, setStatus] = useState<RecordingStatus>('idle');
  const [duration, setDuration] = useState(0); // elapsed seconds
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startEpochRef = useRef<number | null>(null);

  // Only agents see this component
  if (!user || user.role !== 'agent') return null;

  // ── Timer helpers ────────────────────────────────────────────────────────────

  const startTimer = useCallback(() => {
    startEpochRef.current = Date.now();
    timerRef.current = setInterval(() => {
      if (startEpochRef.current !== null) {
        setDuration(Math.floor((Date.now() - startEpochRef.current) / 1000));
      }
    }, 1000);
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    startEpochRef.current = null;
  }, []);

  // ── Socket event listeners ───────────────────────────────────────────────────

  useEffect(() => {
    const onRecordingStarted = (_payload: RecordingStartedPayload) => {
      setStatus('recording');
      setDuration(0);
      setError(null);
      startTimer();
    };

    const onRecordingStopped = (_payload: RecordingStoppedPayload) => {
      setStatus('processing');
      stopTimer();
    };

    const onRecordingReady = (payload: RecordingReadyPayload) => {
      setStatus('ready');
      setDownloadUrl(payload.url);
      stopTimer();
    };

    socket.on('recording:started', onRecordingStarted);
    socket.on('recording:stopped', onRecordingStopped);
    socket.on('recording:ready', onRecordingReady);

    return () => {
      socket.off('recording:started', onRecordingStarted);
      socket.off('recording:stopped', onRecordingStopped);
      socket.off('recording:ready', onRecordingReady);
      stopTimer();
    };
  }, [socket, startTimer, stopTimer]);

  // ── Actions ──────────────────────────────────────────────────────────────────

  const handleStart = async () => {
    setError(null);
    setLoading(true);
    try {
      await api.post('/api/recordings/start', { sessionId });
      // Status will be updated via socket event recording:started
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Failed to start recording';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleStop = async () => {
    setError(null);
    setLoading(true);
    try {
      await api.post('/api/recordings/stop', { sessionId });
      // Optimistically move to processing; socket will confirm
      setStatus('processing');
      stopTimer();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Failed to stop recording';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  // ── Duration formatting ───────────────────────────────────────────────────────

  const formatDuration = (secs: number): string => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  };

  // ── Render ───────────────────────────────────────────────────────────────────

  return (
    <div className="flex items-center gap-2" role="region" aria-label="Recording controls">
      {/* Idle → Start button */}
      {status === 'idle' && (
        <button
          type="button"
          onClick={handleStart}
          disabled={loading}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-700 hover:bg-gray-600 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          aria-label="Start recording"
          title="Start recording"
        >
          {/* Record icon */}
          <span
            className="w-2.5 h-2.5 rounded-full bg-red-500 shrink-0"
            aria-hidden="true"
          />
          {loading ? 'Starting…' : 'Record'}
        </button>
      )}

      {/* Recording → pulsing indicator + timer + stop */}
      {status === 'recording' && (
        <>
          {/* Pulsing red dot + elapsed time */}
          <div
            className="flex items-center gap-1.5 px-2 py-1 rounded bg-red-900/40"
            aria-label={`Recording in progress — ${formatDuration(duration)}`}
            aria-live="polite"
          >
            <span
              className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shrink-0"
              aria-hidden="true"
            />
            <span className="text-xs font-mono text-red-300" aria-hidden="true">
              {formatDuration(duration)}
            </span>
          </div>

          {/* Stop button */}
          <button
            type="button"
            onClick={handleStop}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-red-600 hover:bg-red-700 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            aria-label="Stop recording"
            title="Stop recording"
          >
            {/* Square stop icon */}
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="w-3.5 h-3.5 shrink-0"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <rect x="5" y="5" width="14" height="14" rx="1" />
            </svg>
            {loading ? 'Stopping…' : 'Stop'}
          </button>
        </>
      )}

      {/* Processing state */}
      {status === 'processing' && (
        <div
          className="flex items-center gap-1.5 px-2 py-1 rounded bg-yellow-900/40"
          aria-label="Recording is being processed"
          aria-live="polite"
        >
          <svg
            className="w-3.5 h-3.5 text-yellow-400 animate-spin shrink-0"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
            />
          </svg>
          <span className="text-xs text-yellow-300">Processing…</span>
        </div>
      )}

      {/* Ready → download link */}
      {status === 'ready' && downloadUrl && (
        <a
          href={downloadUrl}
          download
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-green-700 hover:bg-green-600 text-white transition-colors"
          aria-label="Download recording"
          title="Download recording"
        >
          {/* Download icon */}
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-3.5 h-3.5 shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
          Download Recording
        </a>
      )}

      {/* Error display */}
      {error && (
        <p
          role="alert"
          className="text-xs text-red-400 max-w-[14rem] break-words"
        >
          {error}
        </p>
      )}
    </div>
  );
}
