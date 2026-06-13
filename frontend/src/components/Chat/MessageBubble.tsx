import React from 'react';
import type { ChatMessage } from '../../stores/chatStore';

interface MessageBubbleProps {
  message: ChatMessage;
  isOwn: boolean;
}

/** Format ISO timestamp into a readable time string */
function formatTime(isoString: string): string {
  try {
    return new Date(isoString).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/** Role badge for the message sender */
function RoleBadge({ role }: { role: string }) {
  if (role === 'agent') {
    return (
      <span className="ml-1 text-xs font-semibold px-1.5 py-0.5 rounded bg-blue-600 text-white leading-none">
        Agent
      </span>
    );
  }
  if (role === 'customer') {
    return (
      <span className="ml-1 text-xs font-semibold px-1.5 py-0.5 rounded bg-gray-500 text-white leading-none">
        Customer
      </span>
    );
  }
  return null;
}

/**
 * MessageBubble renders a single chat message.
 *
 * - System messages (participant-joined, participant-left, recording-started,
 *   recording-stopped) appear centered in gray italics.
 * - Own messages appear right-aligned in blue.
 * - Others' messages appear left-aligned in gray.
 */
export default function MessageBubble({ message, isOwn }: MessageBubbleProps) {
  // ── System messages ───────────────────────────────────────────────────────
  if (message.messageType === 'system') {
    const systemText = getSystemText(message);
    return (
      <div className="flex justify-center my-1 px-4">
        <span className="text-xs text-gray-400 italic text-center max-w-xs">
          {systemText}
        </span>
      </div>
    );
  }

  // ── Regular messages ──────────────────────────────────────────────────────
  return (
    <div className={`flex flex-col mb-2 ${isOwn ? 'items-end' : 'items-start'}`}>
      {/* Sender meta */}
      <div className={`flex items-center gap-1 mb-0.5 ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}>
        <span className="text-xs text-gray-400 font-medium truncate max-w-[120px]">
          {message.senderName}
        </span>
        <RoleBadge role={message.senderRole} />
        <span className="text-xs text-gray-500">{formatTime(message.sentAt)}</span>
      </div>

      {/* Bubble */}
      <div
        className={`px-3 py-2 rounded-2xl max-w-[260px] break-words text-sm leading-relaxed ${
          isOwn
            ? 'bg-blue-600 text-white rounded-br-sm'
            : 'bg-gray-700 text-gray-100 rounded-bl-sm'
        }`}
      >
        {message.content}
      </div>
    </div>
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getSystemText(message: ChatMessage): string {
  const meta = message.metadata as Record<string, string> | undefined;
  const eventType = meta?.eventType ?? message.content ?? '';

  switch (eventType) {
    case 'participant-joined':
      return `${meta?.displayName ?? 'A participant'} joined the session`;
    case 'participant-left':
      return `${meta?.displayName ?? 'A participant'} left the session`;
    case 'recording-started':
      return 'Recording started';
    case 'recording-stopped':
      return 'Recording stopped';
    default:
      return message.content ?? eventType;
  }
}
