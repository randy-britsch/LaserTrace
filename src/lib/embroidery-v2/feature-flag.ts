/**
 * Embroidery engine selection.
 *
 * Until the v2 pipeline reaches parity with v1 on the existing fixture set
 * AND demonstrates improvement on cartoon inputs, v1 remains the default.
 * The flag is honoured in three places (in priority order):
 *
 *   1. The `engine` field on EmbroiderySettings (per-request override).
 *   2. Server env var EMBROIDERY_ENGINE (deployment override).
 *   3. The DEFAULT_ENGINE constant below (build-time default).
 *
 * The laser pipeline does NOT consult this flag — it has its own SVG path
 * which v2 does not touch.
 *
 * Engines:
 *   - `v1`         : the legacy `digitize()` pipeline (default).
 *   - `v2`         : the IR-based `svgToStitchPlanV2` pipeline.
 *   - `perception` : opt-in CV detection layer (M-perc-0 scaffold;
 *                    selecting it currently throws — see embroidery-engine.ts).
 */

export type EmbroideryEngine = 'v1' | 'v2' | 'perception';

export const DEFAULT_ENGINE: EmbroideryEngine = 'v1';

export function resolveEngine(
  override?: EmbroideryEngine | string | null,
): EmbroideryEngine {
  const fromOverride = normalize(override);
  if (fromOverride) return fromOverride;

  const fromEnv = normalize(
    typeof process !== 'undefined' ? process.env?.EMBROIDERY_ENGINE : undefined,
  );
  if (fromEnv) return fromEnv;

  return DEFAULT_ENGINE;
}

function normalize(value: unknown): EmbroideryEngine | null {
  if (value === 'v1' || value === 'v2' || value === 'perception') return value;
  return null;
}
