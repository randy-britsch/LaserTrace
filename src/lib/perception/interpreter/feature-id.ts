import type { Feature } from '../types/feature-record';
import type { FeatureId } from './types';

/**
 * Stable id per feature: `<kind>-<index-among-same-kind>`.
 * IDs are stable within a single FeatureRecord. They are NOT stable
 * across detector reruns — see spec's open follow-ups.
 */
export function deriveFeatureIds(features: readonly Feature[]): FeatureId[] {
  const counters = new Map<string, number>();
  return features.map((f) => {
    const n = counters.get(f.kind) ?? 0;
    counters.set(f.kind, n + 1);
    return `${f.kind}-${n}`;
  });
}
