import { useRef, useCallback } from 'react';
import type { Device } from 'mediasoup-client';
import type { Transport, Producer, Consumer } from 'mediasoup-client/types';
import { loadDevice, createSendTransport, createRecvTransport } from '../services/mediasoupClient';
import { useSocket } from './useSocket';
import { useMediaStore } from '../stores/mediaStore';
import { api } from '../services/api';
import type { RemoteStream } from '../stores/mediaStore';

const SIMULCAST_ENCODINGS = [
  { rid: 'r0', maxBitrate: 150_000, scaleResolutionDownBy: 4 },
  { rid: 'r1', maxBitrate: 400_000, scaleResolutionDownBy: 2 },
  { rid: 'r2', maxBitrate: 2_500_000, scaleResolutionDownBy: 1 },
];

/**
 * Manages the mediasoup Device, SendTransport, RecvTransport, Producers, and Consumers
 * for a given session.
 */
export function useMediasoup(sessionId: string) {
  const socket = useSocket();
  const { setLocalStream, addRemoteStream } = useMediaStore();

  const deviceRef = useRef<Device | null>(null);
  const sendTransportRef = useRef<Transport | null>(null);
  const recvTransportRef = useRef<Transport | null>(null);
  const producersRef = useRef<Map<string, Producer>>(new Map());
  const consumersRef = useRef<Map<string, Consumer>>(new Map());

  /** Load mediasoup Device from router RTP capabilities */
  const loadDeviceFromServer = useCallback(async (): Promise<Device> => {
    if (deviceRef.current) return deviceRef.current;

    let rtpCapabilities: object;
    try {
      // Prefer REST endpoint when available
      const { data } = await api.get('/api/sfu/rtp-capabilities');
      rtpCapabilities = data;
    } catch {
      // Fall back to socket
      rtpCapabilities = await new Promise<object>((resolve, reject) => {
        socket.emit('sfu:get-rtp-capabilities', { sessionId }, (res: any) => {
          if (res?.error) reject(new Error(res.error));
          else resolve(res);
        });
      });
    }

    const device = await loadDevice(rtpCapabilities);
    deviceRef.current = device;
    return device;
  }, [socket, sessionId]);

  /**
   * Publish a local MediaStream.
   * Loads the device, creates the send transport, and produces audio + video
   * with simulcast encodings for video.
   */
  const publishMedia = useCallback(
    async (stream: MediaStream): Promise<void> => {
      const device = await loadDeviceFromServer();

      if (!sendTransportRef.current) {
        sendTransportRef.current = await createSendTransport(device, socket, sessionId);
      }

      setLocalStream(stream);

      for (const track of stream.getTracks()) {
        const encodings = track.kind === 'video' ? SIMULCAST_ENCODINGS : undefined;
        const producer = await sendTransportRef.current.produce({ track, encodings });
        producersRef.current.set(producer.id, producer);
      }
    },
    [socket, sessionId, loadDeviceFromServer, setLocalStream]
  );

  /**
   * Subscribe to a remote producer.
   * Creates the recv transport on first call, emits sfu:consume, returns a MediaStream.
   */
  const subscribe = useCallback(
    async (
      producerId: string,
      participantMeta?: { participantId: string; displayName: string; role: 'agent' | 'customer' }
    ): Promise<MediaStream> => {
      const device = await loadDeviceFromServer();

      if (!recvTransportRef.current) {
        recvTransportRef.current = await createRecvTransport(device, socket, sessionId);
      }

      const consumerParams = await new Promise<any>((resolve, reject) => {
        socket.emit(
          'sfu:consume',
          {
            sessionId,
            transportId: recvTransportRef.current!.id,
            producerId,
            rtpCapabilities: device.rtpCapabilities,
          },
          (res: any) => {
            if (res?.error) reject(new Error(res.error));
            else resolve(res);
          }
        );
      });

      const consumer = await recvTransportRef.current.consume(consumerParams);
      consumersRef.current.set(consumer.id, consumer);

      // Resume consumer on server
      socket.emit('sfu:resume-consumer', { consumerId: consumer.id });

      const mediaStream = new MediaStream([consumer.track]);

      // Persist to store if we have participant metadata
      if (participantMeta) {
        const remoteStream: RemoteStream = {
          participantId: participantMeta.participantId,
          displayName: participantMeta.displayName,
          role: participantMeta.role,
          stream: mediaStream,
          audioMuted: false,
          videoDisabled: false,
          qualityProfile: '720p',
        };
        addRemoteStream(participantMeta.participantId, remoteStream);
      }

      return mediaStream;
    },
    [socket, sessionId, loadDeviceFromServer, addRemoteStream]
  );

  /** Pause / resume the local audio producer */
  const setAudioEnabled = useCallback(
    (enabled: boolean) => {
      producersRef.current.forEach((producer) => {
        if (producer.track?.kind === 'audio') {
          if (enabled) producer.resume();
          else producer.pause();
        }
      });
    },
    []
  );

  /** Pause / resume the local video producer */
  const setVideoEnabled = useCallback(
    (enabled: boolean) => {
      producersRef.current.forEach((producer) => {
        if (producer.track?.kind === 'video') {
          if (enabled) producer.resume();
          else producer.pause();
        }
      });
    },
    []
  );

  /** Close all transports and clean up */
  const close = useCallback(() => {
    sendTransportRef.current?.close();
    recvTransportRef.current?.close();
    sendTransportRef.current = null;
    recvTransportRef.current = null;
    deviceRef.current = null;
    producersRef.current.clear();
    consumersRef.current.clear();
  }, []);

  /**
   * Set preferred simulcast layers for a consumer identified by its associated producerId.
   * Emits `sfu:set-preferred-layers` to the signaling server.
   *
   * @param producerId - The remote producer whose consumer we want to adjust
   * @param spatialLayer - Desired spatial layer (0 = lowest, 2 = highest)
   * @param temporalLayer - Desired temporal layer (0 = lowest, 2 = highest)
   */
  const setConsumerQuality = useCallback(
    (producerId: string, spatialLayer: number, temporalLayer: number) => {
      // Find the consumer that was created for this producerId
      let targetConsumerId: string | undefined;
      consumersRef.current.forEach((consumer, consumerId) => {
        if ((consumer as any).producerId === producerId) {
          targetConsumerId = consumerId;
        }
      });

      if (!targetConsumerId) {
        console.warn(`setConsumerQuality: no consumer found for producerId ${producerId}`);
        return;
      }

      socket.emit('sfu:set-preferred-layers', {
        consumerId: targetConsumerId,
        spatialLayer,
        temporalLayer,
      });
    },
    [socket]
  );

  return {
    publishMedia,
    subscribe,
    setAudioEnabled,
    setVideoEnabled,
    setConsumerQuality,
    close,
    deviceRef,
    sendTransportRef,
    recvTransportRef,
    producersRef,
  };
}
