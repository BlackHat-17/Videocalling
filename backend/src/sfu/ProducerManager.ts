/**
 * Producer Manager — mediasoup Producer lifecycle.
 * Tracks all active Producers and supports pause/resume/close.
 */
import * as mediasoup from 'mediasoup';
import { logger } from '../shared/logger';

const producerMap = new Map<string, mediasoup.types.Producer>();

/**
 * Create a Producer on the given transport.
 */
export async function createProducer(
  transport: mediasoup.types.WebRtcTransport,
  kind: 'audio' | 'video',
  rtpParameters: mediasoup.types.RtpParameters,
  appData?: Record<string, unknown>
): Promise<mediasoup.types.Producer> {
  const producer = await transport.produce({
    kind,
    rtpParameters,
    appData: appData ?? {},
  });

  producerMap.set(producer.id, producer);

  producer.on('transportclose', () => {
    producerMap.delete(producer.id);
  });

  logger.info({
    service: 'sfu',
    message: 'Producer created',
    producerId: producer.id,
    kind,
  });

  return producer;
}

/**
 * Pause a Producer (e.g. when participant mutes).
 */
export async function pauseProducer(producerId: string): Promise<void> {
  const producer = producerMap.get(producerId);
  if (!producer) throw new Error(`Producer ${producerId} not found`);
  await producer.pause();
  logger.info({ service: 'sfu', message: 'Producer paused', producerId });
}

/**
 * Resume a previously paused Producer.
 */
export async function resumeProducer(producerId: string): Promise<void> {
  const producer = producerMap.get(producerId);
  if (!producer) throw new Error(`Producer ${producerId} not found`);
  await producer.resume();
  logger.info({ service: 'sfu', message: 'Producer resumed', producerId });
}

/**
 * Close a Producer and remove it from the map.
 */
export function closeProducer(producerId: string): void {
  const producer = producerMap.get(producerId);
  if (producer && !producer.closed) {
    producer.close();
  }
  producerMap.delete(producerId);
  logger.info({ service: 'sfu', message: 'Producer closed', producerId });
}

/**
 * Retrieve a Producer by ID.
 */
export function getProducer(producerId: string): mediasoup.types.Producer | undefined {
  return producerMap.get(producerId);
}

export function getProducerCount(): number {
  return producerMap.size;
}

// Object-style export for backward compatibility
export const producerManager = {
  createProducer,
  pauseProducer,
  resumeProducer,
  closeProducer,
  getProducer,
  get producerCount() { return producerMap.size; },
};
