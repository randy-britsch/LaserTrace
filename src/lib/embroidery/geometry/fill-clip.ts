import {
  flattenSvgPathData,
  type FlattenPathOptions,
} from './path-flatten';
import {
  boundsOfPoints,
  normalizeRings,
  signedArea,
  type Point,
} from './polygon';
import {
  generateClippedScanlineSegments,
  type CompoundFillRule,
  type ScanlineSegment,
} from './scanline';

export interface FillClipResult {
  rings: Point[][];
  segments: ScanlineSegment[];
  warnings: string[];
}

export interface FillClipOptions extends FlattenPathOptions {
  spacingMm: number;
  marginMm?: number;
  /** Optional millimeter-space bounds used to fit source SVG rings before clipping. */
  targetBounds?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  /**
   * Compound fill rule. Defaults to `independent` (legacy: each ring filled
   * solid). `even-odd` subtracts true counters/holes and is used by the
   * logo-flat wordmark fill so letter apertures stay open.
   */
  fillRule?: CompoundFillRule;
  /** Expand odd-depth counters before clipping so thread does not close small apertures. */
  counterClearanceMm?: number;
}

export function clipPathDataToScanlineSegments(
  pathData: string,
  options: FillClipOptions,
): FillClipResult {
  const flatten = flattenSvgPathData(pathData, options);
  const normalized = normalizeRings(flatten.rings);
  const rings = options.targetBounds
    ? fitRingsToBounds(normalized.rings, options.targetBounds)
    : normalized.rings;
  const fillRule: CompoundFillRule = options.fillRule ?? 'independent';
  const clippedRings = fillRule === 'even-odd' && (options.counterClearanceMm ?? 0) > 0
    ? applyEvenOddCounterClearance(rings, options.counterClearanceMm ?? 0)
    : rings;
  const segments = generateClippedScanlineSegments(clippedRings, {
    spacingMm: options.spacingMm,
    marginMm: options.marginMm,
    fillRule,
  });

  // The "independent filled rings" approximation note no longer applies when
  // even-odd parity is used, because counters/holes are correctly subtracted.
  const normalizedWarnings = fillRule !== 'independent'
    ? normalized.warnings.filter(
        (warning) => warning !== 'Compound paths are approximated as independent filled rings.',
      )
    : normalized.warnings;

  return {
    rings: clippedRings,
    segments,
    warnings: dedupeWarnings([...flatten.warnings, ...normalizedWarnings]),
  };
}

export function applyEvenOddCounterClearance(rings: Point[][], clearanceMm: number): Point[][] {
  if (clearanceMm <= 0 || rings.length < 2) return rings;
  return rings.map((ring) => isOddDepthCounterRing(ring, rings)
    ? offsetRingRadially(ring, ringContainmentProbe(ring), clearanceMm)
    : ring);
}

export function fitRingsToBounds(
  rings: Point[][],
  targetBounds: { x: number; y: number; width: number; height: number },
): Point[][] {
  const sourceBounds = boundsOfPoints(rings.flat());
  if (
    sourceBounds.width <= 1e-9
    || sourceBounds.height <= 1e-9
    || targetBounds.width <= 0
    || targetBounds.height <= 0
  ) {
    return rings;
  }

  const scaleX = targetBounds.width / sourceBounds.width;
  const scaleY = targetBounds.height / sourceBounds.height;

  return rings.map((ring) =>
    ring.map((point) => ({
      x: targetBounds.x + (point.x - sourceBounds.x) * scaleX,
      y: targetBounds.y + (point.y - sourceBounds.y) * scaleY,
    })),
  );
}

function dedupeWarnings(warnings: string[]): string[] {
  return [...new Set(warnings.map((warning) => warning.trim()).filter(Boolean))];
}

export function isOddDepthCounterRing(ring: Point[], rings: Point[][]): boolean {
  const probe = ringContainmentProbe(ring);
  const ringArea = Math.abs(signedArea(ring));
  let containingLargerRingCount = 0;

  for (const candidate of rings) {
    if (candidate === ring) continue;
    if (Math.abs(signedArea(candidate)) <= ringArea) continue;
    if (pointInRing(probe, candidate)) containingLargerRingCount++;
  }

  return containingLargerRingCount % 2 === 1;
}

export function ringOwnsOddDepthCounter(ring: Point[], rings: Point[][]): boolean {
  const ringArea = Math.abs(signedArea(ring));
  return rings.some((candidate) => (
    candidate !== ring
    && Math.abs(signedArea(candidate)) < ringArea
    && isOddDepthCounterRing(candidate, rings)
    && pointInRing(ringContainmentProbe(candidate), ring)
  ));
}

function ringContainmentProbe(ring: Point[]): Point {
  const area = signedArea(ring);
  if (Math.abs(area) < 1e-9) return boundsCenter(ring);

  let x = 0;
  let y = 0;
  for (let index = 0; index < ring.length - 1; index++) {
    const a = ring[index];
    const b = ring[index + 1];
    const cross = a.x * b.y - b.x * a.y;
    x += (a.x + b.x) * cross;
    y += (a.y + b.y) * cross;
  }
  const factor = 1 / (6 * area);
  const centroid = { x: x * factor, y: y * factor };
  return Number.isFinite(centroid.x) && Number.isFinite(centroid.y) ? centroid : boundsCenter(ring);
}

export function pointInRing(point: Point, ring: Point[]): boolean {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const a = ring[index];
    const b = ring[previous];
    if ((a.y > point.y) === (b.y > point.y)) continue;
    const xAtY = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
    if (point.x < xAtY) inside = !inside;
  }
  return inside;
}

function boundsCenter(ring: Point[]): Point {
  const bounds = boundsOfPoints(ring);
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

function offsetRingRadially(ring: Point[], center: Point, offsetMm: number): Point[] {
  return ring.map((point) => {
    const dx = point.x - center.x;
    const dy = point.y - center.y;
    const length = Math.hypot(dx, dy);
    if (length < 0.001) return point;
    return {
      x: point.x + (dx / length) * offsetMm,
      y: point.y + (dy / length) * offsetMm,
    };
  });
}
