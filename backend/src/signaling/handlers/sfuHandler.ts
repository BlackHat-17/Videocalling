/**
 * SFU Handler — mediasoup transport/producer/consumer signaling events.
 */
import type { Server, Socket } from 'socket.io';
import { roomManager } from '../rooms/RoomManager';
import { sfuService } from '../../sfu/SFUService';
import { transportManager } from '../../sfu/TransportManager';
import { producerManager } from '../../sfu/ProducerManager';
import { consumerManager } from '../../sfu/ConsumerManager';
import { logger } from '../../shared/logger';
import { redis } from '../../db/redis';
import type * as mediasoup from 'mediasoup';

export function registerSfuHandler(io: Server, socket: Socket): void {

  // ── sfu:get-rtp-capabilities ────────────────────────────────────────────────
  socket.on(
    'sfu:get-rtp-capabilities',
    (payload: { sessionId: string }, callback: Function) => {
      try {
        const caps = sfuService.getRtpCapabilities(payload.sessionId);
        if (!caps) {
          return callback({ error: `No router found for session ${payload.sessionId}` });
        }
        callback({ rtpCapabilities: caps });
      } catch (err) {
        logger.error({ service: 'signaling', message: 'sfu:get-rtp-capabilities error', error: (err as Error).message });
        callback({ error: (err as Error).message });
      }
    }
  );

  // ── sfu:create-transport ────────────────────────────────────────────────────
  socket.on(
    'sfu:create-transport',
    async (
      payload: { sessionId: string; direction: 'send' | 'recv' },
      callback: Function
    ) => {
      try {
        const router = sfuService.getRouter(payload.sessionId);
        if (!router) {
          return callback({ error: `No router found for session ${payload.sessionId}` });
        }

        const { transport, params } = await transportManager.createWebRtcTransport(
          router,
          payload.direction
        );

        // Track the transport in room resources
        roomManager.addSessionResource(payload.sessionId, 'transportIds', transport.id);

        callback({ params });
      } catch (err) {
        logger.error({ service: 'signaling', message: 'sfu:create-transport error', error: (err as Error).message });
        callback({ error: (err as Error).message });
      }
    }
  );

  // ── sfu:connect-transport ───────────────────────────────────────────────────
  socket.on(
    'sfu:connect-transport',
    async (
      payload: {
        transportId: string;
        dtlsParameters: mediasoup.types.DtlsParameters;
      },
      callback: Function
    ) => {
      try {
        await transportManager.connectTransport(payload.transportId, payload.dtlsParameters);
        callback({ ok: true });
      } catch (err) {
        logger.error({ service: 'signaling', message: 'sfu:connect-transport error', error: (err as Error).message });
        callback({ error: (err as Error).message });
      }
    }
  );

  // ── sfu:produce ─────────────────────────────────────────────────────────────
  socket.on(
    'sfu:produce',
    async (
      payload: {
        sessionId: string;
        transportId: string;
        kind: 'audio' | 'video';
        rtpParameters: mediasoup.types.RtpParameters;
        appData?: Record<string, unknown>;
      },
      callback: Function
    ) => {
      try {
        const transport = transportManager.getTransport(payload.transportId);
        if (!transport) {
          return callback({ error: `Transport ${payload.transportId} not found` });
        }

        const producer = await producerManager.createProducer(
          transport,
          payload.kind,
          payload.rtpParameters,
          payload.appData
        );

        roomManager.addSessionResource(payload.sessionId, 'producerIds', producer.id);

        // Store producer info in Redis for the recording controller to read
        // Key: session:{sessionId}:producers  Value: JSON array of {id, kind}
        try {
          const redisKey = `session:${payload.sessionId}:producers`;
          const existing = await redis.get(redisKey);
          const producers: Array<{ id: string; kind: string }> = existing
            ? (JSON.parse(existing) as Array<{ id: string; kind: string }>)
            : [];
          // Replace any existing entry for same kind so we always have the latest
          const updated = producers.filter((p) => p.kind !== payload.kind);
          updated.push({ id: producer.id, kind: payload.kind });
          // Keep the key alive for 24 hours (session max lifetime)
          await redis.set(redisKey, JSON.stringify(updated), 'EX', 86400);
        } catch (redisErr) {
          logger.warn({
            service: 'signaling',
            message: 'Failed to store producer in Redis',
            error: (redisErr as Error).message,
          });
        }

        // Notify all OTHER participants in the room about the new producer
        socket.to(payload.sessionId).emit('sfu:new-producer', {
          producerId: producer.id,
          kind: payload.kind,
          appData: payload.appData ?? {},
        });

        callback({ producerId: producer.id });
      } catch (err) {
        logger.error({ service: 'signaling', message: 'sfu:produce error', error: (err as Error).message });
        callback({ error: (err as Error).message });
      }
    }
  );

  // ── sfu:consume ─────────────────────────────────────────────────────────────
  socket.on(
    'sfu:consume',
    async (
      payload: {
        sessionId: string;
        transportId: string;
        producerId: string;
        rtpCapabilities: mediasoup.types.RtpCapabilities;
      },
      callback: Function
    ) => {
      try {
        const router = sfuService.getRouter(payload.sessionId);
        if (!router) {
          return callback({ error: `No router found for session ${payload.sessionId}` });
        }

        const transport = transportManager.getTransport(payload.transportId);
        if (!transport) {
          return callback({ error: `Transport ${payload.transportId} not found` });
        }

        const producer = producerManager.getProducer(payload.producerId);
        if (!producer) {
          return callback({ error: `Producer ${payload.producerId} not found` });
        }

        const { consumer, params } = await consumerManager.createConsumer(
          router,
          transport,
          producer,
          payload.rtpCapabilities
        );

        roomManager.addSessionResource(payload.sessionId, 'consumerIds', consumer.id);

        callback({ params });
      } catch (err) {
        logger.error({ service: 'signaling', message: 'sfu:consume error', error: (err as Error).message });
        callback({ error: (err as Error).message });
      }
    }
  );

  // ── sfu:resume-consumer ─────────────────────────────────────────────────────
  socket.on(
    'sfu:resume-consumer',
    async (payload: { consumerId: string }, callback: Function) => {
      try {
        const consumer = consumerManager.getConsumer(payload.consumerId);
        if (!consumer) {
          return callback({ error: `Consumer ${payload.consumerId} not found` });
        }
        await consumer.resume();
        callback({ ok: true });
      } catch (err) {
        logger.error({ service: 'signaling', message: 'sfu:resume-consumer error', error: (err as Error).message });
        callback({ error: (err as Error).message });
      }
    }
  );

  // ── sfu:pause-producer ──────────────────────────────────────────────────────
  socket.on(
    'sfu:pause-producer',
    async (
      payload: { sessionId: string; producerId: string },
      callback: Function
    ) => {
      try {
        await producerManager.pauseProducer(payload.producerId);
        socket.to(payload.sessionId).emit('sfu:producer-paused', { producerId: payload.producerId });
        callback({ ok: true });
      } catch (err) {
        logger.error({ service: 'signaling', message: 'sfu:pause-producer error', error: (err as Error).message });
        callback({ error: (err as Error).message });
      }
    }
  );

  // ── sfu:resume-producer ─────────────────────────────────────────────────────
  socket.on(
    'sfu:resume-producer',
    async (
      payload: { sessionId: string; producerId: string },
      callback: Function
    ) => {
      try {
        await producerManager.resumeProducer(payload.producerId);
        socket.to(payload.sessionId).emit('sfu:producer-resumed', { producerId: payload.producerId });
        callback({ ok: true });
      } catch (err) {
        logger.error({ service: 'signaling', message: 'sfu:resume-producer error', error: (err as Error).message });
        callback({ error: (err as Error).message });
      }
    }
  );

  // ── sfu:close-producer ──────────────────────────────────────────────────────
  socket.on(
    'sfu:close-producer',
    async (
      payload: { sessionId: string; producerId: string },
      callback: Function
    ) => {
      try {
        producerManager.closeProducer(payload.producerId);
        socket.to(payload.sessionId).emit('sfu:producer-closed', { producerId: payload.producerId });
        callback({ ok: true });
      } catch (err) {
        logger.error({ service: 'signaling', message: 'sfu:close-producer error', error: (err as Error).message });
        callback({ error: (err as Error).message });
      }
    }
  );

  // ── sfu:set-preferred-layers ────────────────────────────────────────────────
  socket.on('sfu:set-preferred-layers', async (
    payload: { consumerId: string; spatialLayer: number; temporalLayer: number },
    callback: Function
  ) => {
    try {
      await consumerManager.setPreferredLayers(payload.consumerId, payload.spatialLayer, payload.temporalLayer);
      callback({ ok: true });
    } catch (err) {
      logger.error({ service: 'signaling', message: 'sfu:set-preferred-layers error', error: (err as Error).message });
      callback({ error: (err as Error).message });
    }
  });
}
