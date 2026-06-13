/**
 * Recording Pipeline.
 * Uses mediasoup PlainTransport to pipe RTP streams to FFmpeg,
 * which muxes them into an MP4 file uploaded to MinIO.
 */
import * as mediasoup from 'mediasoup';
import { spawn, ChildProcess } from 'child_process';
import { PassThrough } from 'stream';
import { minioClient, ensureBucket } from '../storage/MinioClient';
import { logger } from '../shared/logger';

const RECORDINGS_BUCKET = 'recordings';

interface RecordingState {
  ffmpeg: ChildProcess;
  audioTransport: mediasoup.types.PlainTransport;
  videoTransport: mediasoup.types.PlainTransport;
  audioConsumer: mediasoup.types.Consumer;
  videoConsumer: mediasoup.types.Consumer;
  minioKey: string;
  uploadFinished: boolean;
}

const recordingMap = new Map<string, RecordingState>();

function buildRtpSdp(
  ip: string,
  port: number,
  payloadType: number,
  codecName: string,
  clockRate: number,
  channels?: number
): string {
  const channelLine = channels && channels > 1 ? `/${channels}` : '';
  return [
    'v=0',
    'o=- 0 0 IN IP4 127.0.0.1',
    's=FFmpeg',
    `c=IN IP4 ${ip}`,
    't=0 0',
    `m=audio ${port} RTP/AVP ${payloadType}`,
    `a=rtpmap:${payloadType} ${codecName}/${clockRate}${channelLine}`,
    'a=recvonly',
    '',
  ].join('\r\n');
}

function buildVideoRtpSdp(
  ip: string,
  port: number,
  payloadType: number,
  codecName: string,
  clockRate: number
): string {
  return [
    'v=0',
    'o=- 0 0 IN IP4 127.0.0.1',
    's=FFmpeg',
    `c=IN IP4 ${ip}`,
    't=0 0',
    `m=video ${port} RTP/AVP ${payloadType}`,
    `a=rtpmap:${payloadType} ${codecName}/${clockRate}`,
    'a=recvonly',
    '',
  ].join('\r\n');
}

/**
 * Start recording a session by creating PlainTransports for audio and video,
 * spinning up FFmpeg, and piping its output to a MinIO upload stream.
 */
export async function startRecording(
  sessionId: string,
  router: mediasoup.types.Router,
  audioProducerId: string,
  videoProducerId: string
): Promise<void> {
  if (recordingMap.has(sessionId)) {
    throw new Error(`Recording already in progress for session ${sessionId}`);
  }

  await ensureBucket(RECORDINGS_BUCKET);

  // Create PlainTransports to receive RTP from mediasoup
  const audioTransport = await router.createPlainTransport({
    listenIp: { ip: '127.0.0.1' },
    rtcpMux: true,
    comedia: false,
  });

  const videoTransport = await router.createPlainTransport({
    listenIp: { ip: '127.0.0.1' },
    rtcpMux: true,
    comedia: false,
  });

  // Consume the producers on the plain transports
  const audioConsumer = await audioTransport.consume({
    producerId: audioProducerId,
    rtpCapabilities: router.rtpCapabilities,
    paused: false,
  });

  const videoConsumer = await videoTransport.consume({
    producerId: videoProducerId,
    rtpCapabilities: router.rtpCapabilities,
    paused: false,
  });

  // Connect plain transports back to the local process (loopback)
  await audioTransport.connect({
    ip: '127.0.0.1',
    port: audioTransport.tuple.localPort,
  });

  await videoTransport.connect({
    ip: '127.0.0.1',
    port: videoTransport.tuple.localPort,
  });

  // Build SDP strings for FFmpeg
  const audioCodec = audioConsumer.rtpParameters.codecs[0];
  const videoCodec = videoConsumer.rtpParameters.codecs[0];

  const audioSdp = buildRtpSdp(
    '127.0.0.1',
    audioTransport.tuple.localPort,
    audioCodec.payloadType,
    audioCodec.mimeType.split('/')[1],
    audioCodec.clockRate,
    audioCodec.channels ?? 2
  );

  const videoSdp = buildVideoRtpSdp(
    '127.0.0.1',
    videoTransport.tuple.localPort,
    videoCodec.payloadType,
    videoCodec.mimeType.split('/')[1],
    videoCodec.clockRate
  );

  const minioKey = `sessions/${sessionId}/${Date.now()}.mp4`;

  // Spawn FFmpeg to mux audio+video into MP4 via stdout
  const ffmpeg = spawn('ffmpeg', [
    '-protocol_whitelist', 'rtp,udp,file,pipe,data',
    '-i', `data:application/sdp;base64,${Buffer.from(audioSdp).toString('base64')}`,
    '-i', `data:application/sdp;base64,${Buffer.from(videoSdp).toString('base64')}`,
    '-c:v', 'copy',
    '-c:a', 'aac',
    '-movflags', '+faststart',
    '-f', 'mp4',
    'pipe:1',
  ]);

  const state: RecordingState = {
    ffmpeg,
    audioTransport,
    videoTransport,
    audioConsumer,
    videoConsumer,
    minioKey,
    uploadFinished: false,
  };

  recordingMap.set(sessionId, state);

  // Pipe FFmpeg stdout to MinIO
  const passThrough = new PassThrough();
  ffmpeg.stdout?.pipe(passThrough);

  ffmpeg.stderr?.on('data', (data: Buffer) => {
    logger.debug({
      service: 'sfu',
      message: `FFmpeg stderr [${sessionId}]: ${data.toString()}`,
    });
  });

  ffmpeg.on('error', (err) => {
    logger.error({ service: 'recording', message: 'FFmpeg error', sessionId, error: err.message });
  });

  // Upload to MinIO — size unknown so we pass undefined
  minioClient
    .putObject(RECORDINGS_BUCKET, minioKey, passThrough, undefined, {
      'Content-Type': 'video/mp4',
    })
    .then(() => {
      state.uploadFinished = true;
      logger.info({ service: 'sfu', message: 'Recording uploaded to MinIO', sessionId, minioKey });
    })
    .catch((err: Error) => {
      logger.error({ service: 'sfu', message: `MinIO upload error for session ${sessionId}`, error: err });
    });

  logger.info({ service: 'recording', message: 'Recording started', sessionId, minioKey });
}

/**
 * Stop recording: SIGTERM FFmpeg, finalize MinIO upload.
 * Returns the MinIO key so the caller can update the DB record.
 */
export async function stopRecording(sessionId: string): Promise<string> {
  const state = recordingMap.get(sessionId);
  if (!state) {
    throw new Error(`No active recording for session ${sessionId}`);
  }

  // Terminate FFmpeg gracefully
  state.ffmpeg.kill('SIGTERM');

  // Close mediasoup consumers and transports
  if (!state.audioConsumer.closed) state.audioConsumer.close();
  if (!state.videoConsumer.closed) state.videoConsumer.close();
  if (!state.audioTransport.closed) state.audioTransport.close();
  if (!state.videoTransport.closed) state.videoTransport.close();

  recordingMap.delete(sessionId);

  logger.info({ service: 'recording', message: 'Recording stopped', sessionId, minioKey: state.minioKey });

  return state.minioKey;
}

export function isRecording(sessionId: string): boolean {
  return recordingMap.has(sessionId);
}

// Object-style export for backward compatibility
export const recordingPipeline = {
  startRecording,
  stopRecording,
  isRecording,
};
