import type { Point } from './types';
import { distance } from '../svg-path';

export function interpolateSegment(a: Point, b: Point, t: number): Point {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}

export function pointOnSegment(a: Point, b: Point, dist: number): Point {
  const segLen = distance(a, b);
  if (segLen < 1e-9) return { x: a.x, y: a.y };
  return interpolateSegment(a, b, dist / segLen);
}

export function computePathLength(points: Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += distance(points[i - 1], points[i]);
  }
  return total;
}

export function isFinite(p: Point): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

export function clampToFinite(points: Point[]): Point[] {
  const result: Point[] = [];
  let removed = 0;
  for (const p of points) {
    if (Number.isFinite(p.x) && Number.isFinite(p.y)) {
      result.push(p);
    } else {
      removed++;
    }
  }
  if (removed > 0) {
    console.warn(`clampToFinite: removed ${removed} non-finite point(s)`);
  }
  return result;
}

export function walkPath(points: Point[], stitchLength: number): Point[] {
  if (points.length < 2) return points.length === 1 ? [{ ...points[0] }] : [];

  const totalLength = computePathLength(points);
  if (totalLength < 1e-9) return [{ ...points[0] }];

  // Ink/Stitch approach: divide total length by ceil(total/stitchLength)
  // for even distribution with no short final segment
  const numStitches = Math.ceil(totalLength / stitchLength);
  const evenLength = totalLength / numStitches;

  const result: Point[] = [{ ...points[0] }];
  let segIdx = 0;
  let distAlongSeg = 0;
  let distToNext = evenLength;

  for (let i = 1; i <= numStitches; i++) {
    while (segIdx < points.length - 1) {
      const segLen = distance(points[segIdx], points[segIdx + 1]);
      const remaining = segLen - distAlongSeg;

      if (distToNext <= remaining + 1e-9) {
        distAlongSeg += distToNext;
        result.push(pointOnSegment(points[segIdx], points[segIdx + 1], distAlongSeg));
        distToNext = evenLength;
        break;
      }

      distToNext -= remaining;
      segIdx++;
      distAlongSeg = 0;
    }

    if (segIdx >= points.length - 1) {
      result.push({ ...points[points.length - 1] });
      break;
    }
  }

  return result;
}

export function resamplePath(points: Point[], spacing: number): Point[] {
  if (points.length < 2) return points.length === 1 ? [{ ...points[0] }] : [];

  const result: Point[] = [{ ...points[0] }];
  let carry = 0;

  for (let i = 1; i < points.length; i++) {
    const segLen = distance(points[i - 1], points[i]);
    if (segLen < 1e-9) continue;

    let pos = spacing - carry;

    while (pos <= segLen) {
      result.push(pointOnSegment(points[i - 1], points[i], pos));
      pos += spacing;
    }

    carry = segLen - (pos - spacing);
  }

  const last = points[points.length - 1];
  const prev = result[result.length - 1];
  if (distance(prev, last) > 1e-6) {
    result.push({ ...last });
  }

  return result;
}
