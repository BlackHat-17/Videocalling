import React, { useState } from 'react';
import type { FormEvent } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { useAuthStore } from '../stores/authStore';

export default function JoinSession() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('token') ?? '';
  const navigate = useNavigate();
  const { setAuth } = useAuthStore();

  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post('/api/sessions/join', {
        sessionId,
        inviteToken,
        displayName: displayName.trim(),
      });

      // Store the session-scoped JWT so subsequent requests are authenticated
      setAuth(
        {
          id: data.guestId ?? data.participantId,
          email: '',
          role: 'customer',
          full_name: displayName.trim(),
          fullName: displayName.trim(),
        },
        data.sessionToken
      );

      navigate(`/session/${sessionId}`);
    } catch (err: any) {
      const status = err.response?.status;
      if (status === 410) {
        setError('This invite link has expired. Please request a new link from the agent.');
      } else if (status === 404) {
        setError('Session not found. Please check the invite link.');
      } else {
        setError(err.response?.data?.message ?? 'Failed to join the session.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-lg p-8">
        {/* Icon */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-green-100 mb-4">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#16a34a"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-7 h-7"
            >
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold text-gray-900">Join Support Session</h1>
          <p className="text-gray-500 text-sm mt-1">
            Enter your name to join the video call
          </p>
        </div>

        {!inviteToken && (
          <div className="rounded-lg bg-yellow-50 border border-yellow-200 px-3 py-2 text-sm text-yellow-700 mb-4">
            No invite token found in the URL. Make sure you are using the full invite link.
          </div>
        )}

        <form onSubmit={handleJoin} className="space-y-5">
          <div>
            <label
              htmlFor="displayName"
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              Your name
            </label>
            <input
              id="displayName"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="John Doe"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
              required
              minLength={2}
              maxLength={80}
              autoFocus
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !displayName.trim() || displayName.trim().length < 2}
            className="w-full bg-green-600 hover:bg-green-700 text-white font-semibold py-2.5 px-4 rounded-lg text-sm disabled:opacity-50 transition-colors"
          >
            {loading ? (
              <span className="flex items-center justify-center gap-2">
                <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                </svg>
                Joining…
              </span>
            ) : (
              'Join Session'
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
