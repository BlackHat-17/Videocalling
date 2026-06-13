/**
 * Quality Controller — maps quality profiles to mediasoup simulcast layers.
 * Implements GSO-Simulcast inspired adaptive quality management.
 *
 * Simulcast spatial layers:
 *   Layer 0 (rid: "r0"): 180p  @ ~150 kbps
 *   Layer 1 (rid: "r1"): 360p  @ ~400 kbps
 *   Layer 2 (rid: "r2"): 720p  @ ~2500 kbps
 */
import * as mediasoup from 'mediasoup';
import { logger } from '../shared/logger';

export type QualityProfile = '720p' | '480p' | '360p' | '180p';

interface SimulcastLayers {
  spatialLayer: number;
  temporalLayer: number;
}

const PROFILE_LAYERS: Record<QualityProfile, SimulcastLayers> = {
  '720p': { spatialLayer: 2, temporalLayer: 2 },
  '480p': { spatialLayer: 1, temporalLayer: 2 },
  '360p': { spatialLayer: 1, temporalLayer: 1 },
  '180p': { spatialLayer: 0, temporalLayer: 0 },
};

/**
 * Apply a named quality profile to a Consumer by setting preferred simulcast layers.
 */
export async function applyQualityProfile(
  consumer: mediasoup.types.Consumer,
  profile: QualityProfile
): Promise<void> {
  if (consumer.kind !== 'video') return;

  const layers = PROFILE_LAYERS[profile];
  await consumer.setPreferredLayers(layers);

  logger.info({
    service: 'sfu',
    message: 'Quality profile applied',
    consumerId: consumer.id,
    profile,
    spatialLayer: layers.spatialLayer,
    temporalLayer: layers.temporalLayer,
  });
}

/**
 * Return the simulcast layer config for a given profile (for inspection/testing).
 */
export function getLayersForProfile(profile: QualityProfile): SimulcastLayers {
  return PROFILE_LAYERS[profile];
}

/**
 * Return all supported profiles.
 */
export function getSupportedProfiles(): QualityProfile[] {
  return Object.keys(PROFILE_LAYERS) as QualityProfile[];
}

// Object-style export for backward compatibility
export const qualityController = {
  applyQualityProfile,
  getLayersForProfile,
  getSupportedProfiles,
};
