/**
 * Recording Controller
 *
 * Handles start/stop recording (agent-only) and fetching recording records.
 *
 * Producer IDs are retrieved from Redis keys set by the signaling server
 * when a producer is created (key: session:{sessionId}:producers, value: JSON array).
 *
 * Socket events (recording:started, recording:ready) are emitted by calling
 * the signaling server's internal broadcast HTTP endpoint.
 */
import type { Request, Response } from 'express';
import http from 'http';
import { recordingRepository } from '../../db/repositories/RecordingRepository';
import { recordingPipeline } from '../../sfu/RecordingPipeline';
import { sfuService } from '../../sfu/SFUService';
import { getPresignedUrl } from '../../storage/MinioClient';
import { redis } from '../../db/redis';
import { logger } from '../../shared/logger';
import { config } from '../../shared/config';

const RECORDINGS_BUCKET = 'recordings';
/** Presigned URL validity: 7 days in seconds */
const PRESIGNED_EXPIRY_SECONDS = 7 * 24 * 60 * 60;

// ─── Internal broadcast helper ────────────────────────────────────────────────

/**
 * Ask the signaling server to broadcast an event to all participants in a session.
 * The signaling server must expose POST /internal/broadcast.
 */
function broadcastToSession(
  sessionId: string,
  event: string,
  data: unknown
): Promise<void> {
  return new Promise((resolve) => {
    const body = JSON.stringify({ sessionId, event, data });
    const options: http.RequestOptions = {
      hostname: 'localhost',
      port: config.SIGNALING_PORT,
      path: '/internal/broadcast',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
    };

    const req = http.request(options, (res) => {
      res.resume(); // consume response body
      resolve();
    });

    req.on('error', (err) => {
      // Non-fatal — log and continue
      logger.warn({
        service: 'recording',
        message: 'Failed to broadcast event to signaling server',
        event,
        sessionId,
        error: err.message,
      });
      resolve();
    });

    req.setTimeout(3000, () => {
      req.destroy();
      resolve();
    });

    req.write(body);
    req.end();
  });
}

// ─── Controller functions ─────────────────────────────────────────────────────

/**
 * POST /api/recordings/start  (agent only)
 *
 * Starts recording for a session.
 * - Validates no active recording exists
 * - Reads audio/video producer IDs from Redis
 * - Delegates to RecordingPipeline
 * - Creates DB record
 * - Broadcasts recording:started
 */
export async function startRecording(req: Request, res: Response): Promise<void> {
  const { sessionId } = req.body as { sessionId?: string };

  if (!sessionId) {
    res.status(400).json({ error: 'sessionId is required' });
    return;
  }

  try {
    // Check for an already-active recording
    const existing = await recordingRepository.findBySession(sessionId);
    const active = existing.find((r) => r.status === 'recording');
    if (active) {
      res.status(409).json({ error: 'A recording is already in progress for this session' });
      return;
    }

    // Retrieve mediasoup Router
    const router = sfuService.getRouter(sessionId);
    if (!router) {
      res.status(404).json({ error: 'No active router found for this session' });
      return;
    }

    // Read producer IDs from Redis (set by sfuHandler on sfu:produce)
    const producersJson = await redis.get(`session:${sessionId}:producers`);
    if (!producersJson) {
      res.status(404).json({ error: 'No producers found for this session. Ensure participants have enabled their cameras/mics.' });
      return;
    }

    interface ProducerEntry { id: string; kind: 'audio' | 'video' }
    const producers: ProducerEntry[] = JSON.parse(producersJson);
    const audioProducer = producers.find((p) => p.kind === 'audio');
    const videoProducer = producers.find((p) => p.kind === 'video');

    if (!audioProducer || !videoProducer) {
      res.status(422).json({ error: 'Both audio and video producers are required to start recording' });
      return;
    }

    // Start the FFmpeg recording pipeline
    await recordingPipeline.startRecording(sessionId, router, audioProducer.id, videoProducer.id);

    // Persist the recording record
    const startedBy = req.user!.userId;
    const recording = await recordingRepository.create({ sessionId, startedBy });

    // Broadcast recording:started to all session participants
    await broadcastToSession(sessionId, 'recording:started', {
      recordingId: recording.id,
      sessionId,
      startTime: recording.start_time,
    });

    logger.info({ service: 'recording', message: 'Recording started', sessionId, recordingId: recording.id });

    res.status(200).json({ recording });
  } catch (err) {
    logger.error({ service: 'recording', message: 'startRecording error', error: (err as Error).message, sessionId });
    res.status(500).json({ error: 'Failed to start recording' });
  }
}

/**
 * POST /api/recordings/stop  (agent only)
 *
 * Stops the active recording for a session.
 * - Updates DB to status:'processing'
 * - Waits for FFmpeg to finish (async via setTimeout)
 * - Updates DB to status:'ready'
 * - Generates presigned URL
 * - Broadcasts recording:ready
 */
export async function stopRecording(req: Request, res: Response): Promise<void> {
  const { sessionId } = req.body as { sessionId?: string };

  if (!sessionId) {
    res.status(400).json({ error: 'sessionId is required' });
    return;
  }

  try {
    // Find the active recording
    const existing = await recordingRepository.findBySession(sessionId);
    const activeRecording = existing.find((r) => r.status === 'recording');
    if (!activeRecording) {
      res.status(404).json({ error: 'No active recording found for this session' });
      return;
    }

    // Delegate to pipeline — returns the MinIO key once FFmpeg has stopped
    const minioKey = await recordingPipeline.stopRecording(sessionId);

    // Immediately update DB to 'processing'
    await recordingRepository.updateStatus(activeRecording.id, 'processing', {
      endTime: new Date(),
    });

    // Respond immediately so the agent doesn't wait for the full upload
    res.status(200).json({ recordingId: activeRecording.id, status: 'processing' });

    // After a short delay, assume the MinIO upload has completed and mark ready.
    // In production this should be driven by a MinIO completion event or a
    // callback from the recording pipeline.
    setTimeout(async () => {
      try {
        // Attempt to stat the object to get its size
        let fileSize = 0;
        try {
          const { minioClient } = await import('../../storage/MinioClient');
          const stat = await minioClient.statObject(
            RECORDINGS_BUCKET,
            minioKey
          );
          fileSize = stat.size;
        } catch {
          // If stat fails the file may not be fully uploaded yet; use 0
        }

        const duration =
          activeRecording.start_time
            ? Math.round((Date.now() - new Date(activeRecording.start_time).getTime()) / 1000)
            : null;

        await recordingRepository.updateStatus(activeRecording.id, 'ready', {
          durationSeconds: duration,
          fileSizeBytes: fileSize,
        });

        await recordingRepository.setReady(activeRecording.id, minioKey, fileSize);

        const url = await getPresignedUrl(RECORDINGS_BUCKET, minioKey, PRESIGNED_EXPIRY_SECONDS);

        await broadcastToSession(sessionId, 'recording:ready', {
          recordingId: activeRecording.id,
          sessionId,
          url,
        });

        logger.info({ service: 'recording', message: 'Recording ready', sessionId, minioKey });
      } catch (innerErr) {
        logger.error({
          service: 'recording',
          message: 'Failed to finalise recording',
          sessionId,
          error: (innerErr as Error).message,
        });

        await recordingRepository.updateStatus(activeRecording.id, 'failed', {
          errorMessage: (innerErr as Error).message,
        }).catch(() => {});
      }
    }, 2000);
  } catch (err) {
    logger.error({ service: 'recording', message: 'stopRecording error', error: (err as Error).message, sessionId });
    res.status(500).json({ error: 'Failed to stop recording' });
  }
}

/**
 * GET /api/recordings/:sessionId
 *
 * Returns all recording records for a session.
 * Appends a presigned URL for each 'ready' recording.
 */
export async function getRecording(req: Request, res: Response): Promise<void> {
  const { sessionId } = req.params;

  try {
    const recordings = await recordingRepository.findBySession(sessionId);

    // Attach presigned URLs for ready recordings
    const enriched = await Promise.all(
      recordings.map(async (rec) => {
        if (rec.status === 'ready' && rec.minio_key) {
          try {
            const url = await getPresignedUrl(
              rec.minio_bucket ?? RECORDINGS_BUCKET,
              rec.minio_key,
              PRESIGNED_EXPIRY_SECONDS
            );
            return { ...rec, url };
          } catch {
            return { ...rec, url: null };
          }
        }
        return { ...rec, url: null };
      })
    );

    res.status(200).json({ recordings: enriched });
  } catch (err) {
    logger.error({ service: 'recording', message: 'getRecording error', error: (err as Error).message, sessionId });
    res.status(500).json({ error: 'Failed to fetch recordings' });
  }
}
