import { Request, Response } from 'express';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { fileRepository } from '../../db/repositories/FileRepository';
import { chatRepository } from '../../db/repositories/ChatRepository';
import { uploadFile, getPresignedUrl } from '../../storage/MinioClient';
import { pool } from '../../db/postgres';
import { logger } from '../../shared/logger';

// ─── Constants ────────────────────────────────────────────────────────────────

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/csv',
  'image/png',
  'image/jpeg',
  'image/gif',
  'application/octet-stream',
]);

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.docx',
  '.txt',
  '.csv',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.log',
]);

/** Map of extension → accepted MIME types (many-to-one allowed where needed) */
const EXT_TO_MIME: Record<string, string[]> = {
  '.pdf':  ['application/pdf'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.txt':  ['text/plain'],
  '.csv':  ['text/csv', 'text/plain'],
  '.png':  ['image/png'],
  '.jpg':  ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.gif':  ['image/gif'],
  '.log':  ['text/plain', 'application/octet-stream'],
};

const FILE_BUCKET = 'session-files';
const MAX_FILES_PER_SESSION = 20;
const MAX_TOTAL_SIZE_BYTES = 200 * 1024 * 1024; // 200 MB

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Strip special characters from a filename while preserving the extension.
 */
function sanitizeFilename(original: string): string {
  const ext = path.extname(original).toLowerCase();
  const base = path.basename(original, ext);
  // Keep alphanumerics, hyphens, underscores, dots
  const sanitizedBase = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 200);
  return `${sanitizedBase}${ext}`;
}

/**
 * Fetch the Socket.IO instance lazily to avoid circular imports.
 * The signaling service exports its io from SignalingServer; the API uses
 * a shared EventEmitter bridge instead of a direct import because they run
 * as separate processes.  Here we attempt to reach the signaling server via
 * a fire-and-forget HTTP call so the HTTP transport decouples the services.
 *
 * If the signaling server is not reachable we silently log and continue.
 */
async function broadcastFileMessage(
  sessionId: string,
  fileId: string,
  filename: string,
  mimeType: string,
  fileSize: number,
  senderId: string | null
): Promise<void> {
  try {
    const payload = {
      event: 'chat:file',
      room: sessionId,
      data: { fileId, filename, mimeType, fileSize, senderId },
    };
    // Fire-and-forget to signaling server's internal broadcast endpoint
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000);
    await fetch('http://localhost:4001/internal/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout));
  } catch {
    // Non-fatal — signaling server may not be running in dev
    logger.warn({
      service: 'file-controller',
      message: 'Could not broadcast chat:file to signaling server (non-fatal)',
      sessionId,
    });
  }
}

/**
 * Fire-and-forget request to the AI service to analyze the uploaded file.
 */
function triggerFileAnalysis(fileId: string, sessionId: string): void {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);

  fetch('http://ai-service:4004/api/ai/analyze-file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileId, sessionId }),
    signal: controller.signal,
  })
    .then(() => clearTimeout(timeout))
    .catch(() => {
      clearTimeout(timeout);
      logger.warn({
        service: 'file-controller',
        message: 'Could not reach AI service for file analysis (non-fatal)',
        fileId,
      });
    });
}

// ─── Controllers ─────────────────────────────────────────────────────────────

/**
 * POST /api/files/upload
 * multer middleware is applied in the router (50 MB, memory storage).
 */
export async function uploadFileHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No file attached' });
      return;
    }

    const { sessionId } = req.body as { sessionId?: string };
    if (!sessionId) {
      res.status(400).json({ error: 'sessionId is required' });
      return;
    }

    // ── 1. Validate MIME type ─────────────────────────────────────────────
    const detectedMime = req.file.mimetype;
    if (!ALLOWED_MIME_TYPES.has(detectedMime)) {
      res.status(415).json({ error: `Unsupported file type: ${detectedMime}` });
      return;
    }

    // ── 2. Validate extension ─────────────────────────────────────────────
    const originalExt = path.extname(req.file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(originalExt)) {
      res.status(415).json({ error: `Unsupported file extension: ${originalExt}` });
      return;
    }

    // ── 3. Validate MIME ↔ extension cross-check ──────────────────────────
    const acceptedMimesForExt = EXT_TO_MIME[originalExt] ?? [];
    if (!acceptedMimesForExt.includes(detectedMime)) {
      res.status(415).json({
        error: `MIME type ${detectedMime} does not match extension ${originalExt}`,
      });
      return;
    }

    // ── 4. Per-session limits ─────────────────────────────────────────────
    const limitsResult = await pool.query<{ file_count: string; total_size: string }>(
      `SELECT COUNT(*)::text AS file_count,
              COALESCE(SUM(file_size), 0)::text AS total_size
       FROM session_files
       WHERE session_id = $1`,
      [sessionId]
    );

    const fileCount = parseInt(limitsResult.rows[0]?.file_count ?? '0', 10);
    const totalSize = parseInt(limitsResult.rows[0]?.total_size ?? '0', 10);

    if (fileCount >= MAX_FILES_PER_SESSION) {
      res.status(422).json({ error: `Session has reached the maximum of ${MAX_FILES_PER_SESSION} files` });
      return;
    }

    if (totalSize + req.file.size > MAX_TOTAL_SIZE_BYTES) {
      res.status(422).json({ error: 'Session total file size limit of 200 MB exceeded' });
      return;
    }

    // ── 5. Sanitize filename ──────────────────────────────────────────────
    const sanitized = sanitizeFilename(req.file.originalname);
    const uniqueId = uuidv4();
    const ext = originalExt.replace('.', '');
    const minioKey = `sessions/${sessionId}/${uniqueId}.${ext}`;

    // ── 6. Upload to MinIO ────────────────────────────────────────────────
    await uploadFile(
      FILE_BUCKET,
      minioKey,
      req.file.buffer,
      req.file.size,
      detectedMime
    );

    // ── 7. Persist file record ────────────────────────────────────────────
    const uploaderId = req.user?.userId ?? null;
    const fileRecord = await fileRepository.create({
      sessionId,
      uploaderId,
      uploaderGuestId: null,
      originalFilename: req.file.originalname,
      sanitizedFilename: sanitized,
      mimeType: detectedMime,
      fileExtension: originalExt,
      fileSize: req.file.size,
      minioBucket: FILE_BUCKET,
      minioKey,
    });

    // ── 8. Create chat_messages row (type: 'file') ────────────────────────
    await chatRepository.saveMessage({
      sessionId,
      senderId: uploaderId,
      senderRole: req.user?.role ?? 'customer',
      messageType: 'file',
      content: sanitized,
      fileId: fileRecord.id,
      metadata: {
        originalFilename: req.file.originalname,
        mimeType: detectedMime,
        fileSize: req.file.size,
        minioKey,
      },
    });

    // ── 9. Broadcast via Socket.IO (fire-and-forget) ──────────────────────
    void broadcastFileMessage(
      sessionId,
      fileRecord.id,
      sanitized,
      detectedMime,
      req.file.size,
      uploaderId
    );

    // ── 10. Trigger async AI file analysis (fire-and-forget) ─────────────
    triggerFileAnalysis(fileRecord.id, sessionId);

    logger.info({
      service: 'file-controller',
      message: 'File uploaded',
      fileId: fileRecord.id,
      sessionId,
      minioKey,
      size: req.file.size,
    });

    res.status(201).json({ file: fileRecord });
  } catch (err) {
    logger.error({
      service: 'file-controller',
      message: 'Upload failed',
      error: err instanceof Error ? err.message : String(err),
    });
    res.status(500).json({ error: 'Internal server error' });
  }
}

/**
 * GET /api/files/:id/download
 * Returns a 1-hour presigned MinIO URL for the requested file.
 */
export async function downloadFile(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;

    const fileRecord = await fileRepository.findById(id);
    if (!fileRecord) {
      res.status(404).json({ error: 'File not found' });
      return;
    }

    // Verify the requesting user is a participant or agent of that session
    if (!req.user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const membership = await pool.query(
      `SELECT id FROM session_participants
       WHERE session_id = $1
         AND (user_id = $2 OR guest_id = $2)
       LIMIT 1`,
      [fileRecord.session_id, req.user.userId]
    );

    const isAgent = await pool.query(
      `SELECT id FROM sessions WHERE id = $1 AND agent_id = $2 LIMIT 1`,
      [fileRecord.session_id, req.user.userId]
    );

    if (membership.rows.length === 0 && isAgent.rows.length === 0) {
      res.status(403).json({ error: 'You do not have access to this file' });
      return;
    }

    const url = await getPresignedUrl(fileRecord.minio_bucket, fileRecord.minio_key, 3600);

    res.json({ url });
  } catch (err) {
    logger.error({
      service: 'file-controller',
      message: 'Download presign failed',
      error: err instanceof Error ? err.message : String(err),
    });
    res.status(500).json({ error: 'Internal server error' });
  }
}

/**
 * GET /api/files/:id/analysis
 * Returns the file_analysis record or 404.
 */
export async function getFileAnalysis(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;

    const result = await pool.query(
      `SELECT * FROM file_analysis WHERE file_id = $1 LIMIT 1`,
      [id]
    );

    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Analysis not yet available' });
      return;
    }

    res.json({ analysis: result.rows[0] });
  } catch (err) {
    logger.error({
      service: 'file-controller',
      message: 'Get analysis failed',
      error: err instanceof Error ? err.message : String(err),
    });
    res.status(500).json({ error: 'Internal server error' });
  }
}
