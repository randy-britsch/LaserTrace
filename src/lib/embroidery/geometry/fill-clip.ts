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
  edgeInsetMm?: number;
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
    edgeInsetMm: options.edgeInsetMm,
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
  if (clearanceMm <= 0 || rings.length === 0) return rings;
  return rings.map((ring) => {
    if (estimateCounterThickness(ring) < 0.1) return ring;
    return isOddDepthCounterRing(ring, rings)
      ? offsetRingOutward(ring, clearanceMm)
      : offsetConcaveContourInward(ring, clearanceMm);
  });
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

function estimateCounterThickness(ring: Point[]): number {
  let perimeter = 0;
  for (let index = 0; index < ring.length; index++) {
    const current = ring[index];
    const next = ring[(index + 1) % ring.length];
    perimeter += Math.hypot(next.x - current.x, next.y - current.y);
  }
  return (Math.abs(signedArea(ring)) * 2) / Math.max(perimeter, 1e-9);
}

function offsetRingOutward(ring: Point[], offsetMm: number): Point[] {
  const closed = ring.length > 2
    && Math.hypot(ring[0].x - ring[ring.length - 1].x, ring[0].y - ring[ring.length - 1].y) < 1e-6;
  const vertices = closed ? ring.slice(0, -1) : ring;
  if (vertices.length < 3) return ring;
  const orientation = Math.sign(signedArea(ring)) || 1;
  const offset = vertices.map((point, index) => {
    const previous = vertices[(index - 1 + vertices.length) % vertices.length];
    const next = vertices[(index + 1) % vertices.length];
    const incoming = unitVector(point.x - previous.x, point.y - previous.y);
    const outgoing = unitVector(next.x - point.x, next.y - point.y);
    const incomingNormal = { x: incoming.y * orientation, y: -incoming.x * orientation };
    const outgoingNormal = { x: outgoing.y * orientation, y: -outgoing.x * orientation };
    const summedNormal = unitVector(
      incomingNormal.x + outgoingNormal.x,
      incomingNormal.y + outgoingNormal.y,
    );
    const denominator = summedNormal.x * incomingNormal.x + summedNormal.y * incomingNormal.y;
    const miterLength = Math.abs(denominator) < 0.25
      ? offsetMm
      : Math.max(-offsetMm * 4, Math.min(offsetMm * 4, offsetMm / denominator));
    return {
      x: point.x + summedNormal.x * miterLength,
      y: point.y + summedNormal.y * miterLength,
    };
  });
  if (closed) offset.push({ ...offset[0] });
  return offset;
}

function offsetConcaveContourInward(ring: Point[], offsetMm: number): Point[] {
  const closed = ring.length > 2
    && Math.hypot(ring[0].x - ring[ring.length - 1].x, ring[0].y - ring[ring.length - 1].y) < 1e-6;
  const vertices = closed ? ring.slice(0, -1) : ring;
  if (vertices.length < 3) return ring;

  const orientation = Math.sign(signedArea(ring)) || 1;
  const turns = vertices.map((point, index) => {
    const previous = vertices[(index - 1 + vertices.length) % vertices.length];
    const next = vertices[(index + 1) % vertices.length];
    const incoming = unitVector(point.x - previous.x, point.y - previous.y);
    const outgoing = unitVector(next.x - point.x, next.y - point.y);
    const cross = incoming.x * outgoing.y - incoming.y * outgoing.x;
    return Math.abs(cross) < 1e-4 ? 0 : Math.sign(cross * orientation);
  });

  // Treat straight runs bounded by concave turns as part of the notch too, so
  // long, narrow channels open to the outside widen along their full length.
  if (turns.length > 2 && turns[0] === 0 && turns[turns.length - 1] === 0) {
    let prefixEnd = 0;
    while (prefixEnd + 1 < turns.length && turns[prefixEnd + 1] === 0) prefixEnd++;
    let suffixStart = turns.length - 1;
    while (suffixStart > 0 && turns[suffixStart - 1] === 0) suffixStart--;
    if (prefixEnd + 1 < suffixStart
      && turns[prefixEnd + 1] < 0
      && turns[suffixStart - 1] < 0) {
      for (let index = 0; index <= prefixEnd; index++) turns[index] = -1;
      for (let index = suffixStart; index < turns.length; index++) turns[index] = -1;
    }
  }
  for (let start = 0; start < turns.length;) {
    if (turns[start] !== 0) {
      start++;
      continue;
    }
    let end = start;
    while (end + 1 < turns.length && turns[end + 1] === 0) end++;
    if (start > 0 && end + 1 < turns.length && turns[start - 1] < 0 && turns[end + 1] < 0) {
      for (let index = start; index <= end; index++) turns[index] = -1;
    }
    start = end + 1;
  }

  const offset = vertices.map((point, index) => {
    if (turns[index] >= 0) return point;
    const previous = vertices[(index - 1 + vertices.length) % vertices.length];
    const next = vertices[(index + 1) % vertices.length];
    const incoming = unitVector(point.x - previous.x, point.y - previous.y);
    const outgoing = unitVector(next.x - point.x, next.y - point.y);
    const incomingNormal = { x: -incoming.y * orientation, y: incoming.x * orientation };
    const outgoingNormal = { x: -outgoing.y * orientation, y: outgoing.x * orientation };
    const summedNormal = unitVector(
      incomingNormal.x + outgoingNormal.x,
      incomingNormal.y + outgoingNormal.y,
    );
    const denominator = summedNormal.x * incomingNormal.x + summedNormal.y * incomingNormal.y;
    const miterLength = Math.abs(denominator) < 0.25
      ? offsetMm
      : Math.max(0, Math.min(offsetMm * 4, offsetMm / denominator));
    return {
      x: point.x + summedNormal.x * miterLength,
      y: point.y + summedNormal.y * miterLength,
    };
  });
  if (closed) offset.push(offset[0]);
  return offset;
}

function unitVector(x: number, y: number): Point {
  const length = Math.hypot(x, y);
  return length > 1e-9 ? { x: x / length, y: y / length } : { x: 0, y: 0 };
}
