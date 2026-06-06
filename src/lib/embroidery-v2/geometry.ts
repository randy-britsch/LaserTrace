/**
 * Geometry primitives for the v2 IR.
 *
 * Pure functions, no I/O. All inputs and outputs are in millimetres unless
 * a parameter name says otherwise. Rings are arrays of `Vec2`; the closing
 * edge from `ring[n-1] → ring[0]` is implicit.
 */

import type { Ring, Vec2 } from './ir';

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function bbox(ring: Ring): BBox {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of ring) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

export function bboxArea(b: BBox): number {
  return Math.max(0, b.maxX - b.minX) * Math.max(0, b.maxY - b.minY);
}

export function bboxContains(outer: BBox, inner: BBox): boolean {
  return (
    outer.minX <= inner.minX &&
    outer.maxX >= inner.maxX &&
    outer.minY <= inner.minY &&
    outer.maxY >= inner.maxY
  );
}

/**
 * Signed area using the shoelace formula in the form
 *   ½ · Σ (xj + xi) · (yj − yi)   with j = i − 1.
 *
 * Sign convention: positive for clockwise winding in a y-up coordinate
 * system, equivalently positive for counter-clockwise winding in SVG's
 * y-down coordinate system. Since the v2 IR keeps SVG-style coordinates
 * (y-down, mm), "outer ring with positive signed area" means the visually
 * counter-clockwise / standard outer winding.
 */
export function signedArea(ring: Ring): number {
  const n = ring.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    sum += (ring[j].x + ring[i].x) * (ring[j].y - ring[i].y);
  }
  return sum / 2;
}

export function area(ring: Ring): number {
  return Math.abs(signedArea(ring));
}

/**
 * Reverses a ring in place, returning it for chaining.
 */
export function reverseRing(ring: Ring): Ring {
  ring.reverse();
  return ring;
}

/**
 * Force a ring to a target signed-area sign. Useful for normalising outer
 * rings to CCW and holes to CW (in y-up convention).
 */
export function orientRing(ring: Ring, ccw: boolean): Ring {
  const a = signedArea(ring);
  const isCCW = a > 0;
  if (isCCW !== ccw) reverseRing(ring);
  return ring;
}

/**
 * Point-in-polygon via ray casting. Treats the ring as closed; works for
 * any winding. Returns true for points strictly inside; boundary behaviour
 * is unspecified (used only for containment hierarchy where we sample
 * interior points away from the boundary).
 */
export function pointInRing(p: Vec2, ring: Ring): boolean {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i].x, yi = ring[i].y;
    const xj = ring[j].x, yj = ring[j].y;
    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-30) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Pick a representative point that is reliably inside the ring. Strategy:
 * try the centroid; if it falls outside (concave shapes can put the
 * centroid in a hole-equivalent area), walk an interior edge midpoint and
 * step a hair inward along the edge normal until inside.
 */
export function representativePoint(ring: Ring): Vec2 {
  const n = ring.length;
  if (n === 0) return { x: 0, y: 0 };

  let cx = 0, cy = 0;
  for (const p of ring) {
    cx += p.x;
    cy += p.y;
  }
  const centroid: Vec2 = { x: cx / n, y: cy / n };
  if (pointInRing(centroid, ring)) return centroid;

  // Fallback: scan edge midpoints, nudged inward by a small fraction of the
  // bbox diagonal.
  const b = bbox(ring);
  const eps = Math.max(1e-6, Math.hypot(b.maxX - b.minX, b.maxY - b.minY) * 1e-4);
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = ring[j], c = ring[i];
    const mx = (a.x + c.x) / 2;
    const my = (a.y + c.y) / 2;
    // Edge normal (rotated 90°). Try both inward directions.
    const dx = c.x - a.x, dy = c.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const candidates: Vec2[] = [
      { x: mx + nx * eps, y: my + ny * eps },
      { x: mx - nx * eps, y: my - ny * eps },
    ];
    for (const cand of candidates) {
      if (pointInRing(cand, ring)) return cand;
    }
  }
  return centroid; // give up; caller treats as best-effort
}

export function isRingClosed(ring: Vec2[], tolMm = 0.05): boolean {
  if (ring.length < 3) return false;
  const a = ring[0], b = ring[ring.length - 1];
  return Math.hypot(a.x - b.x, a.y - b.y) <= tolMm;
}

/**
 * Drop a trailing point that duplicates the first (some path flatteners
 * emit closed polylines that way; rings should not have an explicit
 * duplicate close-point).
 */
export function dropClosingPoint(ring: Vec2[], tolMm = 0.05): Vec2[] {
  if (ring.length >= 2) {
    const a = ring[0], b = ring[ring.length - 1];
    if (Math.hypot(a.x - b.x, a.y - b.y) <= tolMm) {
      return ring.slice(0, -1);
    }
  }
  return ring;
}
