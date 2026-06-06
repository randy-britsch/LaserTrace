/**
 * Detection thresholds — config-driven, not hard-coded.
 *
 * `ThresholdProfile` is intentionally a flat string-keyed bag rather than a
 * fixed schema, because each detector defines its own knobs (Canny low/high,
 * Hough min-votes, face-cascade scaleFactor, etc.). The pipeline merges
 * three sources in priority order:
 *
 *   1. Per-call `overrides` argument.
 *   2. Process env `PERCEPTION_THRESHOLDS` (JSON-encoded; deployment knob).
 *   3. The detector's own `defaultThresholds`.
 *
 * Adding a new threshold = setting a new key in a detector's defaults.
 * Nothing in this file needs to change for that.
 *
 * Status: M-perc-0 (no detectors register thresholds yet).
 */

/**
 * A flat key/value bag of detection knobs. Values are JSON-serializable
 * primitives or arrays so a profile round-trips cleanly through env vars,
 * URL params, and the FeatureRecord provenance snapshot.
 */
export type ThresholdValue =
  | number
  | string
  | boolean
  | readonly number[]
  | readonly string[];

export type ThresholdProfile = Readonly<Record<string, ThresholdValue>>;

/** Empty profile — a detector with no tunables can use this. */
export const EMPTY_PROFILE: ThresholdProfile = Object.freeze({});

/**
 * Merge profiles left-to-right. Later sources override earlier ones.
 * Returns a new frozen profile; inputs are not mutated.
 */
export function mergeProfiles(
  ...sources: ReadonlyArray<ThresholdProfile | undefined>
): ThresholdProfile {
  const out: Record<string, ThresholdValue> = {};
  for (const src of sources) {
    if (!src) continue;
    for (const key of Object.keys(src)) {
      out[key] = src[key];
    }
  }
  return Object.freeze(out);
}

/**
 * Read a process-level threshold override from `PERCEPTION_THRESHOLDS`
 * (a JSON object). Invalid JSON is silently ignored — the env var is a
 * convenience knob, not a contract.
 *
 * Accepts any string-keyed bag so tests can pass minimal env stubs
 * without satisfying `NodeJS.ProcessEnv`'s required keys.
 */
export function loadEnvProfile(
  env: Record<string, string | undefined> = typeof process !== 'undefined'
    ? (process.env as Record<string, string | undefined>)
    : {},
): ThresholdProfile {
  const raw = env.PERCEPTION_THRESHOLDS;
  if (!raw) return EMPTY_PROFILE;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return Object.freeze({ ...parsed }) as ThresholdProfile;
    }
  } catch {
    // Intentionally swallowed — env override is best-effort.
  }
  return EMPTY_PROFILE;
}
