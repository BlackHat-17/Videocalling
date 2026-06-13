import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../services/api';

interface Metrics {
  activeSessions: number;
  activeParticipants: number;
  errorRate: number;
}

interface CardProps {
  label: string;
  value: string | number;
  icon: React.ReactNode;
  color: string;
}

function MetricCard({ label, value, icon, color }: CardProps) {
  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 flex items-center gap-4">
      <div className={`flex-shrink-0 w-12 h-12 rounded-full flex items-center justify-center ${color}`}>
        {icon}
      </div>
      <div>
        <p className="text-sm text-gray-500">{label}</p>
        <p className="text-3xl font-bold text-gray-900 mt-0.5 tabular-nums">{value}</p>
      </div>
    </div>
  );
}

export default function MetricsCards() {
  const [metrics, setMetrics] = useState<Metrics>({ activeSessions: 0, activeParticipants: 0, errorRate: 0 });

  const fetchMetrics = useCallback(async () => {
    try {
      const { data } = await api.get<Metrics>('/api/admin/metrics');
      setMetrics(data);
    } catch {
      // fall back to zeros silently — don't disrupt the dashboard
    }
  }, []);

  useEffect(() => {
    fetchMetrics();
    const interval = setInterval(fetchMetrics, 10_000);
    return () => clearInterval(interval);
  }, [fetchMetrics]);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
      <MetricCard
        label="Active Sessions"
        value={metrics.activeSessions}
        color="bg-purple-100"
        icon={
          <svg className="w-6 h-6 text-purple-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M15 10l4.553-2.276A1 1 0 0121 8.723v6.554a1 1 0 01-1.447.894L15 14M3 8a2 2 0 012-2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8z" />
          </svg>
        }
      />
      <MetricCard
        label="Active Participants"
        value={metrics.activeParticipants}
        color="bg-blue-100"
        icon={
          <svg className="w-6 h-6 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        }
      />
      <MetricCard
        label="Error Rate"
        value={`${metrics.errorRate}%`}
        color="bg-green-100"
        icon={
          <svg className="w-6 h-6 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        }
      />
    </div>
  );
}
