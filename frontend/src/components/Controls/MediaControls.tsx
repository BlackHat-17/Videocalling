import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useMediaStore } from '../../stores/mediaStore';
import { useSocket } from '../../hooks/useSocket';
import { useSessionStore } from '../../stores/sessionStore';

/**
 * Media control bar providing:
 * - Mute / unmute audio
 * - Enable / disable video
 * - End call (leave session)
 *
 * Audio toggle also pauses/resumes the audio producer on the server via
 * the `sfu:pause-producer` / `sfu:resume-producer` signaling events.
 */
export default function MediaControls() {
  const navigate = useNavigate();
  const {
    isAudioMuted,
    isVideoOff,
    toggleAudio,
    toggleVideo,
  } = useMediaStore();
  const socket = useSocket();
  const { session, currentSession } = useSessionStore();
  const activeSession = session ?? currentSession;

  const handleToggleAudio = () => {
    toggleAudio();
    const event = isAudioMuted ? 'sfu:resume-audio' : 'sfu:pause-audio';
    socket.emit(event, { sessionId: activeSession?.id });
  };

  const handleToggleVideo = () => {
    toggleVideo();
    const event = isVideoOff ? 'sfu:resume-video' : 'sfu:pause-video';
    socket.emit(event, { sessionId: activeSession?.id });
  };

  const handleEndCall = () => {
    if (activeSession?.id) {
      socket.emit('session:leave', { sessionId: activeSession.id });
    }
    navigate('/dashboard');
  };

  return (
    <div className="flex items-center justify-center gap-4 px-6 py-3 bg-gray-900">
      {/* Microphone toggle */}
      <button
        onClick={handleToggleAudio}
        className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
          isAudioMuted
            ? 'bg-red-600 hover:bg-red-700'
            : 'bg-gray-700 hover:bg-gray-600'
        }`}
        title={isAudioMuted ? 'Unmute microphone' : 'Mute microphone'}
        aria-label={isAudioMuted ? 'Unmute microphone' : 'Mute microphone'}
        aria-pressed={isAudioMuted}
      >
        {isAudioMuted ? (
          /* Muted mic SVG */
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="white"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-5 h-5"
          >
            <line x1="1" y1="1" x2="23" y2="23" />
            <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
            <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23" />
            <line x1="12" y1="19" x2="12" y2="23" />
            <line x1="8" y1="23" x2="16" y2="23" />
          </svg>
        ) : (
          /* Active mic SVG */
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="white"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-5 h-5"
          >
            <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" y1="19" x2="12" y2="23" />
            <line x1="8" y1="23" x2="16" y2="23" />
          </svg>
        )}
      </button>

      {/* Camera toggle */}
      <button
        onClick={handleToggleVideo}
        className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
          isVideoOff
            ? 'bg-red-600 hover:bg-red-700'
            : 'bg-gray-700 hover:bg-gray-600'
        }`}
        title={isVideoOff ? 'Enable camera' : 'Disable camera'}
        aria-label={isVideoOff ? 'Enable camera' : 'Disable camera'}
        aria-pressed={isVideoOff}
      >
        {isVideoOff ? (
          /* Camera-off SVG */
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="white"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-5 h-5"
          >
            <path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2m5.66 0H14a2 2 0 0 1 2 2v3.34l1 1L23 7v10" />
            <line x1="1" y1="1" x2="23" y2="23" />
          </svg>
        ) : (
          /* Camera SVG */
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="white"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-5 h-5"
          >
            <polygon points="23 7 16 12 23 17 23 7" />
            <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
          </svg>
        )}
      </button>

      {/* End call */}
      <button
        onClick={handleEndCall}
        className="w-12 h-12 rounded-full bg-red-600 hover:bg-red-700 flex items-center justify-center transition-colors"
        title="End call"
        aria-label="End call"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="white"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-5 h-5 rotate-[135deg]"
        >
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.6 1.27h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L7.91 9a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.361 1.86.57 2.82.63A2 2 0 0 1 22 16.92z" />
        </svg>
      </button>
    </div>
  );
}
