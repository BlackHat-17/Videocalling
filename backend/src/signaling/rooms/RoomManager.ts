/**
 * RoomManager — tracks session room membership and per-session mediasoup resources.
 */

export interface SessionResources {
  routerId?: string;
  producerIds: string[];
  consumerIds: string[];
  transportIds: string[];
}

class RoomManager {
  /** sessionId → Set<socketId> */
  rooms = new Map<string, Set<string>>();

  /** socketId → participantId */
  socketToParticipant = new Map<string, string>();

  /** participantId → socketId */
  participantToSocket = new Map<string, string>();

  /** sessionId → mediasoup resource tracking */
  sessionResources = new Map<string, SessionResources>();

  // ── Room membership ────────────────────────────────────────────────────────

  joinRoom(sessionId: string, socketId: string, participantId: string): void {
    if (!this.rooms.has(sessionId)) {
      this.rooms.set(sessionId, new Set());
    }
    this.rooms.get(sessionId)!.add(socketId);
    this.socketToParticipant.set(socketId, participantId);
    this.participantToSocket.set(participantId, socketId);
  }

  leaveRoom(sessionId: string, socketId: string): void {
    this.rooms.get(sessionId)?.delete(socketId);
    const participantId = this.socketToParticipant.get(socketId);
    if (participantId) {
      this.participantToSocket.delete(participantId);
    }
    this.socketToParticipant.delete(socketId);
  }

  getRoomSockets(sessionId: string): Set<string> {
    return this.rooms.get(sessionId) ?? new Set();
  }

  getParticipantId(socketId: string): string | undefined {
    return this.socketToParticipant.get(socketId);
  }

  getSocketId(participantId: string): string | undefined {
    return this.participantToSocket.get(participantId);
  }

  // ── Per-session resource tracking ──────────────────────────────────────────

  addSessionResource(
    sessionId: string,
    type: 'producerIds' | 'consumerIds' | 'transportIds',
    id: string
  ): void {
    if (!this.sessionResources.has(sessionId)) {
      this.sessionResources.set(sessionId, {
        producerIds: [],
        consumerIds: [],
        transportIds: [],
      });
    }
    this.sessionResources.get(sessionId)![type].push(id);
  }

  getSessionResources(sessionId: string): SessionResources {
    return (
      this.sessionResources.get(sessionId) ?? {
        producerIds: [],
        consumerIds: [],
        transportIds: [],
      }
    );
  }

  clearSessionResources(sessionId: string): void {
    this.sessionResources.delete(sessionId);
    this.rooms.delete(sessionId);
  }
}

export const roomManager = new RoomManager();
