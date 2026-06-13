import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../services/api';

interface LiveSession {
  id: string;
  title: string | null;
  status: string;
  created_at: string;
  started_at: string | null;
  agent_email: string | null;
  agent_name: string | null;
  participant_count: number;
  duration_seconds: number;
  quality_profile: string | null;
  quality_score: number | null;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function qualityBadgeClass(profile: string | null): string {
  switch (profile) {
    case '720p': return 'bg-green-100 text-green-800';
    case '480p': return 'bg-yellow-100 text-yellow-800';
    case '360p': return 'bg-orange-100 text-orange-800';
    case '180p': return 'bg-red-100 text-red-800';
    default: return 'bg-gray-100 text-gray-600';
  }
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'active': return 'bg-green-100 text-green-800';
    case 'waiting': return 'bg-blue-100 text-blue-800';
    default: return 'bg-gray-100 text-gray-600';
  }
}

export default function LiveSessionsTable() {
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [endingId, setEndingId] = useState<string | null>(null);

  const fetchSessions = useCallback(async () => {
    try {
      const { data } = await api.get<{ sessions: LiveSession[] }>('/api/admin/sessions/live');
      setSessions(data.sessions);
      setError(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to fetch sessions';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSessions();
    const interval = setInterval(fetchSessions, 10_000);
    return () => clearInterval(interval);
  }, [fetchSessions]);

  const handleEndSession = async (sessionId: string) => {
    if (!window.confirm('Force-end this session? This cannot be undone.')) return;
    setEndingId(sessionId);
    try {
      await api.delete(`/api/admin/sessions/${sessionId}`);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch {
      alert('Failed to end session. Please try again.');
    } finally {
      setEndingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-gray-400 text-sm">
        <svg className="animate-spin h-5 w-5 mr-2 text-purple-500" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
        </svg>
        Loading live sessions…
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg bg-red-50 border border-red-200 p-4 text-sm text-red-700">
        {error}
      </div>
    );
  }

  if (sessions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-gray-400 text-sm gap-2">
        <svg className="h-8 w-8 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
            d="M15 10l4.553-2.276A1 1 0 0121 8.723v6.554a1 1 0 01-1.447.894L15 14M3 8a2 2 0 012-2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8z" />
        </svg>
        No active sessions right now
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm text-left">
        <thead>
          <tr className="border-b border-gray-100 text-xs text-gray-500 uppercase tracking-wide">
            <th className="px-4 py-3 font-medium">Session</th>
            <th className="px-4 py-3 font-medium">Agent</th>
            <th className="px-4 py-3 font-medium">Duration</th>
            <th className="px-4 py-3 font-medium">Participants</th>
            <th className="px-4 py-3 font-medium">Quality</th>
            <th className="px-4 py-3 font-medium">Status</th>
            <th className="px-4 py-3 font-medium text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-50">
          {sessions.map((s) => (
            <tr key={s.id} className="hover:bg-gray-50 transition-colors">
              <td className="px-4 py-3">
                <p className="font-medium text-gray-900 truncate max-w-[160px]">
                  {s.title ?? 'Untitled session'}
                </p>
                <p className="text-xs text-gray-400 font-mono">{s.id.slice(0, 8)}…</p>
              </td>
              <td className="px-4 py-3">
                <p className="text-gray-800">{s.agent_name ?? '—'}</p>
                <p className="text-xs text-gray-400">{s.agent_email ?? ''}</p>
              </td>
              <td className="px-4 py-3 text-gray-700 tabular-nums">
                {formatDuration(s.duration_seconds)}
              </td>
              <td className="px-4 py-3 text-gray-700 text-center">{s.participant_count}</td>
              <td className="px-4 py-3">
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${qualityBadgeClass(s.quality_profile)}`}>
                  {s.quality_profile ?? 'unknown'}
                  {s.quality_score != null && (
                    <span className="ml-1 opacity-70">({s.quality_score})</span>
                  )}
                </span>
              </td>
              <td className="px-4 py-3">
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${statusBadgeClass(s.status)}`}>
                  {s.status === 'active' && (
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-green-500 mr-1.5 animate-pulse" />
                  )}
                  {s.status}
                </span>
              </td>
              <td className="px-4 py-3 text-right">
                <button
                  onClick={() => handleEndSession(s.id)}
                  disabled={endingId === s.id}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium
                    bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50 disabled:cursor-not-allowed
                    transition-colors"
                >
                  {endingId === s.id ? 'Ending…' : 'End Session'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
