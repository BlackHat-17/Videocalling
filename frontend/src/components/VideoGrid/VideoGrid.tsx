import React from 'react';
import VideoTile from './VideoTile';
import { useMediaStore } from '../../stores/mediaStore';
import { useAuthStore } from '../../stores/authStore';

/**
 * Responsive CSS-grid video layout.
 *
 * Layout rules:
 *  1 participant  → single centered tile
 *  2 participants → 2-column grid
 *  3–4            → 2-column grid
 *  5+             → 3-column grid
 */
export default function VideoGrid() {
  const {
    localStream,
    remoteStreams,
    isAudioMuted,
    isVideoOff,
    qualityProfiles,
  } = useMediaStore();
  const { user } = useAuthStore();

  const remoteEntries = Object.values(remoteStreams);
  const totalCount = 1 + remoteEntries.length;

  const gridClass =
    totalCount === 1
      ? 'grid-cols-1 max-w-2xl mx-auto'
      : totalCount === 2
      ? 'grid-cols-2'
      : totalCount <= 4
      ? 'grid-cols-2'
      : 'grid-cols-3';

  return (
    <div className={`grid ${gridClass} gap-2 w-full h-full p-2`}>
      {/* Local tile */}
      <VideoTile
        stream={localStream}
        participantName={user?.full_name ?? user?.fullName ?? user?.email ?? 'You'}
        role={(user?.role as 'agent' | 'customer') ?? 'agent'}
        isLocal
        isMuted={isAudioMuted}
        videoDisabled={isVideoOff}
      />

      {/* Remote tiles */}
      {remoteEntries.map((remote) => (
        <VideoTile
          key={remote.participantId}
          stream={remote.stream}
          participantName={remote.displayName}
          role={remote.role}
          isMuted={remote.audioMuted}
          videoDisabled={remote.videoDisabled}
          qualityProfile={qualityProfiles[remote.participantId] ?? remote.qualityProfile}
        />
      ))}
    </div>
  );
}
