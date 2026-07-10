import type { Point } from './polygon';

export function rotatePoint(
  point: Point,
  center: Point,
  angleDeg: number,
): Point {
  const radians = (angleDeg * Math.PI) / 180;
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

export function rotateRing(
  ring: Point[],
  center: Point,
  angleDeg: number,
): Point[] {
  return ring.map((point) => rotatePoint(point, center, angleDeg));
}

export function rotateRings(
  rings: Point[][],
  center: Point,
  angleDeg: number,
): Point[][] {
  return rings.map((ring) => rotateRing(ring, center, angleDeg));
}
