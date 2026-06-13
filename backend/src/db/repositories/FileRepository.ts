import { pool } from '../postgres';

// ─── Interfaces ──────────────────────────────────────────────────────────────

export interface FileRecord {
  id: string;
  session_id: string;
  uploader_id: string | null;
  uploader_guest_id: string | null;
  original_filename: string;
  sanitized_filename: string;
  mime_type: string;
  file_extension: string;
  file_size: number;
  minio_bucket: string;
  minio_key: string;
  analysis_status: 'pending' | 'processing' | 'completed' | 'failed';
  uploaded_at: Date;
}

export interface CreateFileData {
  sessionId: string;
  uploaderId?: string | null;
  uploaderGuestId?: string | null;
  originalFilename: string;
  sanitizedFilename: string;
  mimeType: string;
  fileExtension: string;
  fileSize: number;
  minioBucket: string;
  minioKey: string;
}

// ─── Repository ───────────────────────────────────────────────────────────────

export class FileRepository {
  /**
   * Insert a new file record into session_files.
   */
  async create(data: CreateFileData): Promise<FileRecord> {
    const {
      sessionId,
      uploaderId = null,
      uploaderGuestId = null,
      originalFilename,
      sanitizedFilename,
      mimeType,
      fileExtension,
      fileSize,
      minioBucket,
      minioKey,
    } = data;

    const result = await pool.query<FileRecord>(
      `INSERT INTO session_files
         (session_id, uploader_id, uploader_guest_id, original_filename,
          sanitized_filename, mime_type, file_extension, file_size,
          minio_bucket, minio_key, analysis_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending')
       RETURNING *`,
      [
        sessionId,
        uploaderId,
        uploaderGuestId,
        originalFilename,
        sanitizedFilename,
        mimeType,
        fileExtension,
        fileSize,
        minioBucket,
        minioKey,
      ]
    );

    return result.rows[0];
  }

  /**
   * Find a file record by its primary key.
   */
  async findById(id: string): Promise<FileRecord | null> {
    const result = await pool.query<FileRecord>(
      `SELECT * FROM session_files WHERE id = $1`,
      [id]
    );
    return result.rows[0] ?? null;
  }

  /**
   * Find all files for a session, ordered by upload time ascending.
   */
  async findBySession(sessionId: string): Promise<FileRecord[]> {
    const result = await pool.query<FileRecord>(
      `SELECT * FROM session_files WHERE session_id = $1 ORDER BY uploaded_at ASC`,
      [sessionId]
    );
    return result.rows;
  }

  /**
   * Update the analysis_status of a file record.
   */
  async updateAnalysisStatus(
    id: string,
    status: 'pending' | 'processing' | 'completed' | 'failed'
  ): Promise<FileRecord | null> {
    const result = await pool.query<FileRecord>(
      `UPDATE session_files SET analysis_status = $2 WHERE id = $1 RETURNING *`,
      [id, status]
    );
    return result.rows[0] ?? null;
  }
}

export const fileRepository = new FileRepository();
