import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { api } from '../services/api';
import MetricsCards from '../components/Admin/MetricsCards';
import LiveSessionsTable from '../components/Admin/LiveSessionsTable';

// ─── Types ────────────────────────────────────────────────────────────────────

interface TicketMetrics {
  open_count: number;
  resolved_count: number;
  escalated_count: number;
  unresolved_count: number;
  avg_resolution_minutes: number | null;
}

interface Recording {
  id: string;
  session_id: string;
  status: string;
  start_time: string | null;
  end_time: string | null;
  duration_seconds: number | null;
  file_size_bytes: number | null;
  minio_key: string | null;
  session_title: string | null;
  agent_email: string | null;
}

interface AgentStats {
  id: string;
  email: string;
  full_name: string | null;
  sessions_handled: number;
  avg_duration_seconds: number | null;
  escalations: number;
}

interface SessionSummary {
  id: string;
  title: string | null;
  status: string;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  duration_seconds: number | null;
  agent_email: string | null;
  agent_name: string | null;
}

interface SessionsPage {
  sessions: SessionSummary[];
  total: number;
  page: number;
  limit: number;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDuration(seconds: number | null): string {
  if (seconds == null) return '—';
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function formatBytes(bytes: number | null): string {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function statusBadge(status: string) {
  const map: Record<string, string> = {
    active: 'bg-green-100 text-green-800',
    waiting: 'bg-blue-100 text-blue-800',
    ended: 'bg-gray-100 text-gray-600',
    abandoned: 'bg-yellow-100 text-yellow-800',
  };
  return map[status] ?? 'bg-gray-100 text-gray-600';
}

// ─── Sub-panels ───────────────────────────────────────────────────────────────

function TicketMetricsPanel() {
  const [data, setData] = useState<TicketMetrics | null>(null);

  useEffect(() => {
    api.get<TicketMetrics>('/api/admin/tickets/metrics')
      .then(({ data }) => setData(data))
      .catch(() => {/* silently fail */});
  }, []);

  const stats = [
    { label: 'Open', value: data?.open_count ?? '—', color: 'text-blue-600' },
    { label: 'Resolved', value: data?.resolved_count ?? '—', color: 'text-green-600' },
    { label: 'Escalated', value: data?.escalated_count ?? '—', color: 'text-red-600' },
    { label: 'Unresolved', value: data?.unresolved_count ?? '—', color: 'text-yellow-600' },
  ];

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
      <h2 className="text-base font-semibold text-gray-800 mb-4">Ticket Metrics</h2>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {stats.map(({ label, value, color }) => (
          <div key={label} className="text-center">
            <p className={`text-2xl font-bold ${color} tabular-nums`}>{value}</p>
            <p className="text-xs text-gray-500 mt-0.5">{label}</p>
          </div>
        ))}
      </div>
      {data?.avg_resolution_minutes != null && (
        <p className="text-xs text-gray-400 mt-4 text-center">
          Avg. resolution time:{' '}
          <span className="font-medium text-gray-600">{data.avg_resolution_minutes} min</span>
        </p>
      )}
    </div>
  );
}

function RecordingsPanel() {
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get<{ recordings: Recording[] }>('/api/admin/recordings')
      .then(({ data }) => setRecordings(data.recordings))
      .catch(() => {/* silently fail */})
      .finally(() => setLoading(false));
  }, []);

  const recStatusBadge = (status: string) => {
    const map: Record<string, string> = {
      recording: 'bg-red-100 text-red-700',
      processing: 'bg-yellow-100 text-yellow-700',
      ready: 'bg-green-100 text-green-700',
      failed: 'bg-gray-100 text-gray-600',
    };
    return map[status] ?? 'bg-gray-100 text-gray-600';
  };

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
      <h2 className="text-base font-semibold text-gray-800 mb-4">Recordings</h2>
      {loading ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : recordings.length === 0 ? (
        <p className="text-sm text-gray-400">No recordings yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-gray-100 text-xs text-gray-500 uppercase tracking-wide">
                <th className="px-3 py-2 font-medium">Session</th>
                <th className="px-3 py-2 font-medium">Agent</th>
                <th className="px-3 py-2 font-medium">Duration</th>
                <th className="px-3 py-2 font-medium">Size</th>
                <th className="px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {recordings.map((r) => (
                <tr key={r.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-3 py-2">
                    <p className="font-medium text-gray-900 truncate max-w-[160px]">
                      {r.session_title ?? 'Untitled'}
                    </p>
                    <p className="text-xs text-gray-400 font-mono">{r.session_id.slice(0, 8)}…</p>
                  </td>
                  <td className="px-3 py-2 text-gray-600 text-xs">{r.agent_email ?? '—'}</td>
                  <td className="px-3 py-2 text-gray-700 tabular-nums">
                    {formatDuration(r.duration_seconds)}
                  </td>
                  <td className="px-3 py-2 text-gray-700">{formatBytes(r.file_size_bytes)}</td>
                  <td className="px-3 py-2">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${recStatusBadge(r.status)}`}>
                      {r.status === 'recording' && (
                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-red-500 mr-1.5 animate-pulse" />
                      )}
                      {r.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AgentPerformancePanel() {
  const [agents, setAgents] = useState<AgentStats[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get<{ agents: AgentStats[] }>('/api/admin/agents/performance')
      .then(({ data }) => setAgents(data.agents))
      .catch(() => {/* silently fail */})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
      <h2 className="text-base font-semibold text-gray-800 mb-4">Agent Performance</h2>
      {loading ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : agents.length === 0 ? (
        <p className="text-sm text-gray-400">No agent data available.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-gray-100 text-xs text-gray-500 uppercase tracking-wide">
                <th className="px-3 py-2 font-medium">Agent</th>
                <th className="px-3 py-2 font-medium text-right">Sessions</th>
                <th className="px-3 py-2 font-medium text-right">Avg Duration</th>
                <th className="px-3 py-2 font-medium text-right">Escalations</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {agents.map((a) => (
                <tr key={a.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-3 py-2">
                    <p className="font-medium text-gray-900">{a.full_name ?? '—'}</p>
                    <p className="text-xs text-gray-400">{a.email}</p>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-700">
                    {a.sessions_handled}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-700">
                    {formatDuration(a.avg_duration_seconds)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    <span className={a.escalations > 0 ? 'text-red-600 font-medium' : 'text-gray-700'}>
                      {a.escalations}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function SessionHistoryPanel() {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const limit = 10;

  const fetchSessions = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (statusFilter) params.set('status', statusFilter);
      const { data } = await api.get<SessionsPage>(`/api/admin/sessions?${params}`);
      setSessions(data.sessions);
      setTotal(data.total);
    } catch {
      /* silently fail */
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  const totalPages = Math.ceil(total / limit);

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
      <div className="flex items-center justify-between mb-4 gap-4 flex-wrap">
        <h2 className="text-base font-semibold text-gray-800">Session History</h2>
        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="text-sm border border-gray-200 rounded-md px-3 py-1.5 text-gray-700 focus:outline-none focus:ring-2 focus:ring-purple-300"
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="waiting">Waiting</option>
            <option value="ended">Ended</option>
            <option value="abandoned">Abandoned</option>
          </select>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-gray-400 py-4">Loading…</p>
      ) : sessions.length === 0 ? (
        <p className="text-sm text-gray-400 py-4">No sessions found.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-gray-100 text-xs text-gray-500 uppercase tracking-wide">
                  <th className="px-3 py-2 font-medium">Session</th>
                  <th className="px-3 py-2 font-medium">Agent</th>
                  <th className="px-3 py-2 font-medium">Started</th>
                  <th className="px-3 py-2 font-medium">Duration</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {sessions.map((s) => (
                  <tr key={s.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-3 py-2">
                      <p className="font-medium text-gray-900 truncate max-w-[160px]">
                        {s.title ?? 'Untitled'}
                      </p>
                      <p className="text-xs text-gray-400 font-mono">{s.id.slice(0, 8)}…</p>
                    </td>
                    <td className="px-3 py-2">
                      <p className="text-gray-800">{s.agent_name ?? '—'}</p>
                      <p className="text-xs text-gray-400">{s.agent_email ?? ''}</p>
                    </td>
                    <td className="px-3 py-2 text-gray-600 text-xs whitespace-nowrap">
                      {s.started_at
                        ? new Date(s.started_at).toLocaleString()
                        : new Date(s.created_at).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-gray-700 tabular-nums">
                      {formatDuration(s.duration_seconds)}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${statusBadge(s.status)}`}>
                        {s.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between mt-4 text-sm text-gray-500">
              <span>{total} total sessions</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="px-3 py-1 rounded-md border border-gray-200 disabled:opacity-40 hover:bg-gray-50 transition-colors"
                >
                  Prev
                </button>
                <span className="tabular-nums">{page} / {totalPages}</span>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="px-3 py-1 rounded-md border border-gray-200 disabled:opacity-40 hover:bg-gray-50 transition-colors"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function AdminDashboard() {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();

  // Hard role-guard — redirect non-admins immediately
  useEffect(() => {
    if (user && user.role !== 'admin') {
      navigate('/dashboard', { replace: true });
    }
  }, [user, navigate]);

  if (!user || user.role !== 'admin') return null;

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Dark header */}
      <header className="bg-gray-900 text-white px-6 py-4 flex items-center justify-between shadow-md">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-purple-600 flex items-center justify-center text-white text-sm font-bold flex-shrink-0">
            {user.full_name?.charAt(0)?.toUpperCase() ?? 'A'}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold leading-tight">Admin Dashboard</h1>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-purple-700 text-purple-100">
                Admin
              </span>
            </div>
            <p className="text-xs text-gray-400">{user.email}</p>
          </div>
        </div>
        <button
          onClick={logout}
          className="text-sm text-gray-400 hover:text-white transition-colors"
        >
          Sign out
        </button>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8 space-y-8">

        {/* Metrics cards — polls every 10s */}
        <section>
          <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-3">
            System Overview
          </h2>
          <MetricsCards />
        </section>

        {/* Live sessions table — polls every 10s */}
        <section>
          <div className="bg-white rounded-xl shadow-sm border border-gray-200">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-2">
              <span className="inline-block w-2 h-2 rounded-full bg-green-500 animate-pulse" />
              <h2 className="text-base font-semibold text-gray-800">Live Sessions</h2>
              <span className="ml-auto text-xs text-gray-400">Refreshes every 10s</span>
            </div>
            <LiveSessionsTable />
          </div>
        </section>

        {/* Ticket metrics + Recordings side-by-side */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <TicketMetricsPanel />
          <RecordingsPanel />
        </section>

        {/* Agent performance */}
        <section>
          <AgentPerformancePanel />
        </section>

        {/* Session history with status filter */}
        <section>
          <SessionHistoryPanel />
        </section>

      </main>
    </div>
  );
}
