import { useEffect, useRef, useCallback } from 'react';
import type { Socket } from 'socket.io-client';
import { getSocket, disconnectSocket } from '../services/socket';
import { useAuthStore } from '../stores/authStore';

/**
 * Returns the singleton Socket.IO instance, re-created if the auth token changes.
 * The socket stays alive across component unmounts.
 */
export function useSocket(): Socket {
  const token = useAuthStore((s) => s.token);
  const socketRef = useRef<Socket>(getSocket(token ?? undefined));

  useEffect(() => {
    socketRef.current = getSocket(token ?? undefined);
    // Keep alive — do not disconnect on unmount
    return () => { /* intentionally empty */ };
  }, [token]);

  return socketRef.current;
}

/**
 * Provides connect / disconnect helpers in addition to the socket instance.
 * Useful for components that manage connection lifecycle explicitly.
 */
export function useSocketControls() {
  const token = useAuthStore((s) => s.token);
  const socketRef = useRef<Socket>(getSocket(token ?? undefined));

  const connect = useCallback(() => {
    const s = getSocket(token ?? undefined);
    if (!s.connected) s.connect();
    socketRef.current = s;
    return s;
  }, [token]);

  const disconnect = useCallback(() => {
    disconnectSocket();
  }, []);

  return { socket: socketRef.current, connect, disconnect };
}
