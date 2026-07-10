/**
 * Bridge between the /api/color-trace route and the perception layer
 * (`src/lib/perception/`). M-perc-7 second-half scaffold.
 *
 * Behind `COLOR_TRACE_PERCEPTION=1` (off by default), runs the perception
 * auto-classifier on the route's already-decoded RGB pixel buffer and
 * maps the verdict to one of the legacy `ArtworkStyle` dispatch keywords
 * the rest of the route already understands. When the flag is off, or
 * the caller explicitly pinned a style (i.e. `artworkStyle !== 'auto'`),
 * this returns the requested style unchanged so behavior is bit-stable.
 *
 * Mapping (M-perc-7b step 2 — widened after M-perc-8 detector tightening):
 *   - perception 'cartoon'      → 'cartoon_render'
 *   - perception 'logo'         → 'logo'
 *   - perception 'architecture' → 'shaded'   (real photos + paintings)
 *   - perception 'botanical'    → 'shaded'   (real flowers / leaf photos)
 *   - perception 'figure'       → 'auto'     (still permissive; defer
 *                                              to the heuristic chain)
 *   - perception 'unknown'      → 'auto'     (defer)
 *
 * Architecture and botanical now route to 'shaded' because the M-perc-8
 * skyline-peak + radial-petal gates eliminated the false-positives that
 * blocked them in M-perc-7 (Westlake-logo→architecture, hibiscus→logo).
 * Figure is intentionally still 'auto' — the figure detector is a
 * permissive fallback (specificity 0.5) that fires on anything with a
 * dominant CC, so its verdict is not strong enough to commit to a
 * specific trace style yet.
 */

import { classifyImage, installBuiltInDetectors, type NormalizedImage } from '@/lib/perception';

export type ArtworkStyle = 'auto' | 'line_art' | 'logo' | 'cartoon_render' | 'shaded';

/**
 * User-supplied perception-category hint (M-perc-9 follow-up). Picked
 * from the UI when the human knows what kind of image they uploaded
 * (e.g. “This is an Architecture photo”). When set to anything other
 * than `'auto'` / `'other'`, the route short-circuits perception
 * classification and treats the hint as the verdict — the rest of the
 * pipeline behaves exactly as if the classifier had returned that
 * category at full confidence.
 *
 * `'auto'` is identical to omitting the field: run the classifier.
 * `'other'` means the user knows it's none of the above but still
 * wants auto-detect for the trace-mode dispatch — we run the
 * classifier and just tag the source for telemetry.
 */
export type PerceptionCategoryHint =
  | 'auto'
  | 'architecture'
  | 'logo'
  | 'cartoon'
  | 'botanical'
  | 'figure'
  | 'other';

/** Why the returned style was chosen. Useful for tests + future telemetry. */
export type ArtworkStyleSource =
  | 'requested'           // caller pinned an explicit style (perception skipped)
  | 'user-supplied'       // caller supplied a perceptionCategoryHint != auto/other
  | 'perception-disabled' // env flag off → keep 'auto', defer to heuristic chain
  | 'perception'          // classifier verdict mapped to a concrete style
  | 'perception-unknown'; // classifier returned a category we don't handle yet

export interface ResolvedArtworkStyle {
  style: ArtworkStyle;
  source: ArtworkStyleSource;
  /** Set when `source` starts with 'perception'. */
  perceptionCategory?: string;
  /** Set when `source === 'perception'` or `'perception-unknown'`. */
  perceptionConfidence?: number;
}

/**
 * Map a perception `Category` to the legacy `ArtworkStyle` keyword.
 * Categories without a dedicated route branch return `'auto'` so the
 * caller delegates to its existing heuristic dispatch.
 */
/**
 * Map a perception `Category` to the legacy `ArtworkStyle` keyword.
 * Categories without a dedicated route branch return `'auto'` so the
 * caller delegates to its existing heuristic dispatch.
 *
 * Exported for direct unit testing — production callers should use
 * `resolveArtworkStyle` instead, which adds the explicit-pin bypass
 * and env-flag guard.
 */
export function categoryToStyle(category: string): ArtworkStyle {
  switch (category) {
    case 'cartoon': return 'cartoon_render';
    case 'logo': return 'logo';
    case 'architecture': return 'shaded';
    case 'botanical': return 'shaded';
    default: return 'auto';
  }
}

/**
 * Resolve an effective `ArtworkStyle` from the requested style plus
 * (optionally) the perception classifier verdict.
 *
 * Inputs are taken directly from the route's already-prepared pixel
 * buffers — we do NOT re-decode the image. `rgbPixels` is the
 * alpha-flattened RGB-only buffer (3 bytes per pixel); `alphaMask` is
 * the same-length opacity mask.
 *
 * Always safe to call: when the env flag is off or the caller pinned a
 * style, this returns synchronously-equivalent behavior with no
 * perception work performed.
 */
export async function resolveArtworkStyle(
  requested: ArtworkStyle,
  rgbPixels: Uint8Array,
  alphaMask: Uint8Array,
  widthPx: number,
  heightPx: number,
  hint: PerceptionCategoryHint = 'auto',
): Promise<ResolvedArtworkStyle> {
  // Explicit pin always wins — preserves bit-stable behavior for
  // existing tests and any caller that already knew the answer.
  if (requested !== 'auto') {
    return { style: requested, source: 'requested' };
  }

  // User-supplied perception-category hint short-circuits the
  // classifier when it identifies a concrete category. 'auto' /
  // 'other' fall through to normal perception (or perception-disabled).
  if (hint !== 'auto' && hint !== 'other') {
    const mapped = categoryToStyle(hint);
    return {
      style: mapped,
      source: 'user-supplied',
      perceptionCategory: hint,
      perceptionConfidence: 1,
    };
  }

  if (process.env.COLOR_TRACE_PERCEPTION !== '1') {
    return { style: 'auto', source: 'perception-disabled' };
  }

  installBuiltInDetectors();

  // Repack RGB + alpha into the RGBA buffer the perception layer
  // expects. NormalizedImage.rgba is a Node Buffer.
  const px = widthPx * heightPx;
  const rgba = Buffer.alloc(px * 4);
  for (let i = 0; i < px; i++) {
    rgba[i * 4]     = rgbPixels[i * 3];
    rgba[i * 4 + 1] = rgbPixels[i * 3 + 1];
    rgba[i * 4 + 2] = rgbPixels[i * 3 + 2];
    rgba[i * 4 + 3] = alphaMask[i];
  }
  const image: NormalizedImage = { rgba, widthPx, heightPx };

  const outcome = await classifyImage(image, { kind: 'auto' });
  const mapped = categoryToStyle(outcome.category);
  return {
    style: mapped,
    source: mapped === 'auto' ? 'perception-unknown' : 'perception',
    perceptionCategory: outcome.category,
    perceptionConfidence: outcome.candidates[0]?.score,
  };
}

/**
 * Side-by-side discrepancy logging hook (M-perc-7b step 2). When
 * `COLOR_TRACE_PERCEPTION_LOG=1`, emits a single structured JSON line
 * to stdout comparing the perception classifier verdict against the
 * 6 legacy `isLikely*` heuristics + the route's final `traceMode`
 * dispatch decision. Always safe to call — silent when the env flag
 * is off so production has zero overhead.
 *
 * Used to triage which heuristics can be retired (perception agrees)
 * vs which still cover real cases the detectors miss (perception
 * disagrees but the heuristic was right on `C:\tmp` triage fixtures).
 */
export interface PerceptionHeuristicSnapshot {
  resolved: ResolvedArtworkStyle;
  /** Final dispatched trace mode after the route's full decision tree. */
  traceMode: 'line_art' | 'flat_graphic' | 'cartoon_render' | 'shaded';
  /** Pixel-level early heuristics. */
  sourceLooksLineArt: boolean;
  sourceLooksSoftRendered: boolean;
  sourceHasCharacterInk: boolean;
  /** Palette-level late heuristics. */
  likelyFlatCartoon: boolean;
  likelyFlatGraphic: boolean;
  likelyCartoonRender: boolean;
}

export function logPerceptionHeuristicDiscrepancy(
  snapshot: PerceptionHeuristicSnapshot,
): void {
  if (process.env.COLOR_TRACE_PERCEPTION_LOG !== '1') return;
  const { resolved, traceMode, ...heuristics } = snapshot;
  // Single line so log aggregators can grep/jq easily. Drop noisy
  // fields when perception wasn't consulted.
  const line = JSON.stringify({
    tag: 'color-trace.perception-discrepancy',
    traceMode,
    perceptionCategory: resolved.perceptionCategory ?? null,
    perceptionConfidence: resolved.perceptionConfidence ?? null,
    perceptionStyle: resolved.style,
    perceptionSource: resolved.source,
    heuristics,
  });
  console.log(line);
}
