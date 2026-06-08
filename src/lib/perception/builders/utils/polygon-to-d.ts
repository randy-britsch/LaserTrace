/**
 * Convert FeatureRecord geometry primitives into SVG path "d" attribute
 * strings. All coordinates are emitted in the geometry's source space
 * (pixel coordinates from FeatureRecord); the SVG viewBox handles
 * mapping to user-space.
 */

import type { PolygonWithHoles, Ring, Circle } from '../../types/feature-record';

function fmt(n: number): string {
  return Number(n.toFixed(2)).toString();
}

/** "M x0,y0 L x1,y1 L x2,y2 Z" — empty string for an empty ring. */
export function ringToD(ring: Ring): string {
  if (ring.length === 0) return '';
  const parts: string[] = [`M${fmt(ring[0].x)},${fmt(ring[0].y)}`];
  for (let i = 1; i < ring.length; i++) {
    parts.push(`L${fmt(ring[i].x)},${fmt(ring[i].y)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

/**
 * Emit a closed ring as a sequence of cubic Bezier curves passing
 * through every point (Catmull-Rom to cubic-Bezier conversion). The
 * browser renders these as TRUE mathematical curves, anti-aliased at
 * any zoom — no pixel-aligned line-segment artifacts possible. Use
 * when the source polygon's vertices follow a curved feature
 * (silhouettes, color region outlines) and you want a smooth render.
 *
 * Tension 0.5 (Centripetal Catmull-Rom default) gives natural curves
 * that hug the points without overshooting. Lower tensions = tighter
 * to the polygon (less smooth); higher = more rounded.
 */
export function ringToBezierD(ring: Ring, tension = 0.5): string {
  if (ring.length === 0) return '';
  if (ring.length < 3) return ringToD(ring);
  const n = ring.length;
  const parts: string[] = [`M${fmt(ring[0].x)},${fmt(ring[0].y)}`];
  const t6 = (1 - tension) / 6;
  for (let i = 0; i < n; i++) {
    const p0 = ring[(i - 1 + n) % n];
    const p1 = ring[i];
    const p2 = ring[(i + 1) % n];
    const p3 = ring[(i + 2) % n];
    const c1x = p1.x + (p2.x - p0.x) * t6;
    const c1y = p1.y + (p2.y - p0.y) * t6;
    const c2x = p2.x - (p3.x - p1.x) * t6;
    const c2y = p2.y - (p3.y - p1.y) * t6;
    parts.push(`C${fmt(c1x)},${fmt(c1y)} ${fmt(c2x)},${fmt(c2y)} ${fmt(p2.x)},${fmt(p2.y)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

/** Outer ring + holes, each closed; concatenated. */
export function polygonToD(p: PolygonWithHoles): string {
  const outer = ringToD(p.outer);
  const holes = p.holes.map(ringToD).filter((s) => s.length > 0);
  return holes.length > 0 ? `${outer} ${holes.join(' ')}` : outer;
}

/** Outer ring + holes emitted as smooth cubic Bezier curves. */
export function polygonToBezierD(p: PolygonWithHoles, tension = 0.5): string {
  const outer = ringToBezierD(p.outer, tension);
  const holes = p.holes.map((h) => ringToBezierD(h, tension)).filter((s) => s.length > 0);
  return holes.length > 0 ? `${outer} ${holes.join(' ')}` : outer;
}

/**
 * Two-arc approximation of a circle as an SVG path. Used because the
 * existing flat-regex stitch-pipeline parser only sees <path d="...">,
 * not <circle>.
 */
export function circleToD(c: Circle): string {
  const { cx, cy, r } = c;
  return (
    `M${fmt(cx - r)},${fmt(cy)} ` +
    `a${fmt(r)},${fmt(r)} 0 1 0 ${fmt(2 * r)},0 ` +
    `a${fmt(r)},${fmt(r)} 0 1 0 ${fmt(-2 * r)},0 Z`
  );
}
