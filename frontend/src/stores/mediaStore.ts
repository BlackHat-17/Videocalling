import { create } from 'zustand';

export type QualityProfile = '720p' | '480p' | '360p' | '180p';

export interface RemoteStream {
  participantId: string;
  displayName: string;
  role: 'agent' | 'customer';
  stream: MediaStream;
  audioMuted: boolean;
  videoDisabled: boolean;
  qualityProfile: QualityProfile;
}

interface MediaState {
  localStream: MediaStream | null;
  /** Map stored as plain object for Zustand serialisation compat */
  remoteStreams: Record<string, RemoteStream>;
  qualityProfiles: Record<string, string>;
  isAudioMuted: boolean;
  isVideoOff: boolean;
  /** Backward-compat aliases */
  audioMuted: boolean;
  videoDisabled: boolean;

  setLocalStream: (stream: MediaStream | null) => void;
  addRemoteStream: (participantId: string, stream: RemoteStream) => void;
  removeRemoteStream: (participantId: string) => void;
  setQualityProfile: (participantId: string, profile: string) => void;
  toggleAudio: () => void;
  toggleVideo: () => void;
  /** Backward-compat setters */
  setAudioMuted: (muted: boolean) => void;
  setVideoDisabled: (disabled: boolean) => void;
  clearMedia: () => void;
}

export const useMediaStore = create<MediaState>((set) => ({
  localStream: null,
  remoteStreams: {},
  qualityProfiles: {},
  isAudioMuted: false,
  isVideoOff: false,
  audioMuted: false,
  videoDisabled: false,

  setLocalStream: (stream) => set({ localStream: stream }),

  addRemoteStream: (participantId, remoteStream) =>
    set((s) => ({
      remoteStreams: { ...s.remoteStreams, [participantId]: remoteStream },
    })),

  removeRemoteStream: (participantId) =>
    set((s) => {
      const updated = { ...s.remoteStreams };
      delete updated[participantId];
      return { remoteStreams: updated };
    }),

  setQualityProfile: (participantId, profile) =>
    set((s) => ({
      qualityProfiles: { ...s.qualityProfiles, [participantId]: profile },
    })),

  toggleAudio: () =>
    set((s) => ({
      isAudioMuted: !s.isAudioMuted,
      audioMuted: !s.isAudioMuted,
    })),

  toggleVideo: () =>
    set((s) => ({
      isVideoOff: !s.isVideoOff,
      videoDisabled: !s.isVideoOff,
    })),

  setAudioMuted: (muted) => set({ isAudioMuted: muted, audioMuted: muted }),
  setVideoDisabled: (disabled) => set({ isVideoOff: disabled, videoDisabled: disabled }),

  clearMedia: () =>
    set({
      localStream: null,
      remoteStreams: {},
      qualityProfiles: {},
      isAudioMuted: false,
      isVideoOff: false,
      audioMuted: false,
      videoDisabled: false,
    }),
}));
