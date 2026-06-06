/**
 * Edge-walk underlay (M4).
 *
 * A single ring of running stitches placed slightly inside the polygon
 * boundary, providing a stable foundation that subsequent fill or satin
 * top-stitching anchors into. Without underlay, fills tend to drag the
 * fabric inward and produce visible edge gaps along the polygon outline.
 *
 * Algorithm:
 *   1. Offset the outer ring inward by `insetMm`. Holes are NOT walked —
 *      they don't need outline reinforcement (their fill row endpoints
 *      come right up to the hole edge).
 *   2. Resample the offset ring at `stitchLengthMm` spacing.
 *
 * The offset is implemented as a per-vertex inward-bisector shift, which is
 * fast and adequate for the smooth, simplified outlines we get from the
 * vectorize stage. It does not handle self-intersection caused by tight
 * concavities; for now we accept the resulting overlap (it's hidden under
 * the top fill and harmless on fabric). A clipper-based offset can replace
 * this if real-world designs trip over the limitation.
 */

import type { PolygonWithHoles, Vec2 } from './ir';
import { signedArea } from './geometry';

export interface EdgeWalkUnderlayOptions {
  insetMm: number;
  stitchLengthMm: number;
}

export function generateEdgeWalkUnderlay(
  polygon: PolygonWithHoles,
  opts: EdgeWalkUnderlayOptions,
): Vec2[] {
  if (polygon.outer.length < 3) return [];
  if (opts.insetMm <= 0 || opts.stitchLengthMm <= 0) return [];

  const inwardSign = signedArea(polygon.outer) > 0 ? -1 : 1; // see geometry.ts sign convention
  const offset = offsetRing(polygon.outer, opts.insetMm * inwardSign);
  if (offset.length < 3) return [];

  // Close the ring for stitch resampling, then resample.
  const closed = [...offset, offset[0]];
  const stitches = resamplePolyline(closed, opts.stitchLengthMm);
  return stitches;
}

/**
 * Offset every vertex of `ring` by `dist` along its inward angle bisector.
 * Positive `dist` shifts in the direction perpendicular to the edge tangent,
 * rotated 90° CCW; sign of `dist` decides whether that means inside or
 * outside relative to the ring's winding.
 */
function offsetRing(ring: Vec2[], dist: number): Vec2[] {
  const n = ring.length;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = ring[(i - 1 + n) % n];
    const curr = ring[i];
    const next = ring[(i + 1) % n];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;

    const l1 = Math.hypot(v1x, v1y) || 1;
    const l2 = Math.hypot(v2x, v2y) || 1;

    // Normals (CCW perpendicular to each edge tangent).
    const n1x = -v1y / l1;
    const n1y = v1x / l1;
    const n2x = -v2y / l2;
    const n2y = v2x / l2;

    // Average normal — approximation of the angle bisector. For convex
    // angles this is precise; for concave ones it's slightly off but the
    // running stitch is forgiving.
    let bx = n1x + n2x;
    let by = n1y + n2y;
    const bl = Math.hypot(bx, by);
    if (bl < 1e-9) {
      bx = n1x;
      by = n1y;
    } else {
      bx /= bl;
      by /= bl;
    }
    // Miter-clamp: cap the offset distance so sharp corners don't shoot
    // far away from the original outline.
    const cosHalfAngle = Math.max(0.1, (n1x * n2x + n1y * n2y + 1) / 2);
    const miter = dist / Math.max(0.3, Math.sqrt(cosHalfAngle));
    out.push({ x: curr.x + bx * miter, y: curr.y + by * miter });
  }
  return out;
}

/**
 * Resample a polyline (array of vertices forming connected segments) at
 * approximately uniform `stepMm` spacing along its length. The first and
 * last vertices are always preserved.
 */
function resamplePolyline(line: Vec2[], stepMm: number): Vec2[] {
  if (line.length < 2 || stepMm <= 0) return line.slice();
  const out: Vec2[] = [line[0]];
  let nextStep = stepMm;
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLen < 1e-12) continue;
    while (nextStep <= walked + segLen + 1e-12) {
      const f = (nextStep - walked) / segLen;
      out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
      nextStep += stepMm;
    }
    walked += segLen;
  }
  const last = line[line.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last.x - tail.x, last.y - tail.y) > stepMm * 0.05) {
    out.push(last);
  }
  return out;
}
