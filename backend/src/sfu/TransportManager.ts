/**
 * Transport Manager — WebRtcTransport creation and lifecycle.
 * Manages send and receive transports for each participant.
 */
import * as mediasoup from 'mediasoup';
import { config } from '../shared/config';
import { logger } from '../shared/logger';

const transportMap = new Map<string, mediasoup.types.WebRtcTransport>();

export interface WebRtcTransportParams {
  id: string;
  iceParameters: mediasoup.types.IceParameters;
  iceCandidates: mediasoup.types.IceCandidate[];
  dtlsParameters: mediasoup.types.DtlsParameters;
}

/**
 * Create a WebRtcTransport on the given Router.
 * Returns the transport along with the ICE/DTLS parameters the client needs.
 */
export async function createWebRtcTransport(
  router: mediasoup.types.Router,
  direction: 'send' | 'recv'
): Promise<{ transport: mediasoup.types.WebRtcTransport; params: WebRtcTransportParams }> {
  const transport = await router.createWebRtcTransport({
    listenIps: [
      {
        ip: '0.0.0.0',
        announcedIp: config.MEDIASOUP_ANNOUNCED_IP,
      },
    ],
    enableUdp: true,
    enableTcp: true,
    preferUdp: true,
    initialAvailableOutgoingBitrate: 800_000,
  });

  transportMap.set(transport.id, transport);

  transport.on('dtlsstatechange', (dtlsState: mediasoup.types.DtlsState) => {
    if (dtlsState === 'closed') {
      transportMap.delete(transport.id);
    }
  });

  logger.info({
    service: 'sfu',
    message: 'WebRtcTransport created',
    transportId: transport.id,
    direction,
  });

  const params: WebRtcTransportParams = {
    id: transport.id,
    iceParameters: transport.iceParameters,
    iceCandidates: transport.iceCandidates,
    dtlsParameters: transport.dtlsParameters,
  };

  return { transport, params };
}

/**
 * Complete the DTLS handshake for an existing transport.
 */
export async function connectTransport(
  transportId: string,
  dtlsParameters: mediasoup.types.DtlsParameters
): Promise<void> {
  const transport = transportMap.get(transportId);
  if (!transport) {
    throw new Error(`Transport ${transportId} not found`);
  }
  await transport.connect({ dtlsParameters });

  logger.info({ service: 'sfu', message: 'Transport connected', transportId });
}

/**
 * Retrieve a transport by ID.
 */
export function getTransport(transportId: string): mediasoup.types.WebRtcTransport | undefined {
  return transportMap.get(transportId);
}

/**
 * Close a transport and remove it from the map.
 */
export function closeTransport(transportId: string): void {
  const transport = transportMap.get(transportId);
  if (transport && !transport.closed) {
    transport.close();
  }
  transportMap.delete(transportId);

  logger.info({ service: 'sfu', message: 'Transport closed', transportId });
}

export function getTransportCount(): number {
  return transportMap.size;
}

// Object-style export for backward compatibility
export const transportManager = {
  createWebRtcTransport,
  connectTransport,
  getTransport,
  closeTransport,
  get transportCount() { return transportMap.size; },
};
