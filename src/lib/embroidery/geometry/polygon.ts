export interface Point {
  x: number;
  y: number;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PolygonRings {
  rings: Point[][];
  warnings: string[];
}

export function signedArea(points: Point[]): number {
  if (points.length < 3) return 0;
  const closed = closeRing(points);
  let sum = 0;
  for (let i = 0; i < closed.length - 1; i++) {
    const a = closed[i];
    const b = closed[i + 1];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

export function isClockwise(points: Point[]): boolean {
  return signedArea(points) < 0;
}

export function closeRing(points: Point[]): Point[] {
  if (points.length === 0) return [];
  const output = dedupeConsecutive(points);
  if (output.length < 2) return output;

  const first = output[0];
  const last = output[output.length - 1];
  if (!samePoint(first, last)) {
    output.push({ x: first.x, y: first.y });
  }
  return output;
}

export function boundsOfPoints(points: Point[]): Bounds {
  if (points.length === 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

export function normalizeRings(rings: Point[][]): PolygonRings {
  const warnings: string[] = [];
  const normalized = rings
    .map((ring) => closeRing(ring))
    .filter((ring) => ring.length >= 4)
    .map((ring) => ring.map((point) => ({ x: roundTo(point.x, 6), y: roundTo(point.y, 6) })));

  if (normalized.length > 1) {
    warnings.push('Compound paths are approximated as independent filled rings.');
  }

  return {
    rings: normalized,
    warnings,
  };
}

function dedupeConsecutive(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const point of points) {
    if (out.length === 0 || !samePoint(out[out.length - 1], point)) {
      out.push({ x: point.x, y: point.y });
    }
  }
  return out;
}

function samePoint(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
