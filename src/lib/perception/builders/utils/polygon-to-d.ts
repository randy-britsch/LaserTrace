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

/** Outer ring + holes, each closed; concatenated. */
export function polygonToD(p: PolygonWithHoles): string {
  const outer = ringToD(p.outer);
  const holes = p.holes.map(ringToD).filter((s) => s.length > 0);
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
