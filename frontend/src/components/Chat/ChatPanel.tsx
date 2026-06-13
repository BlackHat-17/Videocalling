import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useChatStore } from '../../stores/chatStore';
import { useAuthStore } from '../../stores/authStore';
import { useSocket } from '../../hooks/useSocket';
import MessageBubble from './MessageBubble';
import FileMessage from './FileMessage';
import type { ChatMessage } from '../../stores/chatStore';

interface ChatPanelProps {
  sessionId: string;
  /** Called when the user clicks the file-attach button */
  onAttachFile?: () => void;
}

/**
 * ChatPanel — the in-call chat sidebar.
 *
 * - Shows a scrollable list of messages
 * - Auto-scrolls to the bottom when a new message arrives
 * - Text input with send button
 * - File attach button (delegates to `onAttachFile` prop)
 * - Emits `chat:message` via Socket.IO on send
 */
export default function ChatPanel({ sessionId, onAttachFile }: ChatPanelProps) {
  const messages = useChatStore((s) => s.messages);
  const { user } = useAuthStore();
  const socket = useSocket();

  const [inputValue, setInputValue] = useState('');
  const [sending, setSending] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom whenever messages change
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = useCallback(async () => {
    const trimmed = inputValue.trim();
    if (!trimmed || !sessionId) return;

    setSending(true);
    try {
      socket.emit('chat:message', {
        sessionId,
        content: trimmed,
        messageType: 'text',
      });
      setInputValue('');
    } finally {
      setSending(false);
    }
  }, [inputValue, sessionId, socket]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const currentUserId = user?.id;

  const isOwn = (msg: ChatMessage): boolean => {
    if (!currentUserId) return false;
    return msg.senderId === currentUserId;
  };

  return (
    <div className="flex flex-col h-full bg-gray-800 border-l border-gray-700">
      {/* Header */}
      <div className="shrink-0 px-4 py-3 border-b border-gray-700 flex items-center gap-2">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-4 h-4 text-gray-400"
          aria-hidden="true"
        >
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
        <span className="text-sm font-semibold text-gray-200">Chat</span>
      </div>

      {/* Message list */}
      <div
        className="flex-1 overflow-y-auto px-3 py-3 space-y-1 scroll-smooth"
        aria-live="polite"
        aria-label="Chat messages"
      >
        {messages.length === 0 && (
          <p className="text-center text-xs text-gray-500 mt-8 italic">
            No messages yet. Say hello!
          </p>
        )}

        {messages.map((msg) => {
          if (msg.messageType === 'file') {
            return (
              <FileMessage key={msg.id} message={msg} isOwn={isOwn(msg)} />
            );
          }
          return (
            <MessageBubble key={msg.id} message={msg} isOwn={isOwn(msg)} />
          );
        })}

        {/* Scroll anchor */}
        <div ref={bottomRef} />
      </div>

      {/* Input area */}
      <div className="shrink-0 p-3 border-t border-gray-700 flex items-end gap-2">
        {/* File attach button */}
        <button
          type="button"
          onClick={onAttachFile}
          className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full bg-gray-700 hover:bg-gray-600 text-gray-300 hover:text-white transition-colors"
          title="Attach file"
          aria-label="Attach file"
        >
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
            <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
          </svg>
        </button>

        {/* Text input */}
        <textarea
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type a message… (Enter to send)"
          rows={1}
          className="flex-1 resize-none rounded-xl bg-gray-700 text-gray-100 placeholder-gray-500 text-sm px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 max-h-24 overflow-y-auto"
          aria-label="Chat message input"
          style={{ lineHeight: '1.4' }}
        />

        {/* Send button */}
        <button
          type="button"
          onClick={handleSend}
          disabled={sending || !inputValue.trim()}
          className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-white transition-colors"
          title="Send message"
          aria-label="Send message"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-4 h-4 translate-x-[1px]"
            aria-hidden="true"
          >
            <line x1="22" y1="2" x2="11" y2="13" />
            <polygon points="22 2 15 22 11 13 2 9 22 2" />
          </svg>
        </button>
      </div>
    </div>
  );
}
