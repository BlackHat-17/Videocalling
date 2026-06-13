import React, { useState } from 'react';
import { api } from '../../services/api';
import type { ChatMessage } from '../../stores/chatStore';

interface FileMessageProps {
  message: ChatMessage;
  isOwn: boolean;
}

/** Human-readable byte size */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Generic file icon SVG */
function FileIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="w-8 h-8 shrink-0 text-gray-300"
      aria-hidden="true"
    >
      <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <polyline points="13 2 13 9 20 9" />
    </svg>
  );
}

/**
 * FileMessage displays a shared file in the chat.
 * On click it fetches a presigned download URL from `/api/files/:id/download`
 * and opens the file in a new tab.
 */
export default function FileMessage({ message, isOwn }: FileMessageProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const meta = message.metadata as
    | { fileName?: string; fileSize?: number }
    | undefined;

  const fileName = meta?.fileName ?? message.content ?? 'file';
  const fileSize = meta?.fileSize;

  const handleDownload = async () => {
    if (!message.fileId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ url: string }>(
        `/api/files/${message.fileId}/download`
      );
      window.open(res.data.url, '_blank', 'noopener,noreferrer');
    } catch {
      setError('Failed to get download link');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={`flex flex-col mb-2 ${isOwn ? 'items-end' : 'items-start'}`}>
      <div
        className={`flex items-center gap-3 px-3 py-2 rounded-2xl max-w-[260px] ${
          isOwn
            ? 'bg-blue-600 text-white rounded-br-sm'
            : 'bg-gray-700 text-gray-100 rounded-bl-sm'
        }`}
      >
        <FileIcon />
        <div className="flex flex-col min-w-0">
          <span className="text-sm font-medium truncate" title={fileName}>
            {fileName}
          </span>
          {fileSize !== undefined && (
            <span className="text-xs opacity-75">{formatBytes(fileSize)}</span>
          )}
        </div>

        {/* Download button */}
        <button
          onClick={handleDownload}
          disabled={loading || !message.fileId}
          className={`shrink-0 p-1.5 rounded-full transition-colors ${
            isOwn
              ? 'hover:bg-blue-500 disabled:opacity-50'
              : 'hover:bg-gray-600 disabled:opacity-50'
          }`}
          title="Download file"
          aria-label={`Download ${fileName}`}
        >
          {loading ? (
            <svg
              className="w-4 h-4 animate-spin"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
            </svg>
          ) : (
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-4 h-4"
              aria-hidden="true"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
          )}
        </button>
      </div>

      {error && (
        <span className="text-xs text-red-400 mt-0.5 px-1">{error}</span>
      )}
    </div>
  );
}
