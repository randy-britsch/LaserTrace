import { boundsOfPoints, signedArea, type Point } from './polygon';

export interface ScanlineSegment {
  y: number;
  x1: number;
  x2: number;
}

/**
 * Fill rule used when a path has more than one ring (a compound path).
 * - `independent`: each ring is filled solid on its own and the spans are
 *   unioned. Compound holes/counters are NOT subtracted (legacy behavior).
 * - `even-odd`: crossings from every ring are combined per scanline row and
 *   paired with even-odd parity, so true counters/holes are left empty.
 * - `outer`: only the largest exterior ring is filled. This is appropriate
 *   when a later color operation owns the apparent inner counter.
 */
export type CompoundFillRule = 'independent' | 'even-odd' | 'outer';

/** Collect the x-coordinates where a ring crosses a horizontal scanline. */
function ringScanlineCrossings(ring: Point[], y: number): number[] {
  if (ring.length < 4) return [];

  const xs: number[] = [];
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i];
    const b = ring[i + 1];

    if (Math.abs(a.y - b.y) < 1e-12) {
      continue;
    }

    const yMin = Math.min(a.y, b.y);
    const yMax = Math.max(a.y, b.y);

    // Half-open rule: include lower endpoint, exclude upper endpoint.
    if (!(y >= yMin && y < yMax)) {
      continue;
    }

    const t = (y - a.y) / (b.y - a.y);
    const x = a.x + t * (b.x - a.x);
    if (Number.isFinite(x)) {
      xs.push(x);
    }
  }

  return xs;
}

function pairCrossingsToSegments(xs: number[], y: number): ScanlineSegment[] {
  xs.sort((a, b) => a - b);
  const segments: ScanlineSegment[] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const x1 = xs[i];
    const x2 = xs[i + 1];
    if (x2 - x1 <= 1e-9) continue;
    segments.push({
      y,
      x1: roundTo(x1, 6),
      x2: roundTo(x2, 6),
    });
  }
  return segments;
}

export function intersectPolygonWithHorizontalScanline(
  ring: Point[],
  y: number,
): ScanlineSegment[] {
  return pairCrossingsToSegments(ringScanlineCrossings(ring, y), y);
}

export function generateClippedScanlineSegments(
  rings: Point[][],
  options: {
    spacingMm: number;
    marginMm?: number;
    fillRule?: CompoundFillRule;
  },
): ScanlineSegment[] {
  const spacing = Math.max(0.05, options.spacingMm);
  const margin = Math.max(0, options.marginMm ?? 0);
  const fillRule: CompoundFillRule = options.fillRule ?? 'independent';

  const allPoints = rings.flat();
  if (allPoints.length === 0) return [];

  const bounds = boundsOfPoints(allPoints);
  const minY = bounds.y + margin;
  const maxY = bounds.y + bounds.height - margin;
  if (maxY < minY) return [];

  const segments: ScanlineSegment[] = [];
  let y = minY;
  const epsilon = spacing * 0.25;

  while (y <= maxY + epsilon) {
    const rowY = Math.min(y, maxY);

    const rowSegments = fillRule === 'even-odd'
      ? pairCrossingsToSegments(
          rings.flatMap((ring) => ringScanlineCrossings(ring, rowY)),
          rowY,
        )
      : fillRule === 'outer'
        ? intersectPolygonWithHorizontalScanline(
            rings.reduce((largest, ring) => Math.abs(signedArea(ring)) > Math.abs(signedArea(largest)) ? ring : largest),
            rowY,
          )
      : rings.flatMap((ring) => intersectPolygonWithHorizontalScanline(ring, rowY));

    rowSegments.sort((a, b) => a.x1 - b.x1 || a.x2 - b.x2);

    segments.push(...rowSegments.map((segment) => ({
      y: roundTo(segment.y, 6),
      x1: roundTo(segment.x1, 6),
      x2: roundTo(segment.x2, 6),
    })));

    y += spacing;
  }

  return segments;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
