import type { Point } from '../svg-path';

export function simplifyPath(points: Point[], tolerance: number): Point[] {
  if (points.length <= 2) return points;

  let maxDist = 0;
  let maxIdx = 0;
  const start = points[0];
  const end = points[points.length - 1];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lenSq = dx * dx + dy * dy;

  for (let i = 1; i < points.length - 1; i++) {
    let dist;
    if (lenSq === 0) {
      dist = Math.sqrt((points[i].x - start.x) ** 2 + (points[i].y - start.y) ** 2);
    } else {
      const t = Math.max(0, Math.min(1,
        ((points[i].x - start.x) * dx + (points[i].y - start.y) * dy) / lenSq));
      const projX = start.x + t * dx;
      const projY = start.y + t * dy;
      dist = Math.sqrt((points[i].x - projX) ** 2 + (points[i].y - projY) ** 2);
    }
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }

  if (maxDist > tolerance) {
    const left = simplifyPath(points.slice(0, maxIdx + 1), tolerance);
    const right = simplifyPath(points.slice(maxIdx), tolerance);
    return [...left.slice(0, -1), ...right];
  }
  return [start, end];
}

export function resamplePath(points: Point[], spacing: number): Point[] {
  if (points.length < 2) return points;
  const result: Point[] = [points[0]];
  let accum = 0;

  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    accum += Math.sqrt(dx * dx + dy * dy);
    if (accum >= spacing) {
      result.push(points[i]);
      accum = 0;
    }
  }

  // Value equality instead of reference equality to avoid duplicate last point
  const last = points[points.length - 1];
  const tail = result[result.length - 1];
  if (result.length < 2 || tail.x !== last.x || tail.y !== last.y) {
    result.push(last);
  }
  return result;
}
