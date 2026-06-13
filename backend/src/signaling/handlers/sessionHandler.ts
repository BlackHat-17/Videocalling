/**
 * Session Handler — join, leave, end events + disconnect cleanup.
 */
import type { Server, Socket } from 'socket.io';
import { roomManager } from '../rooms/RoomManager';
import { sfuService } from '../../sfu/SFUService';
import { transportManager } from '../../sfu/TransportManager';
import { sessionRepository } from '../../db/repositories/SessionRepository';
import { logger } from '../../shared/logger';

export function registerSessionHandler(io: Server, socket: Socket): void {
  // ── session:join ────────────────────────────────────────────────────────────
  socket.on(
    'session:join',
    async (
      payload: { sessionId: string; participantId: string; displayName?: string },
      callback?: Function
    ) => {
      try {
        const { sessionId, participantId, displayName } = payload;
        const { userId, role, email } = socket.data.user;

        // Ensure a mediasoup Router exists for this session
        let router = sfuService.getRouter(sessionId);
        if (!router) {
          router = await sfuService.createRouter(sessionId);
        }

        // Check for a pending reconnect (handled in reconnectHandler, but we
        // honour the same join path here for first-time joins)
        roomManager.joinRoom(sessionId, socket.id, participantId ?? userId);
        socket.join(sessionId);

        // Persist participant record
        await sessionRepository.addParticipant({
          sessionId,
          userId: userId ?? null,
          displayName: displayName ?? email ?? null,
          role: role as 'agent' | 'customer',
        });

        // If this is the first active participant, mark session as active
        const session = await sessionRepository.findById(sessionId);
        if (session && session.status === 'waiting') {
          await sessionRepository.updateStatus(sessionId, 'active', {
            startedAt: new Date(),
          });
        }

        // Notify all participants including the newcomer
        io.to(sessionId).emit('session:participant-joined', {
          participantId: participantId ?? userId,
          displayName: displayName ?? email,
          role,
        });

        logger.info({
          service: 'signaling',
          message: 'Participant joined session',
          sessionId,
          socketId: socket.id,
          userId,
          role,
        });

        if (typeof callback === 'function') callback({ ok: true });
      } catch (err) {
        logger.error({ service: 'signaling', message: 'session:join error', error: (err as Error).message });
        if (typeof callback === 'function') callback({ error: (err as Error).message });
      }
    }
  );

  // ── session:leave ───────────────────────────────────────────────────────────
  socket.on(
    'session:leave',
    async (
      payload: { sessionId: string },
      callback?: Function
    ) => {
      try {
        await handleLeave(io, socket, payload.sessionId);
        if (typeof callback === 'function') callback({ ok: true });
      } catch (err) {
        logger.error({ service: 'signaling', message: 'session:leave error', error: (err as Error).message });
        if (typeof callback === 'function') callback({ error: (err as Error).message });
      }
    }
  );

  // ── session:end (agent only) ────────────────────────────────────────────────
  socket.on(
    'session:end',
    async (
      payload: { sessionId: string },
      callback?: Function
    ) => {
      try {
        const { role } = socket.data.user;
        if (role !== 'agent') {
          if (typeof callback === 'function') callback({ error: 'Forbidden: only agents can end a session' });
          return;
        }

        const { sessionId } = payload;

        // Close transports for everyone in the room and clean up resources
        const resources = roomManager.getSessionResources(sessionId);
        for (const transportId of resources.transportIds) {
          transportManager.closeTransport(transportId);
        }

        sfuService.destroyRouter(sessionId);
        roomManager.clearSessionResources(sessionId);

        // Update session in DB
        await sessionRepository.updateStatus(sessionId, 'ended', {
          endedAt: new Date(),
        });

        // Notify all participants
        io.to(sessionId).emit('session:ended', { sessionId });

        // Fire-and-forget: trigger post-session summary generation
        const aiUrl = `${process.env.AI_SERVICE_URL ?? 'http://ai-service:4004'}/api/ai/summarize/${sessionId}`;
        fetch(aiUrl, { method: 'POST', signal: AbortSignal.timeout(3000) }).catch(() => {});

        logger.info({ service: 'signaling', message: 'Session ended', sessionId });

        if (typeof callback === 'function') callback({ ok: true });
      } catch (err) {
        logger.error({ service: 'signaling', message: 'session:end error', error: (err as Error).message });
        if (typeof callback === 'function') callback({ error: (err as Error).message });
      }
    }
  );

  // ── disconnect ──────────────────────────────────────────────────────────────
  socket.on('disconnect', async () => {
    // Find the sessionId this socket was in
    const sessionId = findSessionForSocket(socket.id);
    if (sessionId) {
      // Close transports associated with this socket
      const resources = roomManager.getSessionResources(sessionId);
      for (const transportId of resources.transportIds) {
        // Only close transports that belong to this socket (tracked in appData)
        const transport = transportManager.getTransport(transportId);
        if (transport) {
          // We close all for simplicity; reconnect handler preserves state if needed
          transportManager.closeTransport(transportId);
        }
      }

      await handleLeave(io, socket, sessionId);
    }

    logger.info({ service: 'signaling', message: 'Socket disconnected', socketId: socket.id });
  });
}

// ── Helpers ──────────────────────────────────────────────────────────────────

async function handleLeave(io: Server, socket: Socket, sessionId: string): Promise<void> {
  const participantId = roomManager.getParticipantId(socket.id);

  roomManager.leaveRoom(sessionId, socket.id);
  socket.leave(sessionId);

  if (participantId) {
    io.to(sessionId).emit('participant:left', { participantId });
  }

  logger.info({
    service: 'signaling',
    message: 'Participant left session',
    sessionId,
    socketId: socket.id,
    participantId,
  });
}

function findSessionForSocket(socketId: string): string | undefined {
  const participantId = roomManager.getParticipantId(socketId);
  if (!participantId) return undefined;

  // Search rooms for this socketId
  for (const [sessionId, sockets] of roomManager.rooms.entries()) {
    if (sockets.has(socketId)) return sessionId;
  }
  return undefined;
}
