import React, { useRef, useState } from 'react';
import { useAuthStore } from '../../stores/authStore';

interface ShareFileButtonProps {
  /** The current session ID — included in the multipart body */
  sessionId: string;
  /** Called with the created file record after a successful upload */
  onUploaded?: (file: FileRecord) => void;
}

interface FileRecord {
  id: string;
  session_id: string;
  original_filename: string;
  sanitized_filename: string;
  mime_type: string;
  file_size: number;
  minio_key: string;
  analysis_status: string;
  uploaded_at: string;
}

const ACCEPTED_TYPES = '.pdf,.docx,.txt,.csv,.png,.jpg,.jpeg,.gif,.log';

/**
 * ShareFileButton — a visible button that triggers a hidden file input.
 *
 * On file selection, it POSTs to /api/files/upload with multipart form data
 * (including sessionId in the body), shows an upload progress bar, and
 * displays an error message on failure.
 *
 * The visible button matches the icon style used in MediaControls.
 */
export default function ShareFileButton({ sessionId, onUploaded }: ShareFileButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const token = useAuthStore((s) => s.token);

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const handleButtonClick = () => {
    setError(null);
    inputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Reset the input so the same file can be re-selected if needed
    e.target.value = '';

    setError(null);
    setUploading(true);
    setProgress(0);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('sessionId', sessionId);

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();

        xhr.upload.addEventListener('progress', (event) => {
          if (event.lengthComputable) {
            setProgress(Math.round((event.loaded / event.total) * 100));
          }
        });

        xhr.addEventListener('load', () => {
          if (xhr.status === 201) {
            try {
              const data = JSON.parse(xhr.responseText) as { file: FileRecord };
              onUploaded?.(data.file);
              resolve();
            } catch {
              reject(new Error('Invalid response from server'));
            }
          } else {
            let message = `Upload failed (${xhr.status})`;
            try {
              const errData = JSON.parse(xhr.responseText) as { error?: string };
              if (errData.error) message = errData.error;
            } catch { /* ignore */ }
            reject(new Error(message));
          }
        });

        xhr.addEventListener('error', () => reject(new Error('Network error during upload')));
        xhr.addEventListener('abort', () => reject(new Error('Upload aborted')));

        xhr.open('POST', '/api/files/upload');
        if (token) {
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        }
        xhr.send(formData);
      });

      setProgress(100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      // Reset progress after a short delay so the user sees 100% briefly
      setTimeout(() => setProgress(0), 1500);
    }
  };

  return (
    <div className="flex flex-col gap-1">
      {/* Hidden file input */}
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_TYPES}
        onChange={handleFileChange}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />

      {/* Visible trigger button */}
      <button
        type="button"
        onClick={handleButtonClick}
        disabled={uploading}
        className="w-12 h-12 rounded-full flex items-center justify-center transition-colors bg-gray-700 hover:bg-gray-600 disabled:opacity-50 disabled:cursor-not-allowed"
        title={uploading ? 'Uploading…' : 'Share a file'}
        aria-label={uploading ? 'Uploading file…' : 'Share a file'}
      >
        {uploading ? (
          /* Spinner */
          <svg
            className="w-5 h-5 text-white animate-spin"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
            />
          </svg>
        ) : (
          /* Paperclip icon */
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="white"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-5 h-5"
            aria-hidden="true"
          >
            <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
          </svg>
        )}
      </button>

      {/* Progress bar — shown only during upload */}
      {uploading && progress > 0 && (
        <div
          className="w-12 h-1 bg-gray-600 rounded-full overflow-hidden"
          role="progressbar"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Upload progress ${progress}%`}
        >
          <div
            className="h-full bg-blue-500 transition-all duration-150"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}

      {/* Error message */}
      {error && (
        <p
          role="alert"
          className="text-xs text-red-400 max-w-[12rem] break-words"
        >
          {error}
        </p>
      )}
    </div>
  );
}
