/**
 * Satin auto-classification (M2).
 *
 * Identifies fill regions that are actually long, thin strips and should be
 * stitched as satin columns (zig-zag between two rails) rather than tatami
 * fills. Replaces the manual "draw a rectangle, mark it satin" step that
 * Ink/Stitch users do explicitly with `inkstitch:stitch_type=satin_column`.
 *
 * Algorithm:
 *   1. Compute the polygon's oriented bounding box (PCA on the outer ring
 *      gives a robust principal axis — far more meaningful than the
 *      axis-aligned bbox for diagonal strokes).
 *   2. Reject candidates whose holes are non-empty — satin columns are
 *      simply-connected.
 *   3. Apply width / aspect-ratio gates:
 *        - short dimension in [minWidthMm, maxWidthMm]
 *        - aspect ratio = long / short ≥ minAspectRatio
 *        - shape "fills" its OBB reasonably (area / OBB-area ≥ minFillRatio)
 *          — rules out sharp triangles or comma shapes that happen to be
 *          long but are not actually rail-shaped.
 *   4. For accepted candidates, split the outer ring at the two OBB end
 *      caps. The two resulting subpaths are the satin rails.
 *
 * Returns an updated DesignIR with reclassified regions; rejected
 * candidates pass through unchanged.
 */

import type {
  DesignIR,
  PolygonWithHoles,
  Region,
  Vec2,
} from './ir';
import { defaultSatinParams } from './ir';
import { signedArea } from './geometry';

export interface SatinClassifierOptions {
  /** Minimum short-axis width to consider as a satin (mm). Below this the
   *  column is too narrow for a needle to handle reliably. */
  minWidthMm?: number;
  /** Maximum short-axis width (mm). Above this prefer fills. */
  maxWidthMm?: number;
  /** Required long/short ratio. */
  minAspectRatio?: number;
  /** Required area / OBB-area ratio. Filters out triangles + tapered shapes. */
  minFillRatio?: number;
}

const DEFAULTS: Required<SatinClassifierOptions> = {
  minWidthMm: 0.8,
  maxWidthMm: 8.0,
  minAspectRatio: 4.0,
  minFillRatio: 0.55,
};

export interface SatinClassificationStats {
  considered: number;
  reclassified: number;
  rejectedReasons: Record<string, number>;
}

export function classifySatins(
  ir: DesignIR,
  opts: SatinClassifierOptions = {},
): { ir: DesignIR; stats: SatinClassificationStats } {
  const cfg = { ...DEFAULTS, ...opts };
  const stats: SatinClassificationStats = {
    considered: 0,
    reclassified: 0,
    rejectedReasons: {},
  };
  const reject = (reason: string) => {
    stats.rejectedReasons[reason] = (stats.rejectedReasons[reason] ?? 0) + 1;
  };

  const regions: Region[] = ir.regions.map((r) => {
    if (r.role !== 'fill' || r.geometry.kind !== 'polygon') return r;
    stats.considered++;

    const poly = r.geometry.polygon;
    const candidate = classifySatinPolygon(poly, cfg);
    if (!candidate.rails) {
      reject(candidate.rejectedReason ?? 'rail-split-failed');
      return r;
    }

    stats.reclassified++;
    return {
      ...r,
      role: 'satin',
      geometry: { kind: 'rails', rails: { rails: candidate.rails, rungs: [] } },
      params: { kind: 'satin', satin: defaultSatinParams() },
      sourceTag: r.sourceTag ? `${r.sourceTag}+satin-auto` : 'satin-auto',
    } as Region;
  });

  return {
    ir: { ...ir, regions },
    stats,
  };
}

export function classifySatinRing(
  ring: Vec2[],
  opts: SatinClassifierOptions = {},
): [Vec2[], Vec2[]] | null {
  return classifySatinPolygon({ outer: ring, holes: [] }, { ...DEFAULTS, ...opts }).rails;
}

function classifySatinPolygon(
  poly: PolygonWithHoles,
  cfg: Required<SatinClassifierOptions>,
): { rails: [Vec2[], Vec2[]] | null; rejectedReason?: string } {
  if (poly.holes.length > 0) return { rails: null, rejectedReason: 'has-holes' };
  if (poly.outer.length < 4) return { rails: null, rejectedReason: 'too-few-vertices' };

  const obb = orientedBoundingBox(poly.outer);
  if (!obb) return { rails: null, rejectedReason: 'obb-degenerate' };
  if (obb.shortLen < cfg.minWidthMm) return { rails: null, rejectedReason: 'too-narrow' };
  if (obb.shortLen > cfg.maxWidthMm) return { rails: null, rejectedReason: 'too-wide' };

  const aspect = obb.longLen / Math.max(obb.shortLen, 1e-9);
  if (aspect < cfg.minAspectRatio) return { rails: null, rejectedReason: 'aspect-ratio' };

  const polyArea = Math.abs(signedArea(poly.outer));
  const obbArea = obb.longLen * obb.shortLen;
  const fillRatio = polyArea / Math.max(obbArea, 1e-9);
  if (fillRatio < cfg.minFillRatio) return { rails: null, rejectedReason: 'fill-ratio' };

  const rails = extractRailsFromOBB(poly.outer, obb);
  return rails
    ? { rails }
    : { rails: null, rejectedReason: 'rail-split-failed' };
}

// ─── Oriented bounding box via PCA ────────────────────────────────────────

interface OBB {
  /** Centre of the OBB. */
  center: Vec2;
  /** Unit vector along the long axis. */
  longAxis: Vec2;
  /** Unit vector along the short axis (perpendicular to longAxis). */
  shortAxis: Vec2;
  /** Length along the long axis. */
  longLen: number;
  /** Length along the short axis (= column width for a satin). */
  shortLen: number;
  /** Long-axis coordinate of the "min" end cap. */
  uMin: number;
  uMax: number;
  /** Short-axis coordinate range, kept for diagnostics. */
  vMin: number;
  vMax: number;
}

function orientedBoundingBox(ring: Vec2[]): OBB | null {
  const n = ring.length;
  if (n < 3) return null;

  let cx = 0, cy = 0;
  for (const p of ring) {
    cx += p.x;
    cy += p.y;
  }
  cx /= n;
  cy /= n;

  // Covariance matrix.
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of ring) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  sxx /= n;
  syy /= n;
  sxy /= n;

  // Eigenvalues of [[sxx, sxy], [sxy, syy]].
  const trace = sxx + syy;
  const det = sxx * syy - sxy * sxy;
  const disc = Math.max(0, (trace / 2) * (trace / 2) - det);
  const eig1 = trace / 2 + Math.sqrt(disc); // larger
  // The principal eigenvector of the larger eigenvalue:
  let lx: number, ly: number;
  if (Math.abs(sxy) > 1e-12) {
    lx = eig1 - syy;
    ly = sxy;
  } else if (sxx >= syy) {
    lx = 1;
    ly = 0;
  } else {
    lx = 0;
    ly = 1;
  }
  const llen = Math.hypot(lx, ly);
  if (llen < 1e-12) return null;
  lx /= llen;
  ly /= llen;
  const sx = -ly;
  const sy = lx;

  let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
  for (const p of ring) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const u = dx * lx + dy * ly;
    const v = dx * sx + dy * sy;
    if (u < uMin) uMin = u;
    if (u > uMax) uMax = u;
    if (v < vMin) vMin = v;
    if (v > vMax) vMax = v;
  }
  const longLen = uMax - uMin;
  const shortLen = vMax - vMin;
  if (longLen < 1e-9 || shortLen < 1e-9) return null;
  // Make sure "long" really is longer than "short".
  if (longLen < shortLen) {
    return {
      center: { x: cx, y: cy },
      longAxis: { x: sx, y: sy },
      shortAxis: { x: lx, y: ly },
      longLen: shortLen,
      shortLen: longLen,
      uMin: vMin,
      uMax: vMax,
      vMin: uMin,
      vMax: uMax,
    };
  }
  return {
    center: { x: cx, y: cy },
    longAxis: { x: lx, y: ly },
    shortAxis: { x: sx, y: sy },
    longLen,
    shortLen,
    uMin,
    uMax,
    vMin,
    vMax,
  };
}

// ─── Rail extraction ──────────────────────────────────────────────────────

/**
 * Given the outer ring and its OBB, find the two vertices nearest the OBB
 * end caps (long-axis extrema) and split the ring into two arcs at those
 * indices. The arcs are the satin rails.
 */
function extractRailsFromOBB(
  ring: Vec2[],
  obb: OBB,
): [Vec2[], Vec2[]] | null {
  const points: Vec2[] = [];
  for (const point of ring) {
    const previous = points[points.length - 1];
    if (!previous || Math.hypot(point.x - previous.x, point.y - previous.y) > 1e-12) {
      points.push(point);
    }
  }
  if (points.length > 1 && Math.hypot(
    points[0].x - points[points.length - 1].x,
    points[0].y - points[points.length - 1].y,
  ) <= 1e-12) {
    points.pop();
  }

  const n = points.length;
  if (n < 4) return null;

  const u = new Float64Array(n);
  const v = new Float64Array(n);
  let uMin = Infinity;
  let uMax = -Infinity;
  for (let i = 0; i < n; i++) {
    const dx = points[i].x - obb.center.x;
    const dy = points[i].y - obb.center.y;
    u[i] = dx * obb.longAxis.x + dy * obb.longAxis.y;
    v[i] = dx * obb.shortAxis.x + dy * obb.shortAxis.y;
    uMin = Math.min(uMin, u[i]);
    uMax = Math.max(uMax, u[i]);
  }

  const tolerance = Math.max(1, obb.longLen, obb.shortLen) * 1e-8;
  const sideExtremes = (targetU: number): [number, number] | null => {
    let low = -1;
    let high = -1;
    for (let i = 0; i < n; i++) {
      if (Math.abs(u[i] - targetU) > tolerance) continue;
      if (low < 0 || v[i] < v[low]) low = i;
      if (high < 0 || v[i] > v[high]) high = i;
    }
    return low < 0 || high < 0 ? null : [low, high];
  };
  const minSide = sideExtremes(uMin);
  const maxSide = sideExtremes(uMax);
  if (!minSide || !maxSide) return null;

  const walk = (start: number, end: number, direction: 1 | -1): Vec2[] => {
    const path = [points[start]];
    let index = start;
    while (index !== end) {
      index = (index + direction + n) % n;
      path.push(points[index]);
    }
    return path;
  };
  const lateralVariation = (path: Vec2[]): number => {
    let variation = 0;
    for (let i = 1; i < path.length; i++) {
      const previous = path[i - 1];
      const current = path[i];
      const previousV = (previous.x - obb.center.x) * obb.shortAxis.x
        + (previous.y - obb.center.y) * obb.shortAxis.y;
      const currentV = (current.x - obb.center.x) * obb.shortAxis.x
        + (current.y - obb.center.y) * obb.shortAxis.y;
      variation += Math.abs(currentV - previousV);
    }
    return variation;
  };
  const bestBoundaryArc = (start: number, end: number): Vec2[] => {
    const forward = walk(start, end, 1);
    const backward = walk(start, end, -1);
    return lateralVariation(forward) <= lateralVariation(backward) ? forward : backward;
  };

  let railA: Vec2[];
  let railB: Vec2[];
  if (minSide[0] === minSide[1] && maxSide[0] === maxSide[1]) {
    railA = walk(minSide[0], maxSide[0], 1);
    railB = walk(minSide[0], maxSide[0], -1);
  } else {
    railA = bestBoundaryArc(minSide[0], maxSide[0]);
    railB = bestBoundaryArc(minSide[1], maxSide[1]);
  }

  if (railA.length < 2 || railB.length < 2) return null;
  return [railA, railB];
}
