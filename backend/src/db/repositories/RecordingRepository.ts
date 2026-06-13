import { pool } from '../postgres';

// ─── Interfaces ──────────────────────────────────────────────────────────────

export type RecordingStatus = 'recording' | 'processing' | 'ready' | 'failed';

export interface RecordingRecord {
  id: string;
  session_id: string;
  started_by: string;
  status: RecordingStatus;
  start_time: Date;
  end_time: Date | null;
  duration_seconds: number | null;
  file_size_bytes: number | null;
  minio_bucket: string | null;
  minio_key: string | null;
  error_message: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface UpdateStatusData {
  endTime?: Date | null;
  durationSeconds?: number | null;
  fileSizeBytes?: number | null;
  errorMessage?: string | null;
}

// ─── Repository ───────────────────────────────────────────────────────────────

export class RecordingRepository {
  /**
   * Insert a new recording record with status 'recording'.
   */
  async create(data: { sessionId: string; startedBy: string }): Promise<RecordingRecord> {
    const result = await pool.query<RecordingRecord>(
      `INSERT INTO recordings (session_id, started_by, status, start_time)
       VALUES ($1, $2, 'recording', NOW())
       RETURNING *`,
      [data.sessionId, data.startedBy]
    );
    return result.rows[0];
  }

  /**
   * Find all recordings for a session ordered by created_at DESC.
   */
  async findBySession(sessionId: string): Promise<RecordingRecord[]> {
    const result = await pool.query<RecordingRecord>(
      `SELECT * FROM recordings WHERE session_id = $1 ORDER BY created_at DESC`,
      [sessionId]
    );
    return result.rows;
  }

  /**
   * Update the status of a recording, with optional end_time, duration,
   * file size, and error message fields.
   */
  async updateStatus(
    id: string,
    status: RecordingStatus,
    data: UpdateStatusData = {}
  ): Promise<RecordingRecord | null> {
    const result = await pool.query<RecordingRecord>(
      `UPDATE recordings
       SET status           = $2,
           end_time         = COALESCE($3, end_time),
           duration_seconds = COALESCE($4, duration_seconds),
           file_size_bytes  = COALESCE($5, file_size_bytes),
           error_message    = COALESCE($6, error_message),
           updated_at       = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        status,
        data.endTime ?? null,
        data.durationSeconds ?? null,
        data.fileSizeBytes ?? null,
        data.errorMessage ?? null,
      ]
    );
    return result.rows[0] ?? null;
  }

  /**
   * Mark a recording as 'ready', setting the MinIO key and file size.
   */
  async setReady(
    id: string,
    minioKey: string,
    fileSize: number
  ): Promise<RecordingRecord | null> {
    const result = await pool.query<RecordingRecord>(
      `UPDATE recordings
       SET status          = 'ready',
           minio_bucket    = 'recordings',
           minio_key       = $2,
           file_size_bytes = $3,
           end_time        = COALESCE(end_time, NOW()),
           updated_at      = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, minioKey, fileSize]
    );
    return result.rows[0] ?? null;
  }

  /**
   * Find a single recording by ID.
   */
  async findById(id: string): Promise<RecordingRecord | null> {
    const result = await pool.query<RecordingRecord>(
      `SELECT * FROM recordings WHERE id = $1`,
      [id]
    );
    return result.rows[0] ?? null;
  }
}

export const recordingRepository = new RecordingRepository();
