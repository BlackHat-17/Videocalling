import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { useAuthStore } from '../stores/authStore';
import { useSocket } from '../hooks/useSocket';

interface SessionRecord {
  id: string;
  sessionId?: string;
  title: string | null;
  status: string;
  createdAt: string;
  inviteUrl?: string;
  inviteToken?: string;
}

export default function AgentDashboard() {
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();

  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [inviteModal, setInviteModal] = useState<{ url: string; sessionId: string } | null>(null);

  useEffect(() => {
    const fetchSessions = async () => {
      try {
        const { data } = await api.get('/api/sessions');
        setSessions(data.sessions ?? []);
      } catch (err) {
        console.error('Failed to load sessions', err);
      } finally {
        setLoading(false);
      }
    };
    fetchSessions();
  }, []);

  const createSession = async () => {
    setCreating(true);
    try {
      const { data } = await api.post('/api/sessions', {
        title: newTitle.trim() || 'New Support Session',
      });
      const newSession: SessionRecord = {
        id: data.sessionId ?? data.id,
        sessionId: data.sessionId,
        title: data.title ?? (newTitle || 'New Support Session'),
        status: 'waiting',
        createdAt: new Date().toISOString(),
        inviteUrl: data.inviteUrl,
      };
      setSessions((prev) => [newSession, ...prev]);
      setNewTitle('');
      if (data.inviteUrl) {
        setInviteModal({ url: data.inviteUrl, sessionId: newSession.id });
      } else {
        navigate(`/session/${newSession.id}`);
      }
    } catch (err: any) {
      console.error('Failed to create session', err);
      alert(err.response?.data?.message ?? 'Failed to create session');
    } finally {
      setCreating(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') createSession();
  };

  const copyInviteLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Fallback for environments where clipboard API is unavailable
      prompt('Copy the invite URL:', url);
    }
  };

  const statusColor = (status: string) => {
    switch (status) {
      case 'active': return 'text-green-600 bg-green-50';
      case 'waiting': return 'text-yellow-600 bg-yellow-50';
      case 'ended': return 'text-gray-500 bg-gray-100';
      case 'abandoned': return 'text-red-500 bg-red-50';
      default: return 'text-gray-500 bg-gray-100';
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white shadow-sm px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center text-white text-sm font-bold">
            {user?.full_name?.charAt(0)?.toUpperCase() ?? user?.email?.charAt(0)?.toUpperCase() ?? 'A'}
          </div>
          <div>
            <h1 className="text-base font-semibold text-gray-900">Agent Dashboard</h1>
            <p className="text-xs text-gray-500">{user?.email}</p>
          </div>
        </div>
        <button
          onClick={logout}
          className="text-sm text-gray-500 hover:text-red-600 transition-colors"
        >
          Sign out
        </button>
      </header>

      <main className="max-w-4xl mx-auto px-6 py-8">
        {/* Create session card */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 mb-6">
          <h2 className="text-base font-semibold text-gray-800 mb-3">Start a New Session</h2>
          <div className="flex gap-3">
            <input
              type="text"
              placeholder="Session title (optional)"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={handleKeyDown}
              className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
            <button
              onClick={createSession}
              disabled={creating}
              className="bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 px-5 rounded-lg text-sm disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {creating ? 'Creating…' : '+ Create Session'}
            </button>
          </div>
        </div>

        {/* Sessions list */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-200">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
            <h2 className="text-base font-semibold text-gray-800">Recent Sessions</h2>
            {!loading && (
              <span className="text-xs text-gray-400">{sessions.length} session(s)</span>
            )}
          </div>

          {loading ? (
            <div className="px-6 py-10 text-center text-gray-400 text-sm">Loading sessions…</div>
          ) : sessions.length === 0 ? (
            <div className="px-6 py-10 text-center text-gray-400 text-sm">
              No sessions yet — create one to get started.
            </div>
          ) : (
            <ul className="divide-y divide-gray-100">
              {sessions.map((session) => {
                const sid = session.sessionId ?? session.id;
                return (
                  <li
                    key={session.id}
                    className="px-6 py-4 flex items-center justify-between hover:bg-gray-50 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">
                        {session.title ?? 'Untitled Session'}
                      </p>
                      <p className="text-xs text-gray-400 mt-0.5">
                        {new Date(session.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 ml-4">
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full font-medium capitalize ${statusColor(session.status)}`}
                      >
                        {session.status}
                      </span>
                      {session.inviteUrl && (
                        <button
                          onClick={() => copyInviteLink(session.inviteUrl!)}
                          className="text-xs text-gray-500 hover:text-blue-600"
                          title="Copy invite link"
                        >
                          Copy link
                        </button>
                      )}
                      <button
                        onClick={() => navigate(`/session/${sid}`)}
                        className="text-sm text-blue-600 hover:text-blue-700 font-medium"
                      >
                        Open →
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </main>

      {/* Invite modal */}
      {inviteModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl p-6 max-w-md w-full">
            <h3 className="text-lg font-semibold text-gray-900 mb-2">Session Created!</h3>
            <p className="text-sm text-gray-500 mb-4">
              Share this invite link with the customer:
            </p>
            <div className="flex gap-2 mb-5">
              <input
                type="text"
                readOnly
                value={inviteModal.url}
                className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-xs bg-gray-50 focus:outline-none"
              />
              <button
                onClick={() => copyInviteLink(inviteModal.url)}
                className="bg-blue-600 text-white text-sm px-3 py-2 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
              >
                Copy
              </button>
            </div>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setInviteModal(null)}
                className="text-sm text-gray-500 hover:text-gray-700"
              >
                Close
              </button>
              <button
                onClick={() => {
                  setInviteModal(null);
                  navigate(`/session/${inviteModal.sessionId}`);
                }}
                className="bg-blue-600 text-white text-sm px-4 py-2 rounded-lg hover:bg-blue-700 transition-colors"
              >
                Join Session
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
