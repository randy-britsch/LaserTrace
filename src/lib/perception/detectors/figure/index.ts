/**
 * Figure / statue detector — pure-JS first implementation (M-perc-6).
 *
 * Pipeline:
 *   1. Grayscale + Otsu → binary mask.
 *   2. Pick foreground polarity by sampling the four corners (assume
 *      borders are background) and inverting if the binary mask put the
 *      corners on the foreground side.
 *   3. Connected components → take the largest CC as the figure.
 *   4. Silhouette: scanline polygon — for each row of the CC's bbox, take
 *      its leftmost and rightmost foreground x; outer ring = lefts top-
 *      to-bottom + rights bottom-to-top. Holes left empty in v1.
 *   5. Skeleton: midpoint-spine polyline at `skeletonStride` rows.
 *   6. Sub-features:
 *        - `head`        — topmost midpoint of the silhouette.
 *        - `base`        — bottom midpoint (contact / pedestal anchor).
 *        - `left-extreme`/`right-extreme` — when a row is wider than
 *          `armExtensionRatio × medianBodyWidth` for at least
 *          `minArmRows` rows, report the extremum as a raised-arm /
 *          trumpet sub-feature.
 *
 * Status: v1. Naming the extrema "left-extreme" / "right-extreme"
 * keeps the rule generic — the validation layer only requires a
 * `sub-feature` whose `name` is non-empty. A future model-driven step
 * can rename them ("trumpet", "raised-arm", "sword") without touching
 * this detector.
 */

import type {
  Feature,
  FeatureRecord,
  PolygonWithHoles,
  SilhouetteFeature,
  SkeletonFeature,
  SubFeature,
  Vec2,
} from '../../types/feature-record';
import type { Detector, NormalizedImage } from '../../types/detector';
import type { ThresholdProfile } from '../../config/thresholds';
import { rgbaToGray } from '../../cv/grayscale';
import { otsuThreshold, thresholdBinary } from '../../cv/threshold';
import { connectedComponents, type ComponentStats, type ConnectedComponentsResult } from '../../cv/connected-components';
import { traceCCWithHoles } from '../../cv/contours';
import { extractColorRegions } from '../../cv/extract-color-regions';

const DETECTOR_ID = 'figure@pure-js-v1';

const DEFAULTS = Object.freeze<ThresholdProfile>({
  /** CC must be at least this many pixels to be considered the figure. */
  minComponentArea: 100,
  /** Skeleton sampling stride (rows between midpoints). */
  skeletonStride: 4,
  /** A row counts as a "wide" arm row if width ≥ ratio × medianBodyWidth. */
  armExtensionRatio: 1.3,
  /** Minimum consecutive wide rows to flag a raised-arm sub-feature. */
  minArmRows: 5,
  /** Minimum width of the head row (filters noise on hair wisps). */
  minHeadWidth: 2,
});

export class FigureDetector implements Detector {
  readonly category = 'figure' as const;
  readonly id = DETECTOR_ID;
  readonly cvTechniques: readonly string[] = [
    'grayscale',
    'otsu',
    'connected-components',
    'scanline-polygon',
    'midpoint-spine',
  ];
  readonly defaultThresholds: ThresholdProfile = DEFAULTS;

  async detect(image: NormalizedImage, thresholds: ThresholdProfile): Promise<FeatureRecord> {
    const warnings: string[] = [];
    const minArea = num(thresholds.minComponentArea, 100);
    const skeletonStride = Math.max(1, num(thresholds.skeletonStride, 4));
    const armExtensionRatio = num(thresholds.armExtensionRatio, 1.3);
    const minArmRows = Math.max(1, num(thresholds.minArmRows, 5));
    const minHeadWidth = Math.max(1, num(thresholds.minHeadWidth, 2));

    const gray = rgbaToGray(image.rgba, image.widthPx, image.heightPx);
    const t = otsuThreshold(gray);
    let mask = thresholdBinary(gray, t);
    mask = ensureForegroundIsFigure(mask);

    const cc = connectedComponents(mask);
    const figure = pickFigureComponent(cc.components, minArea);
    if (!figure) {
      warnings.push('no foreground component met minComponentArea');
      return finalize(image, [], warnings, 0.1, thresholds);
    }

    // Per-row foreground extents within the figure CC.
    const rows = scanRows(cc.labels, cc.width, figure);

    const silhouette = buildSilhouette(rows, cc, figure);
    if (!silhouette) {
      warnings.push('silhouette has no rows with foreground');
      return finalize(image, [], warnings, 0.1, thresholds);
    }

    const features: Feature[] = [silhouette];
    const subFeatures: SubFeature[] = [];

    // Head sub-feature — topmost row whose width ≥ minHeadWidth.
    const headRow = rows.find((r) => r.width >= minHeadWidth);
    if (headRow) {
      subFeatures.push({
        kind: 'sub-feature',
        name: 'head',
        geom: { kind: 'point', point: { x: headRow.midX, y: headRow.y } },
      });
    } else {
      warnings.push('no head row matched minHeadWidth');
    }

    // Base sub-feature — bottommost row.
    const baseRow = [...rows].reverse().find((r) => r.width >= minHeadWidth);
    if (baseRow) {
      subFeatures.push({
        kind: 'sub-feature',
        name: 'base',
        geom: { kind: 'point', point: { x: baseRow.midX, y: baseRow.y } },
      });
    }

    // Arm-extension sub-features — long contiguous spans of unusually
    // wide rows. Flag the leftmost-x extremum of the run on one side
    // and the rightmost-x extremum on the other. Run boundaries are
    // detected by `width / medianBodyWidth ≥ armExtensionRatio`.
    const widths = rows.map((r) => r.width);
    const median = medianOf(widths);
    const wideRuns = findRuns(rows, (r) => r.width >= armExtensionRatio * median);
    let armCounter = 0;
    for (const run of wideRuns) {
      if (run.length < minArmRows) continue;
      armCounter++;
      // Pick the row with the most extreme left and right within the run.
      const leftExtremeRow = run.reduce((acc, r) => (r.leftX < acc.leftX ? r : acc), run[0]);
      const rightExtremeRow = run.reduce((acc, r) => (r.rightX > acc.rightX ? r : acc), run[0]);
      // If the run reaches noticeably outside the median body envelope,
      // emit the extremum on each side. Generic-named so the rule
      // doesn't constrain the naming.
      subFeatures.push({
        kind: 'sub-feature',
        name: `left-extreme-${armCounter}`,
        geom: { kind: 'point', point: { x: leftExtremeRow.leftX, y: leftExtremeRow.y } },
      });
      subFeatures.push({
        kind: 'sub-feature',
        name: `right-extreme-${armCounter}`,
        geom: { kind: 'point', point: { x: rightExtremeRow.rightX, y: rightExtremeRow.y } },
      });
    }

    features.push(...subFeatures);

    // Skeleton — midpoint-spine. One polyline; future versions may
    // branch for raised-arm spurs.
    const spine: Vec2[] = [];
    for (let i = 0; i < rows.length; i += skeletonStride) {
      const r = rows[i];
      if (r.width === 0) continue;
      spine.push({ x: r.midX, y: r.y });
    }
    if (spine.length >= 2) {
      const skeleton: SkeletonFeature = { kind: 'skeleton', polylines: [spine] };
      features.push(skeleton);
    }

    let confidence = 1.0;
    if (subFeatures.length === 0) confidence = Math.min(confidence, 0.4);
    else if (subFeatures.length < 2) confidence = Math.min(confidence, 0.7);
    if (spine.length < 2) confidence = Math.min(confidence, 0.7);

    return finalize(image, features, warnings, confidence, thresholds);
  }
}

// ─── Helpers ────────────────────────────────────────────────────────────────

interface RowExtent {
  /** Image-coordinate y. */
  y: number;
  /** Image-coordinate left/right foreground x extents (inclusive). */
  leftX: number;
  rightX: number;
  width: number;
  midX: number;
}

/**
 * If the binary threshold landed with corners on the foreground side
 * (typical when the figure is *lighter* than its background, e.g. a
 * white statue on a dark backdrop), invert. We expect borders to be
 * background.
 */
function ensureForegroundIsFigure(mask: { data: Uint8Array; width: number; height: number }) {
  const { data, width, height } = mask;
  const corners = [
    data[0],
    data[width - 1],
    data[(height - 1) * width],
    data[(height - 1) * width + (width - 1)],
  ];
  const sum = corners.reduce((a, b) => a + b, 0);
  // If 3 or 4 corners are foreground, invert.
  if (sum >= 3) {
    const inv = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) inv[i] = data[i] ? 0 : 1;
    return { data: inv, width, height };
  }
  return mask;
}

function pickFigureComponent(components: ComponentStats[], minArea: number): ComponentStats | null {
  for (const c of components) {
    if (c.area >= minArea) return c; // components are pre-sorted area-desc
  }
  return null;
}

function scanRows(labels: Int32Array, width: number, c: ComponentStats): RowExtent[] {
  const out: RowExtent[] = [];
  for (let y = c.bbox.y; y < c.bbox.y + c.bbox.height; y++) {
    let leftX = -1;
    let rightX = -1;
    for (let x = c.bbox.x; x < c.bbox.x + c.bbox.width; x++) {
      if (labels[y * width + x] === c.label) {
        if (leftX === -1) leftX = x;
        rightX = x;
      }
    }
    if (leftX === -1) continue;
    out.push({
      y,
      leftX,
      rightX,
      width: rightX - leftX + 1,
      midX: (leftX + rightX) / 2,
    });
  }
  return out;
}

function buildSilhouette(
  rows: RowExtent[],
  cc: ConnectedComponentsResult,
  figure: ComponentStats,
): SilhouetteFeature | null {
  if (rows.length === 0) return null;
  // Moore-neighbor boundary tracing + Douglas-Peucker simplification,
  // plus enclosed holes. Holes matter for silhouettes with gaps
  // (figures with negative space — e.g. arms held out from the body).
  // Tolerance 1.0px keeps the silhouette crisp on small figures.
  const polygon = traceCCWithHoles(cc, figure, 1.0);
  if (polygon.outer.length >= 3) {
    return { kind: 'silhouette', polygon };
  }
  // Degenerate trace — fall back to the old scanline approach so the
  // detector still produces a valid silhouette feature.
  const lefts: Vec2[] = rows.map((r) => ({ x: r.leftX, y: r.y }));
  const rights: Vec2[] = rows.map((r) => ({ x: r.rightX, y: r.y }));
  const outer: Vec2[] = [...lefts, ...rights.reverse()];
  return { kind: 'silhouette', polygon: { outer, holes: [] } };
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function findRuns(rows: RowExtent[], pred: (r: RowExtent) => boolean): RowExtent[][] {
  const runs: RowExtent[][] = [];
  let cur: RowExtent[] = [];
  for (const r of rows) {
    if (pred(r)) {
      cur.push(r);
    } else if (cur.length) {
      runs.push(cur);
      cur = [];
    }
  }
  if (cur.length) runs.push(cur);
  return runs;
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function finalize(
  image: NormalizedImage,
  features: Feature[],
  warnings: string[],
  confidence: number,
  thresholds: ThresholdProfile,
): FeatureRecord {
  // Same pixel-faithful color-region trace cartoon uses. Figures benefit
  // when they have meaningful color information (the Moroni statue's gold,
  // a painted sculpture, a colored robe). Monochrome figures produce a
  // single tonal region or none, which is harmless.
  let colorRegions: FeatureRecord['colorRegions'];
  try {
    colorRegions = extractColorRegions(image.rgba, image.widthPx, image.heightPx, {
      // Tuned for colourful figures (hibiscus-as-figure, painted
      // statues, colourful subjects): keep many CCs per cluster
      // and a low minArea so smaller sub-petals / detail regions
      // survive instead of collapsing to a few skeleton outlines.
      k: 12,
      minAreaFraction: 0.0008,
      contourTolerance: 1.5,
      maxRegionsPerCluster: 100,
      emitSilhouetteBase: true,
    });
  } catch (err) {
    warnings.push(`color-region extraction failed: ${(err as Error)?.message ?? err}`);
  }
  return {
    schemaVersion: 1,
    category: 'figure',
    imageMeta: {
      widthPx: image.widthPx,
      heightPx: image.heightPx,
      physicalMm: image.physicalMm,
    },
    features,
    ...(colorRegions && colorRegions.length > 0 ? { colorRegions } : {}),
    provenance: {
      detectorId: DETECTOR_ID,
      cvTechniques: ['grayscale', 'otsu', 'connected-components', 'scanline-polygon', 'midpoint-spine', 'k-means-quantize', 'contour-trace'],
      thresholds: { ...thresholds },
    },
    diagnostics: { confidence, warnings },
  };
}
