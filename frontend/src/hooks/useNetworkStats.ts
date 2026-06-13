import { useEffect, useRef } from 'react';
import { useSocket } from './useSocket';

const POLL_INTERVAL_MS = 5_000;

interface NetworkStatsPayload {
  packetLoss: number;
  rtt: number;
  jitter: number;
  bitrateKbps: number;
  frameDropRate: number;
}

/**
 * Polls RTCPeerConnection stats every 5 seconds and emits stats:report
 * via the signaling socket.
 *
 * @param sessionId   Current session ID
 * @param participantId  Local participant ID
 * @param peerConnection  The RTCPeerConnection to poll (may be null before setup)
 */
export function useNetworkStats(
  sessionId: string | null,
  participantId: string | null,
  peerConnection: RTCPeerConnection | null
): void {
  const socket = useSocket();
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Track previous bytes to compute bitrate delta
  const prevBytesRef = useRef<number>(0);

  useEffect(() => {
    if (!sessionId || !participantId || !peerConnection) return;

    const pollStats = async () => {
      try {
        const statsReport = await peerConnection.getStats();

        let packetLoss = 0;
        let rtt = 0;
        let jitter = 0;
        let totalBytesNow = 0;
        let frameDropRate = 0;
        let packetsLost = 0;
        let packetsReceived = 0;

        statsReport.forEach((report: RTCStats & Record<string, any>) => {
          if (report.type === 'inbound-rtp') {
            packetsLost += report.packetsLost ?? 0;
            packetsReceived += report.packetsReceived ?? 0;
            jitter = Math.max(jitter, (report.jitter ?? 0) * 1_000); // convert s → ms
            if (report.framesDropped && report.framesDecoded) {
              frameDropRate = Math.max(
                frameDropRate,
                report.framesDropped / (report.framesDecoded + report.framesDropped)
              );
            }
          }

          if (
            report.type === 'candidate-pair' &&
            (report as any).state === 'succeeded'
          ) {
            const candidate = report as any;
            rtt = (candidate.currentRoundTripTime ?? 0) * 1_000; // convert s → ms
            totalBytesNow += candidate.bytesReceived ?? 0;
          }

          if (report.type === 'outbound-rtp') {
            totalBytesNow += (report as any).bytesSent ?? 0;
          }
        });

        const total = packetsLost + packetsReceived;
        packetLoss = total > 0 ? (packetsLost / total) * 100 : 0;

        const bytesDelta = totalBytesNow - prevBytesRef.current;
        const bitrateKbps = (bytesDelta * 8) / (POLL_INTERVAL_MS / 1_000) / 1_000;
        prevBytesRef.current = totalBytesNow;

        const stats: NetworkStatsPayload = {
          packetLoss,
          rtt,
          jitter,
          bitrateKbps: Math.max(0, bitrateKbps),
          frameDropRate,
        };

        socket.emit('stats:report', {
          sessionId,
          participantId,
          stats,
          timestamp: Date.now(),
        });
      } catch {
        // Silently ignore transient getStats() errors
      }
    };

    intervalRef.current = setInterval(pollStats, POLL_INTERVAL_MS);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [sessionId, participantId, peerConnection, socket]);
}
