/**
 * Cartoon-style detector + density override (M6).
 *
 * "Cartoon" here means a vector-style design with a small fixed palette
 * and lots of distinct flat-color regions — Disney/Pixar logos, sticker
 * art, comic panels. The visual hallmark is solid coverage with crisp
 * boundaries; the failure mode of a single-pass tatami fill on this kind
 * of art is "fabric show-through" because adjacent rows are too far apart
 * for the eye to read as solid color when the design is small.
 *
 * Detection signals (any one of which alone is weak; combined they
 * are robust):
 *
 *   1. **Color-count cap**: ≤ `maxColors` distinct threads (default 8).
 *      Photoreal artwork typically has 30+ unique colors after tracing.
 *
 *   2. **Edge density**: average region perimeter² / area across all fill
 *      regions. High values (lots of small detail regions) indicate
 *      cartoon-style detail. Pure-rectangle backgrounds score ~16; a
 *      typical cartoon character region scores 30–80; photo regions
 *      after tracing tend to score 100+ but with very many regions.
 *
 *   3. **Region density**: total fill regions per unit hoop area. Very
 *      high counts (>0.5 regions/cm²) suggest over-traced photo art —
 *      we explicitly DON'T classify those as cartoon.
 *
 * The density override (when applied) does:
 *   - `passes = 2` (orthogonal cross-hatch — already supported by M3
 *     `generateTatamiFill` which recurses with angle+π/2).
 *   - `rowSpacing` tightened by `densityFactor` (default 0.75 →
 *     0.7 mm becomes 0.525 mm, increasing thread coverage by ~33 %).
 *   - `staggers = 4` (most coverage-uniform stagger sequence).
 *
 * The function is non-destructive when no cartoon is detected — it just
 * returns the original IR.
 */

import type { DesignIR, Region } from './ir';

export interface CartoonDetectorOptions {
  /** Max distinct threads for cartoon classification. Default 8. */
  maxColors?: number;
  /** Min average edge-density score across fill regions. Default 25. */
  minEdgeDensity?: number;
  /** Max region count per cm² of hoop area; above this we abort cartoon classification. Default 0.5. */
  maxRegionDensityPerCm2?: number;
  /** rowSpacing multiplier when override applies. Default 0.75 (tighter rows). */
  densityFactor?: number;
  /** If false, only detect — do not modify the IR. Default true. */
  applyOverride?: boolean;
}

export interface CartoonDetectionResult {
  isCartoon: boolean;
  signals: {
    threadCount: number;
    avgEdgeDensity: number;
    regionDensityPerCm2: number;
  };
  /** True when at least one fill region was modified. */
  overrideApplied: boolean;
}

export function detectAndApplyCartoonStyle(
  ir: DesignIR,
  opts: CartoonDetectorOptions = {},
): CartoonDetectionResult {
  const maxColors = opts.maxColors ?? 8;
  const minEdgeDensity = opts.minEdgeDensity ?? 25;
  const maxRegionDensity = opts.maxRegionDensityPerCm2 ?? 0.5;
  const densityFactor = opts.densityFactor ?? 0.75;
  const applyOverride = opts.applyOverride ?? true;

  const fillRegions = ir.regions.filter(
    (r) => r.role === 'fill' && r.geometry.kind === 'polygon',
  );

  // ─── Signals ──────────────────────────────────────────────────────
  const threadCount = ir.threads.length;
  const avgEdgeDensity =
    fillRegions.length === 0
      ? 0
      : fillRegions.reduce((acc, r) => acc + edgeDensityScore(r), 0) / fillRegions.length;

  const hoopAreaCm2 = (ir.hoop.widthMm * ir.hoop.heightMm) / 100;
  const regionDensityPerCm2 = hoopAreaCm2 > 0 ? fillRegions.length / hoopAreaCm2 : 0;

  // ─── Decision ─────────────────────────────────────────────────────
  const isCartoon =
    threadCount > 0 &&
    threadCount <= maxColors &&
    avgEdgeDensity >= minEdgeDensity &&
    regionDensityPerCm2 <= maxRegionDensity;

  let overrideApplied = false;
  if (isCartoon && applyOverride) {
    for (const region of fillRegions) {
      if (region.params.kind !== 'fill') continue;
      const fp = region.params.fill;
      // Only modify regions still using single-pass defaults; respect any
      // explicit higher-pass overrides the caller already set.
      if (fp.passes < 2) {
        fp.passes = 2;
        fp.rowSpacing = fp.rowSpacing * densityFactor;
        fp.staggers = Math.max(fp.staggers, 4);
        overrideApplied = true;
      }
    }
  }

  return {
    isCartoon,
    signals: { threadCount, avgEdgeDensity, regionDensityPerCm2 },
    overrideApplied,
  };
}

/**
 * Perimeter² / area on the outer ring. Scale-invariant: a scaled-up
 * version of the same shape produces the same score. A circle scores
 * 4π ≈ 12.57; a square scores 16; thin/detailed shapes score much higher.
 */
function edgeDensityScore(region: Region): number {
  if (region.geometry.kind !== 'polygon') return 0;
  const ring = region.geometry.polygon.outer;
  if (ring.length < 3) return 0;
  let perimeter = 0;
  let area2 = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    perimeter += Math.hypot(b.x - a.x, b.y - a.y);
    area2 += a.x * b.y - b.x * a.y;
  }
  const area = Math.abs(area2) / 2;
  if (area < 1e-9) return 0;
  return (perimeter * perimeter) / area;
}
