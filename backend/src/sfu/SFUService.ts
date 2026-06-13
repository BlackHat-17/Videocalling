/**
 * SFU Service — mediasoup Router lifecycle management.
 * One Router per session, distributed across Workers via round-robin.
 */
import * as mediasoup from 'mediasoup';
import { getNextWorker } from './WorkerPool';
import { logger } from '../shared/logger';

const MEDIA_CODECS: mediasoup.types.RtpCodecCapability[] = [
  {
    kind: 'audio',
    mimeType: 'audio/opus',
    clockRate: 48000,
    channels: 2,
    preferredPayloadType: 100,
  },
  {
    kind: 'video',
    mimeType: 'video/VP8',
    clockRate: 90000,
    preferredPayloadType: 101,
    parameters: {},
  },
];

const routerMap = new Map<string, mediasoup.types.Router>();

/**
 * Create a mediasoup Router for the given session.
 * Assigns it to the next available Worker via round-robin.
 */
export async function createRouter(sessionId: string): Promise<mediasoup.types.Router> {
  const worker = getNextWorker();
  const router = await worker.createRouter({ mediaCodecs: MEDIA_CODECS });
  routerMap.set(sessionId, router);

  logger.info({
    service: 'sfu',
    message: 'Router created',
    sessionId,
    routerId: router.id,
  });

  return router;
}

/**
 * Retrieve the Router for a given session.
 */
export function getRouter(sessionId: string): mediasoup.types.Router | undefined {
  return routerMap.get(sessionId);
}

/**
 * Close the Router for a session and clean up resources.
 */
export function destroyRouter(sessionId: string): void {
  const router = routerMap.get(sessionId);
  if (router && !router.closed) {
    router.close();
  }
  routerMap.delete(sessionId);

  logger.info({ service: 'sfu', message: 'Router destroyed', sessionId });
}

/**
 * Return the RTP capabilities of the Router for a session.
 * Clients use this to initialise their mediasoup Device.
 */
export function getRtpCapabilities(sessionId: string): mediasoup.types.RtpCapabilities | null {
  const router = routerMap.get(sessionId);
  return router ? router.rtpCapabilities : null;
}

export function getActiveRouterCount(): number {
  return routerMap.size;
}

// Object-style export for code that uses sfuService.createRouter() etc.
export const sfuService = {
  createRouter,
  getRouter,
  destroyRouter,
  getRtpCapabilities,
  get activeRouterCount() { return routerMap.size; },
};
