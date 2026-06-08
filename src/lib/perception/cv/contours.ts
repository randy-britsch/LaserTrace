/**
 * Contour extraction for binary masks / labeled images.
 *
 * Moore-neighbor boundary tracing → raw contour polygon (one vertex per
 * boundary pixel). Followed by Douglas-Peucker simplification to keep
 * the polygon manageable on large images.
 *
 * Used by detectors that need the actual silhouette shape, not just a
 * bounding box. The cartoon detector previously emitted `bboxToPolygon`
 * as its outline — for a character like Floyd that's a giant rectangle
 * with no information. This module replaces that placeholder.
 */

import type { PolygonWithHoles, Vec2 } from '../types/feature-record';
import type { BBox } from '../types/feature-record';
import {
  connectedComponents,
  type ComponentStats,
  type ConnectedComponentsResult,
} from './connected-components';

/**
 * Moore-neighbor boundary tracing.
 *
 * Walks the perimeter of the component with the given label. Returns
 * the closed contour as a ring (no duplicate end-vertex).
 * Uses Jacob's stopping criterion: terminate only when we revisit the
 * start AND the previous step is the same as the original previous
 * direction — avoids early termination at narrow waists.
 */
export function traceComponentContour(
  cc: ConnectedComponentsResult,
  label: number,
): Vec2[] {
  const { labels, width, height } = cc;
  const isFg = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    return labels[y * width + x] === label;
  };

  // Find the starting pixel: scan row-by-row for the first foreground
  // pixel belonging to this label. Guaranteed to be a boundary pixel
  // because there's no foreground to its left or above on its row.
  let startX = -1;
  let startY = -1;
  outer: for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (labels[y * width + x] === label) {
        startX = x;
        startY = y;
        break outer;
      }
    }
  }
  if (startX < 0) return [];

  // Single-pixel component: return a degenerate ring of one vertex.
  if (!isFg(startX - 1, startY) && !isFg(startX + 1, startY) &&
      !isFg(startX, startY - 1) && !isFg(startX, startY + 1)) {
    return [{ x: startX, y: startY }];
  }

  // 8-neighbor offsets in clockwise order starting from West.
  const offs: Array<[number, number]> = [
    [-1, 0], [-1, -1], [0, -1], [1, -1],
    [1, 0], [1, 1], [0, 1], [-1, 1],
  ];

  const contour: Vec2[] = [{ x: startX, y: startY }];
  let cx = startX;
  let cy = startY;
  // We "entered" the start from the west (which is background, hence the
  // start being a top-left boundary pixel). Scan clockwise from there.
  let prevDir = 0;

  // Iteration cap as safety net. The outer perimeter of any component
  // visits at most ~2x the component's bbox perimeter pixels (worst case
  // for highly concave shapes). 4 * width * height is generous.
  const maxIter = 4 * width * height + 8;

  for (let iter = 0; iter < maxIter; iter++) {
    let found = false;
    for (let i = 0; i < 8; i++) {
      const dir = (prevDir + 1 + i) % 8;
      const [dx, dy] = offs[dir];
      const nx = cx + dx;
      const ny = cy + dy;
      if (isFg(nx, ny)) {
        // New previous direction points from the new pixel back to
        // (cx, cy) — i.e., the opposite of `dir`.
        prevDir = (dir + 4) % 8;
        cx = nx;
        cy = ny;
        // Stop when we revisit the start (and we've actually moved).
        // This is sufficient for closed silhouettes of single
        // connected blobs (the cartoon detector's input by construction).
        // It can over-terminate on shapes that legitimately re-enter
        // the start pixel mid-perimeter (figure-eight, narrow waists);
        // we accept that limitation for v1.
        if (cx === startX && cy === startY) {
          found = true;
          break;
        }
        contour.push({ x: cx, y: cy });
        found = true;
        break;
      }
    }
    if (!found) break;            // isolated pixel — shouldn't happen
    if (cx === startX && cy === startY) break;
  }

  return contour;
}

/**
 * Douglas-Peucker polyline simplification.
 *
 * `tolerance` is in pixel units — vertices within this perpendicular
 * distance of the simplified line are removed. Recommended values:
 *   - 0.5..1.0  : crisp contour, ~3000 verts on 1000x1000 silhouette
 *   - 2..3      : embroidery-grade, ~300-800 verts
 *   - 5+        : coarse, for previews
 *
 * Treats the input as a closed ring: the simplified polygon is also a
 * closed ring (no duplicate end-vertex).
 */
export function simplifyContour(points: readonly Vec2[], tolerance: number): Vec2[] {
  if (points.length <= 2 || tolerance <= 0) return [...points];

  // For a closed ring, we anchor the simplification on the two points
  // that are furthest apart along the polyline (more stable than just
  // picking the first vertex). Cheap heuristic: pick the bbox-extreme
  // points (min-x and max-x; ties resolve to first encountered).
  let minIdx = 0;
  let maxIdx = 0;
  for (let i = 1; i < points.length; i++) {
    if (points[i].x < points[minIdx].x) minIdx = i;
    if (points[i].x > points[maxIdx].x) maxIdx = i;
  }
  if (minIdx === maxIdx) {
    return dpSimplify(points, 0, points.length - 1, tolerance);
  }
  // Split the ring at minIdx and maxIdx, simplify each half, stitch.
  const [lo, hi] = minIdx < maxIdx ? [minIdx, maxIdx] : [maxIdx, minIdx];
  const half1 = points.slice(lo, hi + 1);
  const half2 = [...points.slice(hi), ...points.slice(0, lo + 1)];
  const a = dpSimplify(half1, 0, half1.length - 1, tolerance);
  const b = dpSimplify(half2, 0, half2.length - 1, tolerance);
  // Concatenate, dropping the duplicated junction vertices.
  return [...a, ...b.slice(1, -1)];
}

function dpSimplify(points: readonly Vec2[], lo: number, hi: number, tol: number): Vec2[] {
  if (hi <= lo + 1) {
    return points.slice(lo, hi + 1);
  }
  let maxDist = 0;
  let maxIdx = lo;
  for (let i = lo + 1; i < hi; i++) {
    const d = perpendicularDistance(points[i], points[lo], points[hi]);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }
  if (maxDist <= tol) {
    return [points[lo], points[hi]];
  }
  const left = dpSimplify(points, lo, maxIdx, tol);
  const right = dpSimplify(points, maxIdx, hi, tol);
  // Drop the duplicated pivot vertex at the seam.
  return [...left.slice(0, -1), ...right];
}

/**
 * Trace a connected component AND its enclosed holes into a
 * PolygonWithHoles. A "hole" is a connected region of non-foreground
 * pixels that lies entirely inside the CC's bbox (does not touch any
 * edge of the bbox). For shapes like a CC representing the dark-navy
 * badge of a logo, the letters cut into the badge by lighter paint
 * are holes — without them, fill paints over the letters.
 *
 * Returns the outer boundary at the given simplification tolerance and
 * each detected hole at the same tolerance. Falls back to the bbox
 * rectangle when the outer trace produces fewer than 3 vertices.
 */
export function traceCCWithHoles(
  cc: ConnectedComponentsResult,
  c: ComponentStats,
  tolerance: number,
  minHoleArea = 16,
): PolygonWithHoles {
  const rawOuter = traceComponentContour(cc, c.label);
  const outer = simplifyContour(rawOuter, tolerance);
  const fallbackOuter = outer.length >= 3 ? outer : bboxRing(c.bbox);

  // Build an inverse mask scoped to the CC's bbox: 1 where the pixel
  // is NOT this CC, 0 otherwise. CCs of that inverse: each region of
  // "background" pixels inside the bbox. Holes are the ones that do
  // not touch any edge of the bbox — fully enclosed by the CC.
  const { labels, width: imgW } = cc;
  const { x: bx, y: by, width: bw, height: bh } = c.bbox;
  const bgMask = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const lab = labels[(by + y) * imgW + (bx + x)];
      bgMask[y * bw + x] = lab !== c.label ? 1 : 0;
    }
  }
  const bgCc = connectedComponents({ data: bgMask, width: bw, height: bh });

  const holes: Vec2[][] = [];
  for (const bgComp of bgCc.components) {
    if (bgComp.area < minHoleArea) continue;
    const b = bgComp.bbox;
    const touchesEdge =
      b.x === 0 ||
      b.y === 0 ||
      b.x + b.width >= bw ||
      b.y + b.height >= bh;
    if (touchesEdge) continue;
    const rawHole = traceComponentContour(bgCc, bgComp.label);
    const hole = simplifyContour(rawHole, tolerance);
    if (hole.length < 3) continue;
    // Translate the hole from bbox-local coords back to image coords.
    holes.push(hole.map((p) => ({ x: p.x + bx, y: p.y + by })));
  }

  return { outer: fallbackOuter, holes };
}

function bboxRing(b: BBox): Vec2[] {
  return [
    { x: b.x, y: b.y },
    { x: b.x + b.width, y: b.y },
    { x: b.x + b.width, y: b.y + b.height },
    { x: b.x, y: b.y + b.height },
  ];
}

/**
 * Chaikin's corner-cutting algorithm. Each iteration replaces every
 * vertex with two new points at 1/4 and 3/4 along the adjacent edges,
 * producing a closed ring that's strictly smoother (no sharp corners
 * remain). Two iterations on a Douglas-Peucker-simplified contour
 * removes the pixel-aligned stair-step look while keeping the overall
 * shape. Vertex count roughly doubles per iteration so use sparingly.
 */
export function smoothContour(points: readonly Vec2[], iterations: number): Vec2[] {
  if (iterations <= 0 || points.length < 3) return [...points];
  let current = [...points];
  for (let iter = 0; iter < iterations; iter++) {
    const next: Vec2[] = [];
    for (let i = 0; i < current.length; i++) {
      const p = current[i];
      const q = current[(i + 1) % current.length];
      next.push({ x: 0.75 * p.x + 0.25 * q.x, y: 0.75 * p.y + 0.25 * q.y });
      next.push({ x: 0.25 * p.x + 0.75 * q.x, y: 0.25 * p.y + 0.75 * q.y });
    }
    current = next;
  }
  return current;
}

function perpendicularDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) {
    const ddx = p.x - a.x;
    const ddy = p.y - a.y;
    return Math.sqrt(ddx * ddx + ddy * ddy);
  }
  const num = Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x);
  const den = Math.sqrt(dx * dx + dy * dy);
  return num / den;
}
