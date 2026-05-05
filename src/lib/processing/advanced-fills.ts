/**
 * Advanced Fill Stitches
 *
 * Contour fill, circular fill, and meander fill algorithms.
 * These extend the basic scanline fill with more sophisticated patterns.
 */

import type { Point } from './svg-path';
import { distance, pointsEqual } from './svg-path';
import { STITCH, JUMP, type Stitch } from './stitch';

// ─── Contour Fill ───────────────────────────────────────────────────────────

/**
 * Contour fill: stitches follow the shape contour, spiraling inward.
 * Creates a more organic look than scanline fill.
 *
 * @param polygon - Closed polygon points
 * @param rowSpacing - Distance between contour rows (mm)
 * @param stitchLength - Maximum stitch length (mm)
 */
export function contourFill(
  polygon: Point[],
  rowSpacing: number = 0.25,
  stitchLength: number = 3.0,
): Stitch[] {
  const stitches: Stitch[] = [];
  if (polygon.length < 3) return stitches;

  // Ensure closed
  const closed = [...polygon];
  if (!pointsEqual(closed[0], closed[closed.length - 1])) {
    closed.push(closed[0]);
  }

  // Generate inward offsets of the polygon
  let currentRing = closed;
  let ringCount = 0;
  const maxRings = 200;

  while (ringCount < maxRings) {
    const ring = offsetPolygon(currentRing, -rowSpacing);
    if (ring.length < 3) break;

    // Stitch along this contour ring
    if (stitches.length > 0) {
      stitches.push({ x: ring[0].x, y: ring[0].y, cmd: JUMP });
    }

    let walked = 0;
    stitches.push({ x: ring[0].x, y: ring[0].y, cmd: STITCH });

    for (let i = 1; i < ring.length; i++) {
      const segLen = distance(ring[i - 1], ring[i]);
      walked += segLen;

      if (walked >= stitchLength) {
        stitches.push({ x: ring[i].x, y: ring[i].y, cmd: STITCH });
        walked = 0;
      }
    }

    // Close back to start
    const last = ring[ring.length - 1];
    if (distance(last, ring[0]) > 0.1) {
      stitches.push({ x: ring[0].x, y: ring[0].y, cmd: STITCH });
    }

    currentRing = ring;
    ringCount++;
  }

  return stitches;
}

// ─── Circular Fill ──────────────────────────────────────────────────────────

/**
 * Circular fill: concentric circles radiating from the centroid.
 * Stitches follow circular paths, clipped to the polygon boundary.
 *
 * @param polygon - Closed polygon points
 * @param rowSpacing - Distance between circles (mm)
 * @param stitchLength - Arc length between stitches (mm)
 */
export function circularFill(
  polygon: Point[],
  rowSpacing: number = 0.25,
  stitchLength: number = 3.0,
): Stitch[] {
  const stitches: Stitch[] = [];
  if (polygon.length < 3) return stitches;

  const closed = [...polygon];
  if (!pointsEqual(closed[0], closed[closed.length - 1])) {
    closed.push(closed[0]);
  }

  // Find centroid
  const cx = closed.reduce((s, p) => s + p.x, 0) / (closed.length - 1);
  const cy = closed.reduce((s, p) => s + p.y, 0) / (closed.length - 1);

  // Find max radius
  let maxR = 0;
  for (const p of closed) {
    const r = distance(p, { x: cx, y: cy });
    if (r > maxR) maxR = r;
  }

  // Generate concentric circles
  for (let r = rowSpacing; r <= maxR; r += rowSpacing) {
    const circumference = 2 * Math.PI * r;
    const numSegments = Math.max(8, Math.round(circumference / stitchLength));
    const circlePoints: Point[] = [];

    for (let i = 0; i <= numSegments; i++) {
      const angle = (i / numSegments) * 2 * Math.PI;
      const x = cx + r * Math.cos(angle);
      const y = cy + r * Math.sin(angle);
      circlePoints.push({ x, y });
    }

    // Clip circle to polygon — only stitch segments inside the polygon
    let inside = false;
    let segStart: Point | null = null;

    for (const pt of circlePoints) {
      const isInside = pointInPolygon(pt, closed);

      if (isInside && !inside) {
        // Entering polygon
        segStart = pt;
        if (stitches.length > 0) {
          stitches.push({ x: pt.x, y: pt.y, cmd: JUMP });
        }
        stitches.push({ x: pt.x, y: pt.y, cmd: STITCH });
      } else if (isInside && inside) {
        // Still inside — add stitch
        stitches.push({ x: pt.x, y: pt.y, cmd: STITCH });
      }
      // else: exiting or still outside — do nothing

      inside = isInside;
    }
  }

  return stitches;
}

// ─── Meander Fill ───────────────────────────────────────────────────────────

/**
 * Meander fill: space-filling curve that wanders within the polygon.
 * Creates a stippled/organic texture.
 *
 * Uses a Hilbert-curve-inspired approach: subdivide the bounding box
 * into a grid, walk through grid cells in a space-filling order,
 * and only stitch when inside the polygon.
 *
 * @param polygon - Closed polygon points
 * @param density - Approximate spacing between meander rows (mm)
 * @param stitchLength - Maximum stitch length (mm)
 */
export function meanderFill(
  polygon: Point[],
  density: number = 0.8,
  stitchLength: number = 3.0,
): Stitch[] {
  const stitches: Stitch[] = [];
  if (polygon.length < 3) return stitches;

  const closed = [...polygon];
  if (!pointsEqual(closed[0], closed[closed.length - 1])) {
    closed.push(closed[0]);
  }

  // Bounding box
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of closed) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  const width = maxX - minX;
  const height = maxY - minY;
  if (width < 0.1 || height < 0.1) return stitches;

  // Determine grid resolution from density
  const cellSize = density;
  const cols = Math.max(2, Math.ceil(width / cellSize));
  const rows = Math.max(2, Math.ceil(height / cellSize));
  const stepX = width / cols;
  const stepY = height / rows;

  // Walk through grid in a boustrophedon (serpentine) pattern
  let isInside = false;

  for (let row = 0; row < rows; row++) {
    const y = minY + (row + 0.5) * stepY;
    const forward = row % 2 === 0;

    for (let ci = 0; ci < cols; ci++) {
      const col = forward ? ci : (cols - 1 - ci);
      const x = minX + (col + 0.5) * stepX;
      const pt: Point = { x, y };

      if (pointInPolygon(pt, closed)) {
        if (!isInside) {
          // Start a new stitch segment
          if (stitches.length > 0) {
            stitches.push({ x: pt.x, y: pt.y, cmd: JUMP });
          }
          isInside = true;
        }

        // Add slight randomized offset for organic look
        const jitterX = (pseudoRandom(x * 100 + y * 37) - 0.5) * cellSize * 0.3;
        const jitterY = (pseudoRandom(y * 100 + x * 37) - 0.5) * cellSize * 0.3;

        stitches.push({
          x: pt.x + jitterX,
          y: pt.y + jitterY,
          cmd: STITCH,
        });
      } else {
        isInside = false;
      }
    }
  }

  return stitches;
}

// ─── Polygon Utilities ──────────────────────────────────────────────────────

/**
 * Ray-casting point-in-polygon test.
 */
function pointInPolygon(pt: Point, polygon: Point[]): boolean {
  let inside = false;
  const n = polygon.length;

  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i].x, yi = polygon[i].y;
    const xj = polygon[j].x, yj = polygon[j].y;

    if ((yi > pt.y) !== (yj > pt.y) &&
        pt.x < (xj - xi) * (pt.y - yi) / (yj - yi) + xi) {
      inside = !inside;
    }
  }

  return inside;
}

/**
 * Simple polygon inward offset using vertex normals.
 * Returns the offset polygon, or empty if collapsed.
 */
function offsetPolygon(polygon: Point[], offset: number): Point[] {
  if (polygon.length < 3) return [];

  // Remove closing duplicate if present
  const pts = [...polygon];
  if (pts.length > 1 && pointsEqual(pts[0], pts[pts.length - 1])) {
    pts.pop();
  }
  if (pts.length < 3) return [];

  const n = pts.length;
  const result: Point[] = [];

  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];

    // Edge vectors
    const e1x = curr.x - prev.x;
    const e1y = curr.y - prev.y;
    const e2x = next.x - curr.x;
    const e2y = next.y - curr.y;

    // Normals (pointing inward for CW polygon, outward for CCW)
    const len1 = Math.sqrt(e1x * e1x + e1y * e1y);
    const len2 = Math.sqrt(e2x * e2x + e2y * e2y);
    if (len1 < 0.001 || len2 < 0.001) continue;

    const n1x = -e1y / len1;
    const n1y = e1x / len1;
    const n2x = -e2y / len2;
    const n2y = e2x / len2;

    // Average normal
    let nx = n1x + n2x;
    let ny = n1y + n2y;
    const nLen = Math.sqrt(nx * nx + ny * ny);
    if (nLen < 0.001) continue;
    nx /= nLen;
    ny /= nLen;

    // Scale factor to maintain offset distance at the vertex
    const dot = n1x * nx + n1y * ny;
    const scale = dot > 0.1 ? offset / dot : offset;
    // Limit miter to prevent spikes
    const clampedScale = Math.min(Math.abs(scale), Math.abs(offset) * 3) * Math.sign(scale);

    result.push({
      x: curr.x + nx * clampedScale,
      y: curr.y + ny * clampedScale,
    });
  }

  if (result.length < 3) return [];

  // Close polygon
  result.push(result[0]);

  // Validate: check if any self-intersections collapsed the polygon
  const area = polygonArea(result);
  if (Math.abs(area) < 0.01) return [];

  return result;
}

function polygonArea(pts: Point[]): number {
  let area = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    area += pts[i].x * pts[i + 1].y - pts[i + 1].x * pts[i].y;
  }
  return area / 2;
}

/**
 * Deterministic pseudo-random for jitter (no crypto needed, just visual variance).
 */
function pseudoRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export { pointInPolygon, offsetPolygon };
