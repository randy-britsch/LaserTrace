/**
 * Advanced Stitch Types
 *
 * Digitizers for satin column, bean stitch, and zig-zag stitch.
 * These extend the core running/fill stitches with more realistic patterns.
 */

import type { Point } from './svg-path';
import { distance } from './svg-path';
import { STITCH, JUMP, type Stitch } from './stitch';

// ─── Satin Column Digitizer ─────────────────────────────────────────────────

/**
 * Satin column: stitches that cross back and forth between two rails.
 *
 * For a single polyline, we generate a synthetic second rail by offsetting
 * perpendicular to the path. For paired rails (pre-split), use directly.
 *
 * @param polylines - Array of polylines (paths). If 2 polylines, they're treated
 *                    as left/right rails. If 1, a second rail is synthesized.
 * @param columnWidth - Width of the satin column in mm (used when synthesizing rail)
 * @param zigzagSpacing - Distance along the path between stitch pairs
 * @param underlay - Whether to add a center-run underlay for stability
 */
export function digitizeSatinColumn(
  polylines: Point[][],
  columnWidth: number = 3.0,
  zigzagSpacing: number = 0.4,
  underlay: boolean = true,
): Stitch[] {
  const stitches: Stitch[] = [];

  // Process each path pair or single path
  for (let pi = 0; pi < polylines.length; pi++) {
    const path = polylines[pi];
    if (path.length < 2) continue;

    // Jump between subpaths
    if (stitches.length > 0) {
      stitches.push({ x: path[0].x, y: path[0].y, cmd: JUMP });
    }

    const halfWidth = columnWidth / 2;

    // Generate rail points along the path
    const railLeft: Point[] = [];
    const railRight: Point[] = [];
    const centerPoints: Point[] = [];

    // Walk along the path, generating perpendicular offsets
    for (let i = 0; i < path.length; i++) {
      const p = path[i];

      // Compute tangent direction
      let tx: number, ty: number;
      if (i === 0) {
        tx = path[1].x - path[0].x;
        ty = path[1].y - path[0].y;
      } else if (i === path.length - 1) {
        tx = path[i].x - path[i - 1].x;
        ty = path[i].y - path[i - 1].y;
      } else {
        tx = path[i + 1].x - path[i - 1].x;
        ty = path[i + 1].y - path[i - 1].y;
      }

      const len = Math.sqrt(tx * tx + ty * ty);
      if (len < 0.001) continue;

      // Perpendicular (normal) direction
      const nx = -ty / len;
      const ny = tx / len;

      railLeft.push({ x: p.x + nx * halfWidth, y: p.y + ny * halfWidth });
      railRight.push({ x: p.x - nx * halfWidth, y: p.y - ny * halfWidth });
      centerPoints.push(p);
    }

    if (railLeft.length < 2) continue;

    // Underlay: center-run stitch for stability
    if (underlay) {
      stitches.push({ x: centerPoints[0].x, y: centerPoints[0].y, cmd: STITCH });
      let walked = 0;
      for (let i = 1; i < centerPoints.length; i++) {
        walked += distance(centerPoints[i - 1], centerPoints[i]);
        if (walked >= zigzagSpacing * 2) {
          stitches.push({ x: centerPoints[i].x, y: centerPoints[i].y, cmd: STITCH });
          walked = 0;
        }
      }
      stitches.push({
        x: centerPoints[centerPoints.length - 1].x,
        y: centerPoints[centerPoints.length - 1].y,
        cmd: STITCH,
      });
      // Jump back to start for satin
      stitches.push({ x: railLeft[0].x, y: railLeft[0].y, cmd: JUMP });
    }

    // Satin stitches: zigzag between rails
    const totalLen = computePathLength(centerPoints);
    const numPairs = Math.max(2, Math.round(totalLen / zigzagSpacing));

    for (let i = 0; i <= numPairs; i++) {
      const t = i / numPairs;
      const leftPt = interpolateAlongPath(railLeft, t);
      const rightPt = interpolateAlongPath(railRight, t);

      if (i % 2 === 0) {
        stitches.push({ x: leftPt.x, y: leftPt.y, cmd: STITCH });
        stitches.push({ x: rightPt.x, y: rightPt.y, cmd: STITCH });
      } else {
        stitches.push({ x: rightPt.x, y: rightPt.y, cmd: STITCH });
        stitches.push({ x: leftPt.x, y: leftPt.y, cmd: STITCH });
      }
    }
  }

  return stitches;
}

// ─── Bean Stitch Digitizer ──────────────────────────────────────────────────

/**
 * Bean stitch: each segment is stitched forward, back, forward (triple stitch).
 * Creates a thicker, more visible line. Common for outlines and lettering.
 *
 * @param polylines - Array of polylines
 * @param stitchLength - Distance between stitch anchors in mm
 * @param repeats - Number of forward-back cycles (1 = triple, 2 = quintuple)
 */
export function digitizeBeanStitch(
  polylines: Point[][],
  stitchLength: number = 2.5,
  repeats: number = 1,
): Stitch[] {
  const stitches: Stitch[] = [];
  const len = Math.max(0.5, stitchLength);

  for (let pi = 0; pi < polylines.length; pi++) {
    const pl = polylines[pi];
    if (pl.length < 2) continue;

    if (stitches.length > 0) {
      stitches.push({ x: pl[0].x, y: pl[0].y, cmd: JUMP });
    }

    // First collect anchor points at stitch-length intervals (same as running stitch)
    const anchors: Point[] = [pl[0]];
    let remaining = 0;

    for (let i = 1; i < pl.length; i++) {
      const prev = pl[i - 1];
      const curr = pl[i];
      const segLen = distance(prev, curr);
      if (segLen < 0.001) continue;

      const dx = (curr.x - prev.x) / segLen;
      const dy = (curr.y - prev.y) / segLen;
      let walked = remaining > 0 ? len - remaining : 0;

      if (remaining > 0 && remaining + segLen < len) {
        remaining += segLen;
        continue;
      }

      while (walked <= segLen) {
        if (walked > 0) {
          anchors.push({ x: prev.x + dx * walked, y: prev.y + dy * walked });
        }
        walked += len;
      }
      remaining = segLen - (walked - len);
    }

    // Ensure last point
    const lastPt = pl[pl.length - 1];
    const lastAnchor = anchors[anchors.length - 1];
    if (distance(lastAnchor, lastPt) > 0.1) {
      anchors.push(lastPt);
    }

    // Now produce bean stitch pattern: for each pair, forward-back-forward
    stitches.push({ x: anchors[0].x, y: anchors[0].y, cmd: STITCH });

    for (let i = 1; i < anchors.length; i++) {
      const from = anchors[i - 1];
      const to = anchors[i];

      for (let r = 0; r < repeats; r++) {
        stitches.push({ x: to.x, y: to.y, cmd: STITCH });
        stitches.push({ x: from.x, y: from.y, cmd: STITCH });
      }
      stitches.push({ x: to.x, y: to.y, cmd: STITCH });
    }
  }

  return stitches;
}

// ─── Zig-Zag Stitch Digitizer ──────────────────────────────────────────────

/**
 * Zig-zag stitch: alternates left/right of the path center.
 * Creates a classic zig-zag pattern often used for appliqué edges.
 *
 * @param polylines - Array of polylines
 * @param zigzagWidth - Full width of the zig-zag in mm
 * @param density - Stitches per mm along the path
 */
export function digitizeZigzag(
  polylines: Point[][],
  zigzagWidth: number = 3.0,
  density: number = 5.0,
): Stitch[] {
  const stitches: Stitch[] = [];
  const halfWidth = zigzagWidth / 2;
  const spacing = 1.0 / Math.max(1, density);

  for (let pi = 0; pi < polylines.length; pi++) {
    const pl = polylines[pi];
    if (pl.length < 2) continue;

    if (stitches.length > 0) {
      stitches.push({ x: pl[0].x, y: pl[0].y, cmd: JUMP });
    }

    const totalLen = computePathLength(pl);
    const numStitches = Math.max(4, Math.round(totalLen / spacing));

    for (let i = 0; i <= numStitches; i++) {
      const t = i / numStitches;
      const pt = interpolateAlongPath(pl, t);

      // Get tangent at this point
      const tangent = getTangent(pl, t);
      const nx = -tangent.y;
      const ny = tangent.x;

      // Alternate left/right
      const side = (i % 2 === 0) ? halfWidth : -halfWidth;
      const x = pt.x + nx * side;
      const y = pt.y + ny * side;

      stitches.push({ x, y, cmd: STITCH });
    }
  }

  return stitches;
}

// ─── Path Helpers ───────────────────────────────────────────────────────────

function computePathLength(points: Point[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += distance(points[i - 1], points[i]);
  }
  return len;
}

function interpolateAlongPath(points: Point[], t: number): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1 || t <= 0) return points[0];
  if (t >= 1) return points[points.length - 1];

  const totalLen = computePathLength(points);
  const targetLen = t * totalLen;
  let accumulated = 0;

  for (let i = 1; i < points.length; i++) {
    const segLen = distance(points[i - 1], points[i]);
    if (accumulated + segLen >= targetLen) {
      const segT = (targetLen - accumulated) / segLen;
      return {
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * segT,
        y: points[i - 1].y + (points[i].y - points[i - 1].y) * segT,
      };
    }
    accumulated += segLen;
  }

  return points[points.length - 1];
}

function getTangent(points: Point[], t: number): Point {
  if (points.length < 2) return { x: 1, y: 0 };

  const totalLen = computePathLength(points);
  const targetLen = t * totalLen;
  let accumulated = 0;

  for (let i = 1; i < points.length; i++) {
    const segLen = distance(points[i - 1], points[i]);
    if (accumulated + segLen >= targetLen || i === points.length - 1) {
      const dx = points[i].x - points[i - 1].x;
      const dy = points[i].y - points[i - 1].y;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len < 0.001) return { x: 1, y: 0 };
      return { x: dx / len, y: dy / len };
    }
    accumulated += segLen;
  }

  return { x: 1, y: 0 };
}

export { computePathLength, interpolateAlongPath, getTangent };
