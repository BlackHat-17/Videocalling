import React, { useEffect, useRef, useCallback, useState, useId } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import VideoGrid from '../components/VideoGrid/VideoGrid';
import MediaControls from '../components/Controls/MediaControls';
import RecordingControls from '../components/Controls/RecordingControls';
import ChatPanel from '../components/Chat/ChatPanel';
import CopilotSidebar from '../components/AICopilot/CopilotSidebar';
import { useSocket } from '../hooks/useSocket';
import { useMediasoup } from '../hooks/useMediasoup';
import { useAICopilot } from '../hooks/useAICopilot';
import { useSessionStore } from '../stores/sessionStore';
import { useMediaStore } from '../stores/mediaStore';
import { useAuthStore } from '../stores/authStore';
import { useChatStore } from '../stores/chatStore';
import type { ChatMessage } from '../stores/chatStore';
import { api } from '../services/api';
import type { Participant } from '../stores/sessionStore';
import type { RemoteStream } from '../stores/mediaStore';

interface NewProducerPayload {
  producerId: string;
  participantId: string;
  displayName: string;
  role: 'agent' | 'customer';
  kind: 'audio' | 'video';
}

interface ParticipantJoinedPayload {
  id: string;
  participantId?: string;
  displayName: string;
  role: 'agent' | 'customer';
  isActive: boolean;
}

interface QualityChangedPayload {
  participantId: string;
  profile: string;
}

/** Shape returned by GET /api/sessions/:id/chat */
interface ApiChatMessage {
  id: string;
  session_id: string;
  sender_id: string | null;
  sender_guest_id: string | null;
  sender_name: string | null;
  sender_role: string;
  message_type: string;
  content: string | null;
  file_id: string | null;
  metadata: Record<string, unknown> | null;
  sent_at: string;
}

function apiMessageToChatMessage(msg: ApiChatMessage): ChatMessage {
  return {
    id: msg.id,
    sessionId: msg.session_id,
    senderId: msg.sender_id ?? undefined,
    senderGuestId: msg.sender_guest_id ?? undefined,
    senderName: msg.sender_name ?? 'Unknown',
    senderRole: msg.sender_role,
    messageType: msg.message_type,
    content: msg.content ?? undefined,
    sentAt: msg.sent_at,
    fileId: msg.file_id ?? undefined,
    metadata: msg.metadata ?? undefined,
  };
}

/**
 * SessionRoom — the main video call page.
 *
 * Responsibilities:
 * 1. Acquire local media on mount
 * 2. Publish local media via mediasoup
 * 3. Subscribe to remote producers as they arrive
 * 4. Handle signaling events: participant joined/left, session ended, quality changed
 * 5. Listen to chat:message socket events and populate chatStore
 * 6. Fetch chat history on mount and seed chatStore
 * 7. Show/hide ChatPanel via a toggle button in the header
 */
export default function SessionRoom() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();

  const socket = useSocket();
  const mediasoup = useMediasoup(sessionId ?? '');
  const { user } = useAuthStore();
  const { setSession, addParticipant, removeParticipant } = useSessionStore();

  // Connect AI Copilot WebSocket for agent-role users (Req 9, Req 10)
  useAICopilot(sessionId ?? null);
  const { setLocalStream, addRemoteStream, removeRemoteStream, setQualityProfile, clearMedia } =
    useMediaStore();
  const { addMessage, setMessages, clearMessages } = useChatStore();

  const [chatOpen, setChatOpen] = useState(false);
  const [poorNetworkToast, setPoorNetworkToast] = useState(false);
  const poorNetworkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const publishedRef = useRef(false);

  // Map producerId → participantId for deduplication
  const producerToParticipantRef = useRef<Map<string, string>>(new Map());

  /** Get user media and publish to the SFU */
  const startMedia = useCallback(async () => {
    if (publishedRef.current || !sessionId) return;
    publishedRef.current = true;

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    } catch (err) {
      console.warn('Camera/mic unavailable, falling back to audio-only', err);
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
      } catch {
        console.error('No media devices accessible');
        return;
      }
    }

    setLocalStream(stream);

    try {
      await mediasoup.publishMedia(stream);
    } catch (err) {
      console.error('Failed to publish media', err);
    }
  }, [sessionId, mediasoup, setLocalStream]);

  /** Subscribe to a remote producer and store the resulting stream */
  const handleNewProducer = useCallback(
    async (payload: NewProducerPayload) => {
      const { producerId, participantId, displayName, role } = payload;

      // Avoid double-subscribing
      if (producerToParticipantRef.current.has(producerId)) return;
      producerToParticipantRef.current.set(producerId, participantId);

      try {
        const mediaStream = await mediasoup.subscribe(producerId, {
          participantId,
          displayName,
          role,
        });

        const remoteStream: RemoteStream = {
          participantId,
          displayName,
          role,
          stream: mediaStream,
          audioMuted: false,
          videoDisabled: false,
          qualityProfile: '720p',
        };
        addRemoteStream(participantId, remoteStream);
      } catch (err) {
        console.error(`Failed to subscribe to producer ${producerId}`, err);
      }
    },
    [mediasoup, addRemoteStream]
  );

  /** Fetch chat history and populate store */
  const loadChatHistory = useCallback(async (sid: string) => {
    try {
      const res = await api.get<ApiChatMessage[]>(`/api/sessions/${sid}/chat`);
      const mapped = res.data.map(apiMessageToChatMessage);
      setMessages(mapped);
    } catch (err) {
      console.warn('Could not load chat history', err);
    }
  }, [setMessages]);

  useEffect(() => {
    if (!sessionId) {
      navigate('/dashboard');
      return;
    }

    // Join the socket room
    socket.emit('session:join', { sessionId });

    // Load session metadata
    setSession({
      id: sessionId,
      agentId: '',
      title: 'Support Session',
      status: 'active',
    });

    // Fetch persisted chat history
    loadChatHistory(sessionId);

    // Start media after socket is confirmed joined
    startMedia();

    // --- Signaling event handlers ---

    const onNewProducer = (payload: NewProducerPayload) => {
      handleNewProducer(payload);
    };

    const onParticipantJoined = (payload: ParticipantJoinedPayload) => {
      const participant: Participant = {
        id: payload.id ?? payload.participantId ?? '',
        displayName: payload.displayName,
        role: payload.role,
        isActive: payload.isActive ?? true,
      };
      addParticipant(participant);
    };

    const onParticipantLeft = (payload: { participantId: string }) => {
      removeParticipant(payload.participantId);
      removeRemoteStream(payload.participantId);
    };

    const onSessionEnded = () => {
      navigate('/dashboard');
    };

    const onQualityChanged = (payload: QualityChangedPayload) => {
      setQualityProfile(payload.participantId, payload.profile);
      // Show a toast notification to the local user when quality drops to 180p
      if (payload.profile === '180p') {
        setPoorNetworkToast(true);
        if (poorNetworkTimerRef.current) clearTimeout(poorNetworkTimerRef.current);
        poorNetworkTimerRef.current = setTimeout(() => setPoorNetworkToast(false), 5000);
      }
    };

    const onProducerPaused = (payload: { participantId: string; kind: string }) => {
      const { remoteStreams } = useMediaStore.getState();
      const existing = remoteStreams[payload.participantId];
      if (existing) {
        addRemoteStream(payload.participantId, {
          ...existing,
          audioMuted: payload.kind === 'audio' ? true : existing.audioMuted,
          videoDisabled: payload.kind === 'video' ? true : existing.videoDisabled,
        });
      }
    };

    const onProducerResumed = (payload: { participantId: string; kind: string }) => {
      const { remoteStreams } = useMediaStore.getState();
      const existing = remoteStreams[payload.participantId];
      if (existing) {
        addRemoteStream(payload.participantId, {
          ...existing,
          audioMuted: payload.kind === 'audio' ? false : existing.audioMuted,
          videoDisabled: payload.kind === 'video' ? false : existing.videoDisabled,
        });
      }
    };

    // Wire chat:message to chatStore
    const onChatMessage = (payload: ChatMessage) => {
      addMessage(payload);
    };

    socket.on('sfu:new-producer', onNewProducer);
    socket.on('session:participant-joined', onParticipantJoined);
    socket.on('participant:left', onParticipantLeft);
    socket.on('session:ended', onSessionEnded);
    socket.on('quality:changed', onQualityChanged);
    socket.on('producer:paused', onProducerPaused);
    socket.on('producer:resumed', onProducerResumed);
    socket.on('chat:message', onChatMessage);

    return () => {
      socket.off('sfu:new-producer', onNewProducer);
      socket.off('session:participant-joined', onParticipantJoined);
      socket.off('participant:left', onParticipantLeft);
      socket.off('session:ended', onSessionEnded);
      socket.off('quality:changed', onQualityChanged);
      socket.off('producer:paused', onProducerPaused);
      socket.off('producer:resumed', onProducerResumed);
      socket.off('chat:message', onChatMessage);

      // Clean up local media tracks
      clearMedia();
      clearMessages();
      mediasoup.close();
      publishedRef.current = false;
      if (poorNetworkTimerRef.current) clearTimeout(poorNetworkTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  const { session } = useSessionStore();

  return (
    <div className="min-h-screen bg-gray-900 text-white flex flex-col">
      {/* Poor-network toast notification */}
      {poorNetworkToast && (
        <div
          role="alert"
          aria-live="assertive"
          className="fixed top-4 right-4 z-50 flex items-center gap-2 bg-yellow-500 text-black text-sm font-medium px-4 py-2.5 rounded-lg shadow-lg"
        >
          <span aria-hidden="true">⚠</span>
          Your network quality is very poor — video reduced to lowest quality
          <button
            type="button"
            onClick={() => setPoorNetworkToast(false)}
            className="ml-2 text-black/60 hover:text-black text-lg leading-none"
            aria-label="Dismiss notification"
          >
            ×
          </button>
        </div>
      )}
      {/* Header */}
      <header className="bg-gray-800 px-6 py-3 flex items-center justify-between shrink-0 border-b border-gray-700">
        <div className="flex items-center gap-3">
          <span className="w-2.5 h-2.5 bg-green-400 rounded-full animate-pulse" aria-hidden="true" />
          <span className="text-sm font-semibold">
            {session?.title ?? 'Support Session'}
          </span>
          <span className="text-xs text-gray-400 font-mono hidden sm:inline">
            #{sessionId?.slice(0, 8)}
          </span>
        </div>
        <div className="flex items-center gap-3">
          {/* Recording controls — visible to agents only (component handles role check) */}
          <RecordingControls sessionId={sessionId ?? ''} />

          {/* Chat toggle button */}
          <button
            type="button"
            onClick={() => setChatOpen((o) => !o)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              chatOpen
                ? 'bg-blue-600 hover:bg-blue-500 text-white'
                : 'bg-gray-700 hover:bg-gray-600 text-gray-300'
            }`}
            aria-label={chatOpen ? 'Close chat' : 'Open chat'}
            aria-pressed={chatOpen}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-3.5 h-3.5"
              aria-hidden="true"
            >
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            Chat
          </button>

          <div className="text-xs text-gray-400">
            {user?.full_name ?? user?.email ?? 'You'}
          </div>
        </div>
      </header>

      {/* Main area */}
      <div className="flex flex-1 overflow-hidden">
        {/* Video grid — flex-1 */}
        <main className="flex-1 flex flex-col overflow-hidden min-w-0">
          <div className="flex-1 overflow-hidden">
            <VideoGrid />
          </div>
          {/* Controls */}
          <div className="shrink-0">
            <MediaControls />
          </div>
        </main>

        {/* Chat panel — w-80 fixed, only when chatOpen */}
        {chatOpen && (
          <aside className="w-80 shrink-0 flex flex-col overflow-hidden">
            <ChatPanel sessionId={sessionId ?? ''} />
          </aside>
        )}

        {/* AI Copilot sidebar — agent-only, always visible to agents (Req 10.7) */}
        <CopilotSidebar />
      </div>
    </div>
  );
}
