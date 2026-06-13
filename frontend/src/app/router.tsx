import React from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Login from '../pages/Login';
import AgentDashboard from '../pages/AgentDashboard';
import SessionRoom from '../pages/SessionRoom';
import JoinSession from '../pages/JoinSession';
import AdminDashboard from '../pages/AdminDashboard';
import { useAuthStore } from '../stores/authStore';

interface ProtectedRouteProps {
  children: React.ReactElement;
  /** If provided, only users with one of these roles can access this route */
  roles?: string[];
}

/**
 * Route guard: redirects to /login when the user has no token.
 * If `roles` are specified, also checks the user's role; on mismatch
 * redirects agents to /dashboard and admins to /admin.
 */
function ProtectedRoute({ children, roles }: ProtectedRouteProps) {
  const { user, token } = useAuthStore();
  const location = useLocation();

  if (!token) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (roles && user && !roles.includes(user.role)) {
    // Redirect to the most appropriate home for this role
    const fallback = user.role === 'admin' ? '/admin' : '/dashboard';
    return <Navigate to={fallback} replace />;
  }

  return children;
}

/**
 * Top-level application routes:
 *
 * Public:
 *  /login              – Login page
 *  /join/:sessionId    – Customer join flow (invite link target)
 *
 * Protected (any authenticated user):
 *  /session/:sessionId – Live video call room
 *
 * Protected (agent or admin):
 *  /dashboard          – Agent session management
 *
 * Protected (admin only):
 *  /admin              – Admin dashboard
 *
 * Catch-all:
 *  /                   – Redirect to /dashboard (or /login if unauthenticated)
 */
export default function AppRouter() {
  return (
    <Routes>
      {/* Public routes */}
      <Route path="/login" element={<Login />} />
      <Route path="/join/:sessionId" element={<JoinSession />} />

      {/* Authenticated routes */}
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute roles={['agent', 'admin']}>
            <AgentDashboard />
          </ProtectedRoute>
        }
      />

      <Route
        path="/session/:sessionId"
        element={
          <ProtectedRoute>
            <SessionRoom />
          </ProtectedRoute>
        }
      />

      <Route
        path="/admin"
        element={
          <ProtectedRoute roles={['admin']}>
            <AdminDashboard />
          </ProtectedRoute>
        }
      />

      {/* Catch-all: send authenticated users home, unauthenticated to login */}
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
