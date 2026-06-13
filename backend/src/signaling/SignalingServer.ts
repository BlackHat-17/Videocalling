/**
 * SignalingServer — creates and configures the Socket.IO server with JWT auth.
 */
import { Server as SocketIOServer } from 'socket.io';
import type { Server as HttpServer } from 'http';
import jwt from 'jsonwebtoken';
import { config } from '../shared/config';
import { logger } from '../shared/logger';
import { registerSessionHandler } from './handlers/sessionHandler';
import { registerSfuHandler } from './handlers/sfuHandler';
import { registerChatHandler } from './handlers/chatHandler';
import { registerReconnectHandler } from './handlers/reconnectHandler';
import { registerStatsHandler } from './handlers/statsHandler';

export function createSignalingServer(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
  });

  // ── JWT Auth Middleware ───────────────────────────────────────────────────
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;

    if (!token) {
      return next(new Error('Authentication error: no token provided'));
    }

    try {
      const payload = jwt.verify(token, config.JWT_SECRET) as {
        userId: string;
        role: string;
        email: string;
        sessionId?: string;
      };

      socket.data.user = {
        userId: payload.userId,
        role: payload.role,
        email: payload.email,
        sessionId: payload.sessionId,
      };

      next();
    } catch (err) {
      logger.warn({
        service: 'signaling',
        message: 'JWT verification failed',
        error: (err as Error).message,
      });
      next(new Error('Authentication error: invalid or expired token'));
    }
  });

  // ── Connection Handler ────────────────────────────────────────────────────
  io.on('connection', (socket) => {
    const { userId, role, email } = socket.data.user;

    logger.info({
      service: 'signaling',
      message: 'Client connected',
      socketId: socket.id,
      userId,
      role,
      email,
    });

    // Register all event handlers
    registerSessionHandler(io, socket);
    registerSfuHandler(io, socket);
    registerChatHandler(io, socket);
    registerReconnectHandler(io, socket);
    registerStatsHandler(io, socket);
  });

  return io;
}
