/**
 * Logo / brand-mark detector — pure-JS first implementation (M-perc-6.5).
 *
 * Pipeline:
 *   1. Quantize the RGBA pixels to a small palette (k-means).
 *   2. Drop the "background" cluster — the centroid with the largest
 *      coverage, when it is "near white" or "near transparent". Logos
 *      typically sit on white/transparent canvases.
 *   3. For each remaining centroid:
 *        a. Build a per-pixel mask of pixels whose nearest centroid is
 *           that color (re-quantize with the centroid map for stable
 *           assignment).
 *        b. Run connected components.
 *        c. For each CC with area ≥ minComponentArea: emit a
 *           `LogoMarkFeature` (bbox + scanline polygon + dominant rgb).
 *        d. Emit one `ColorRegion` for the union of all CCs of this
 *           color (the bbox-rect outline of the dominant CC; the per-CC
 *           polygons live inside the LogoMarkFeatures).
 *   4. Edge-sharpness score (gradient histogram concentration) gates
 *      confidence: logos > 0.5 score; soft photos < 0.3.
 *
 * Validation rule (`logo.brand@v1`) requires ≥1 logo-mark and ≥2
 * colorRegions. The detector fails closed (empty features, low
 * confidence) on blank/photo images.
 */

import type {
  ColorRegion,
  Feature,
  FeatureRecord,
  LogoMarkFeature,
  PolygonWithHoles,
  Vec2,
} from '../../types/feature-record';
import type { Detector, NormalizedImage } from '../../types/detector';
import type { ThresholdProfile } from '../../config/thresholds';
import { rgbaToGray } from '../../cv/grayscale';
import { connectedComponents, type ComponentStats, type ConnectedComponentsResult } from '../../cv/connected-components';
import { traceCCWithHoles } from '../../cv/contours';
import { edgeSharpnessScore, quantizePalette } from '../../cv/palette';

const DETECTOR_ID = 'logo@pure-js-v1';

const DEFAULTS = Object.freeze<ThresholdProfile>({
  /** Target palette size for k-means. */
  paletteSize: 6,
  /** Sub-sample stride for palette extraction. */
  paletteSampleStride: 4,
  /** Drop a centroid that owns more than this fraction AND is near white/black. */
  backgroundDominanceFraction: 0.55,
  /** "Near white" threshold for background trimming (min RGB component). */
  whiteMin: 235,
  /** Per-color CC must be at least this many pixels. */
  minComponentArea: 24,
  /** Edge-sharpness score must clear this for full confidence.
   * Default 0.3 accommodates anti-aliased PNGs with transparency (e.g.
   * mascot logos) whose Sobel distribution is softer than vector/pixel-
   * art logos. Values below this are still penalized but mildly — see
   * the 0.75 cap in detect().
   */
  minEdgeSharpness: 0.3,
  /** Edge-sharpness gate threshold for the Sobel pre-step. */
  edgeThreshold: 32,
  /**
   * Hard cap on total `logo-mark` features. Real brand marks rarely
   * exceed ~50 components; photographs and detailed scenes (architectural
   * facades, dense scanned art) routinely produce 200+ marks because
   * every small color island survives the palette + CC pipeline. When
   * exceeded, the detector fails closed (confidence ≤ 0.1) so the
   * classifier doesn't route photos through the logo branch.
   *
   * Default 100 chosen from M-perc-7 triage:
   *   - real logos (incl. mascots): 4–72 marks
   *   - true non-logos that previously passed: 119–644 marks
   */
  maxComponentCount: 100,
});

export class LogoDetector implements Detector {
  readonly category = 'logo' as const;
  readonly id = DETECTOR_ID;
  readonly cvTechniques: readonly string[] = [
    'k-means-palette',
    'connected-components',
    'scanline-polygon',
    'sobel-edge-sharpness',
  ];
  readonly defaultThresholds: ThresholdProfile = DEFAULTS;

  async detect(image: NormalizedImage, thresholds: ThresholdProfile): Promise<FeatureRecord> {
    const warnings: string[] = [];
    const k = num(thresholds.paletteSize, 6);
    const stride = num(thresholds.paletteSampleStride, 4);
    const bgDominance = num(thresholds.backgroundDominanceFraction, 0.55);
    const whiteMin = num(thresholds.whiteMin, 235);
    const minArea = num(thresholds.minComponentArea, 24);
    const minSharpness = num(thresholds.minEdgeSharpness, 0.5);
    const edgeThreshold = num(thresholds.edgeThreshold, 32);
    const maxComponentCount = num(thresholds.maxComponentCount, 100);

    const palette = quantizePalette(image.rgba, image.widthPx, image.heightPx, {
      k,
      sampleStride: stride,
    });
    if (palette.centroids.length === 0) {
      warnings.push('palette quantization yielded no centroids');
      return finalize(image, [], [], warnings, 0.1, thresholds);
    }

    // Identify the background centroid: largest coverage AND near white,
    // OR largest coverage above bgDominance regardless. Allowing the
    // dominance-only branch handles non-white backgrounds (a brand colour
    // canvas) without losing the foreground centroids.
    const sortedByFraction = palette.centroids
      .map((c, i) => ({ idx: i, c, frac: palette.fractions[i] }))
      .sort((a, b) => b.frac - a.frac);
    const top = sortedByFraction[0];
    const isWhite = top.c[0] >= whiteMin && top.c[1] >= whiteMin && top.c[2] >= whiteMin;
    const skipIdx = new Set<number>();
    if (isWhite || top.frac >= bgDominance) skipIdx.add(top.idx);

    // Build per-pixel centroid assignment by re-quantizing with the
    // final centroids. Skip transparent pixels (alpha < 16). Skip
    // background centroid pixels too.
    const W = image.widthPx;
    const H = image.heightPx;
    const labels = new Int8Array(W * H); // -1..k; -1 = background/transparent
    labels.fill(-1);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        if (image.rgba[i + 3] < 16) continue;
        const r = image.rgba[i];
        const g = image.rgba[i + 1];
        const b = image.rgba[i + 2];
        let bestK = -1;
        let bestD = Infinity;
        for (let c = 0; c < palette.centroids.length; c++) {
          const cc = palette.centroids[c];
          const dr = r - cc[0];
          const dg = g - cc[1];
          const db = b - cc[2];
          const d = dr * dr + dg * dg + db * db;
          if (d < bestD) { bestD = d; bestK = c; }
        }
        if (bestK === -1 || skipIdx.has(bestK)) continue;
        labels[y * W + x] = bestK;
      }
    }

    // For each non-background centroid, build a binary mask and CC it.
    const features: Feature[] = [];
    const colorRegions: ColorRegion[] = [];
    let regionCounter = 0;

    for (let c = 0; c < palette.centroids.length; c++) {
      if (skipIdx.has(c)) continue;
      const mask = new Uint8Array(W * H);
      let count = 0;
      for (let i = 0; i < labels.length; i++) {
        if (labels[i] === c) { mask[i] = 1; count++; }
      }
      if (count === 0) continue;
      const cc = connectedComponents({ data: mask, width: W, height: H });
      const rgb = palette.centroids[c];

      // Largest CC for the ColorRegion outline.
      const dominant = cc.components.find((co) => co.area >= minArea);
      if (!dominant) continue;

      // Emit one LogoMarkFeature per CC ≥ minArea.
      // Boundary-traced + Douglas-Peucker simplified, NOT scanline hull:
      // scanline hull fills the entire bbox between leftmost and rightmost
      // foreground per row, which on multi-shape CCs (e.g. a wordmark
      // where every letter is connected to its neighbours via anti-alias
      // bridges) paints a giant rectangle over everything underneath.
      // Real contour tracing follows the actual boundary of each CC.
      for (const co of cc.components) {
        if (co.area < minArea) continue;
        const polygon = traceCCPolygon(cc, co);
        const mark: LogoMarkFeature = {
          kind: 'logo-mark',
          bbox: { ...co.bbox },
          polygon,
          rgb: [rgb[0], rgb[1], rgb[2]],
          areaPx: co.area,
        };
        features.push(mark);
      }

      // ColorRegion uses the dominant CC's outline so downstream tracing
      // gets one polygon-with-holes per color band; per-CC outlines are
      // already exposed via LogoMarkFeature.
      regionCounter++;
      const regionPolygon = traceCCPolygon(cc, dominant);
      colorRegions.push({
        id: `logo-color-${regionCounter}`,
        associatedFeatureKind: 'logo-mark',
        rgb: [rgb[0], rgb[1], rgb[2]],
        polygon: regionPolygon,
      });
    }

    // Edge-sharpness signal — used to scale confidence (logos clear ~0.5).
    const gray = rgbaToGray(image.rgba, image.widthPx, image.heightPx);
    const sharpness = edgeSharpnessScore(gray, edgeThreshold);

    let confidence = 1.0;
    if (features.length === 0) confidence = Math.min(confidence, 0.1);
    if (colorRegions.length < 2) confidence = Math.min(confidence, 0.4);
    if (sharpness < minSharpness) confidence = Math.min(confidence, 0.75);
    if (features.length > maxComponentCount) {
      // Photographs and dense scanned scenes routinely produce hundreds
      // of marks. Hard fail-close so the classifier picks a different
      // category (cartoon / figure / unknown).
      confidence = Math.min(confidence, 0.1);
      warnings.push(
        `logo-mark count ${features.length} exceeds maxComponentCount=${maxComponentCount} — likely a photograph or scene, not a logo`,
      );
    }

    if (sharpness < minSharpness) {
      warnings.push(
        `edge sharpness ${sharpness.toFixed(2)} below minEdgeSharpness=${minSharpness} — likely soft-rendered art, not a logo`,
      );
    }

    return finalize(image, features, colorRegions, warnings, confidence, thresholds);
  }
}

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Trace a CC into a PolygonWithHoles: outer boundary via Moore-neighbor
 * walking + Douglas-Peucker simplification, plus any enclosed holes
 * (regions of non-foreground pixels fully inside the bbox).
 *
 * Holes matter for logos with wordmarks: the dark badge background +
 * lighter wordmark letters form one CC per color, but the dark CC has
 * letter-shaped cutouts that the lighter color paints into. Without
 * holes, fill on the dark CC paints over the letters.
 *
 * Tolerance 1.0px keeps logo edges crisp — these are flat-art shapes
 * with sharp corners. minHoleArea=24 matches the detector's
 * minComponentArea so we don't trace cutouts smaller than the marks
 * the detector itself ignores.
 */
function traceCCPolygon(cc: ConnectedComponentsResult, c: ComponentStats): PolygonWithHoles {
  return traceCCWithHoles(cc, c, 1.0, 24);
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function finalize(
  image: NormalizedImage,
  features: Feature[],
  colorRegions: ColorRegion[],
  warnings: string[],
  confidence: number,
  thresholds: ThresholdProfile,
): FeatureRecord {
  return {
    schemaVersion: 1,
    category: 'logo',
    imageMeta: {
      widthPx: image.widthPx,
      heightPx: image.heightPx,
      physicalMm: image.physicalMm,
    },
    features,
    colorRegions,
    provenance: {
      detectorId: DETECTOR_ID,
      cvTechniques: ['k-means-palette', 'connected-components', 'scanline-polygon', 'sobel-edge-sharpness'],
      thresholds: { ...thresholds },
    },
    diagnostics: { confidence, warnings },
  };
}
