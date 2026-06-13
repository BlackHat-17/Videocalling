import React, { useRef, useEffect } from 'react';
import QualityBadge from './QualityBadge';
import NetworkWarning from './NetworkWarning';

interface VideoTileProps {
  stream: MediaStream | null;
  participantName: string;
  role: 'agent' | 'customer' | string;
  isMuted?: boolean;
  qualityProfile?: string;
  isLocal?: boolean;
  videoDisabled?: boolean;
  /** Backward-compat alias for participantName */
  displayName?: string;
  /** Backward-compat alias for isMuted */
  audioMuted?: boolean;
  /** Participant identifier used by NetworkWarning overlay */
  participantId?: string;
}

/**
 * Renders a single participant's video tile with:
 * - <video> element bound to the provided MediaStream
 * - Name overlay at the bottom-left
 * - Role badge (agent shown as blue pill)
 * - Quality badge (top-right) when qualityProfile is provided
 * - Mute icon (top-right, after quality badge) when audio is muted
 * - NetworkWarning banner at bottom when quality is poor
 * - Avatar placeholder when video is off or stream is null
 */
export default function VideoTile({
  stream,
  participantName,
  displayName,
  role,
  isMuted = false,
  audioMuted = false,
  qualityProfile,
  isLocal = false,
  videoDisabled = false,
  participantId,
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const name = participantName || displayName || 'Unknown';
  const muted = isMuted || audioMuted;
  const showVideo = !!stream && !videoDisabled;

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);

  return (
    <div className="relative bg-gray-800 rounded-xl overflow-hidden aspect-video w-full">
      {showVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={isLocal}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gray-700">
          <div className="w-16 h-16 rounded-full bg-gray-500 flex items-center justify-center text-2xl font-bold text-white select-none">
            {name.charAt(0).toUpperCase()}
          </div>
        </div>
      )}

      {/* Quality badge — top right */}
      <div className="absolute top-2 right-2 flex items-center gap-1.5">
        <QualityBadge profile={qualityProfile} />
        {/* Mute indicator */}
        {muted && (
          <div
            className="bg-red-600 rounded-full w-6 h-6 flex items-center justify-center"
            title="Microphone muted"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="white"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-3.5 h-3.5"
            >
              <line x1="1" y1="1" x2="23" y2="23" />
              <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
              <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23" />
              <line x1="12" y1="19" x2="12" y2="23" />
              <line x1="8" y1="23" x2="16" y2="23" />
            </svg>
          </div>
        )}
      </div>

      {/* Name + role overlay — bottom left */}
      <div className="absolute bottom-0 left-0 right-0 px-2 pb-2 flex items-end justify-between bg-gradient-to-t from-black/60 to-transparent pt-6">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-white text-xs font-medium truncate">
            {name}
            {isLocal && ' (You)'}
          </span>
          {role === 'agent' && (
            <span className="bg-blue-500/90 text-white text-xs px-1.5 py-0.5 rounded shrink-0">
              Agent
            </span>
          )}
        </div>
        {videoDisabled && (
          <span className="text-xs text-gray-300 shrink-0 ml-1">Camera off</span>
        )}
      </div>

      {/* Network warning banner — bottom overlay above name bar */}
      <NetworkWarning profile={qualityProfile} />
    </div>
  );
}
