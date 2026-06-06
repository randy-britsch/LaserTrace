/**
 * Perceptual thread matching with No-Match preservation (M5).
 *
 * Walks the IR's `threads` array and, for each design color, picks the
 * catalog thread with the smallest CIEDE2000 ΔE. If the best match is
 * still further away than `noMatchDeltaE` (default 5.0 — roughly the
 * threshold at which a casual viewer notices the substitution), we
 * leave `matchedThread` undefined. Downstream writers preserve the
 * digitizer's `designColorName` in that slot so PES files keep the
 * intended color name (matching the behaviour of the TULIPS sample
 * which explicitly carries unmatched names).
 *
 * Performance: each palette is pre-converted to Lab on first call and
 * cached on the palette object via a WeakMap, so repeat matches across
 * many designs are O(threads × palette_size).
 */

import type { ThreadColor, ThreadPalette } from '../processing/thread-palettes';
import { ALL_PALETTES } from '../processing/thread-palettes';
import type { DesignIR, ThreadAssignment } from './ir';
import { ciede2000, rgbToLab, type Lab, type Rgb } from './color';

export interface ThreadMatchOptions {
  /**
   * Restrict matching to a single palette by id, or to a list of
   * palette ids. If omitted, the global pool of all palettes is used.
   */
  paletteIds?: string[];
  /**
   * ΔE threshold above which the design color is considered "No Match"
   * and `matchedThread` is left undefined. Default 5.0.
   */
  noMatchDeltaE?: number;
}

export interface ThreadMatchStats {
  matched: number;
  noMatch: number;
  /** Map from thread.id → ΔE for the chosen match (or null when no-match). */
  perThread: Record<string, { deltaE: number | null; catalog: string | null; code: string | null }>;
}

/** Cache of palette → pre-computed Lab values, keyed by palette object identity. */
const labCache = new WeakMap<ThreadPalette, Lab[]>();

function getLabs(palette: ThreadPalette): Lab[] {
  let cached = labCache.get(palette);
  if (!cached) {
    cached = palette.colors.map((c) => rgbToLab([c.r, c.g, c.b]));
    labCache.set(palette, cached);
  }
  return cached;
}

function pickPalettes(ids?: string[]): ThreadPalette[] {
  if (!ids || ids.length === 0) return ALL_PALETTES;
  return ALL_PALETTES.filter((p) => ids.includes(p.id));
}

/**
 * Search a target Lab against a set of palettes; return the best
 * thread + ΔE seen anywhere across all of them.
 */
function bestMatchAcross(
  targetLab: Lab,
  palettes: ThreadPalette[],
): { thread: ThreadColor; palette: ThreadPalette; deltaE: number } | null {
  let bestThread: ThreadColor | null = null;
  let bestPalette: ThreadPalette | null = null;
  let bestDeltaE = Infinity;
  for (const palette of palettes) {
    const labs = getLabs(palette);
    for (let i = 0; i < palette.colors.length; i++) {
      const dE = ciede2000(targetLab, labs[i]);
      if (dE < bestDeltaE) {
        bestDeltaE = dE;
        bestThread = palette.colors[i];
        bestPalette = palette;
      }
    }
  }
  if (!bestThread || !bestPalette) return null;
  return { thread: bestThread, palette: bestPalette, deltaE: bestDeltaE };
}

/**
 * Mutates `ir.threads` in place: every thread gets a `matchedThread`
 * (catalog/code/name/rgb) and `matchConfidenceDeltaE` populated, except
 * those whose ΔE exceeds `noMatchDeltaE`. Returns stats for diagnostics.
 *
 * Safe to call multiple times — it always overwrites existing match
 * data so re-running with a different palette restriction works.
 */
export function matchThreads(ir: DesignIR, opts: ThreadMatchOptions = {}): ThreadMatchStats {
  const noMatchDeltaE = opts.noMatchDeltaE ?? 5.0;
  const palettes = pickPalettes(opts.paletteIds);

  const stats: ThreadMatchStats = {
    matched: 0,
    noMatch: 0,
    perThread: {},
  };

  for (const t of ir.threads) {
    applyMatch(t, palettes, noMatchDeltaE, stats);
  }
  return stats;
}

function applyMatch(
  t: ThreadAssignment,
  palettes: ThreadPalette[],
  noMatchDeltaE: number,
  stats: ThreadMatchStats,
): void {
  const targetLab = rgbToLab(t.rgb as Rgb);
  const best = bestMatchAcross(targetLab, palettes);
  if (!best) {
    delete t.matchedThread;
    t.matchConfidenceDeltaE = undefined;
    stats.noMatch++;
    stats.perThread[t.id] = { deltaE: null, catalog: null, code: null };
    return;
  }
  if (best.deltaE > noMatchDeltaE) {
    // Preserve digitizer intent: leave matchedThread undefined so the
    // export layer falls back to designColorName for the slot label.
    delete t.matchedThread;
    t.matchConfidenceDeltaE = best.deltaE;
    stats.noMatch++;
    stats.perThread[t.id] = { deltaE: best.deltaE, catalog: null, code: null };
    return;
  }
  t.matchedThread = {
    catalog: best.palette.id,
    code: best.thread.catalog,
    name: best.thread.name,
    rgb: [best.thread.r, best.thread.g, best.thread.b],
  };
  t.matchConfidenceDeltaE = best.deltaE;
  stats.matched++;
  stats.perThread[t.id] = {
    deltaE: best.deltaE,
    catalog: best.palette.id,
    code: best.thread.catalog,
  };
}
