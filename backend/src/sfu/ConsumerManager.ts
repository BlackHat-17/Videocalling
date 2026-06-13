/**
 * Consumer Manager — mediasoup Consumer lifecycle.
 * Creates consumers that forward a Producer's stream to a receiving participant.
 */
import * as mediasoup from 'mediasoup';
import { logger } from '../shared/logger';

const consumerMap = new Map<string, mediasoup.types.Consumer>();

export interface ConsumerParams {
  id: string;
  producerId: string;
  kind: mediasoup.types.MediaKind;
  rtpParameters: mediasoup.types.RtpParameters;
}

/**
 * Create a Consumer that pipes the given Producer's stream to the transport.
 * Returns the Consumer plus the parameters the client needs to consume.
 */
export async function createConsumer(
  router: mediasoup.types.Router,
  transport: mediasoup.types.WebRtcTransport,
  producer: mediasoup.types.Producer,
  rtpCapabilities: mediasoup.types.RtpCapabilities
): Promise<{ consumer: mediasoup.types.Consumer; params: ConsumerParams }> {
  if (!router.canConsume({ producerId: producer.id, rtpCapabilities })) {
    throw new Error(
      `Router cannot consume producer ${producer.id} with given RTP capabilities`
    );
  }

  const consumer = await transport.consume({
    producerId: producer.id,
    rtpCapabilities,
    paused: false,
  });

  consumerMap.set(consumer.id, consumer);

  consumer.on('transportclose', () => {
    consumerMap.delete(consumer.id);
  });

  consumer.on('producerclose', () => {
    consumerMap.delete(consumer.id);
  });

  logger.info({
    service: 'sfu',
    message: 'Consumer created',
    consumerId: consumer.id,
    producerId: producer.id,
    kind: consumer.kind,
  });

  const params: ConsumerParams = {
    id: consumer.id,
    producerId: producer.id,
    kind: consumer.kind,
    rtpParameters: consumer.rtpParameters,
  };

  return { consumer, params };
}

/**
 * Set the simulcast/SVC preferred layers for a Consumer.
 */
export async function setPreferredLayers(
  consumerId: string,
  spatialLayer: number,
  temporalLayer: number
): Promise<void> {
  const consumer = consumerMap.get(consumerId);
  if (!consumer) throw new Error(`Consumer ${consumerId} not found`);
  if (consumer.kind === 'video') {
    await consumer.setPreferredLayers({ spatialLayer, temporalLayer });
    logger.info({
      service: 'sfu',
      message: 'Consumer preferred layers set',
      consumerId,
      spatialLayer,
      temporalLayer,
    });
  }
}

/**
 * Close a Consumer and remove it from the map.
 */
export function closeConsumer(consumerId: string): void {
  const consumer = consumerMap.get(consumerId);
  if (consumer && !consumer.closed) {
    consumer.close();
  }
  consumerMap.delete(consumerId);
  logger.info({ service: 'sfu', message: 'Consumer closed', consumerId });
}

/**
 * Retrieve a Consumer by ID.
 */
export function getConsumer(consumerId: string): mediasoup.types.Consumer | undefined {
  return consumerMap.get(consumerId);
}

export function getConsumerCount(): number {
  return consumerMap.size;
}

// Object-style export for backward compatibility
export const consumerManager = {
  createConsumer,
  setPreferredLayers,
  closeConsumer,
  getConsumer,
  get consumerCount() { return consumerMap.size; },
};
