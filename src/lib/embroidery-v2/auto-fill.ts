/**
 * Tatami auto-fill (M3).
 *
 * Generates a dense parallel-row stitch path covering a polygon-with-holes,
 * with row direction at a configurable angle, configurable spacing, and
 * staggered stitch positions to avoid the "tramline" effect that comes
 * from putting stitches along a perfectly perpendicular grid.
 *
 * Algorithm:
 *   1. Rotate the polygon into a frame where grating lines are horizontal.
 *   2. For each row y = y_min + k·rowSpacing, clip a horizontal line
 *      against the polygon (outer + holes) using the even-odd rule on
 *      x-sorted edge intersections. This yields a list of "spans" inside
 *      the polygon.
 *   3. Walk spans in boustrophedon order (alternating direction) so the
 *      travel between rows is just the small horizontal segment from the
 *      end of one row to the start of the next.
 *   4. Within a span, drop stitches at `maxStitchLength` spacing, with a
 *      staggered phase offset based on `staggers` and the row index. The
 *      stagger phase is `(rowIndex mod staggers) * (maxStitchLength /
 *      staggers)` — exactly matching Ink/Stitch's behaviour.
 *   5. Travel between disconnected spans (e.g. across a hole on the same
 *      row) uses the polygon outline; for now we draw a straight line in
 *      the rotated frame and rely on the M4 planner to upgrade these to
 *      underpath routes.
 *   6. Rotate the resulting stitch points back into world coordinates.
 *
 * Limitations vs full Ink/Stitch behaviour (deferred to M4):
 *   - Travel between spans is straight, not graph-routed underpath.
 *   - No fill underlay (edge-walk / zigzag) — handled in M4.
 *   - Pull compensation does not yet buffer the polygon before clipping;
 *     `params.pullCompensationMm` is currently ignored.
 *
 * Output is an array of "runs" — each run is a continuous stitch path the
 * machine can execute without lifting. The planner stitches consecutive
 * runs together with travels.
 */

import type {
  FillParams,
  PolygonWithHoles,
  Ring,
  Vec2,
} from './ir';

export interface FillRun {
  /** Stitch positions in mm, world frame. Consecutive points are one stitch. */
  points: Vec2[];
}

export function generateTatamiFill(
  polygon: PolygonWithHoles,
  params: FillParams,
): FillRun[] {
  if (params.rowSpacing <= 0 || params.maxStitchLength <= 0) return [];
  if (polygon.outer.length < 3) return [];

  // Rotate into a frame where grating rows are horizontal (y = const).
  const cosA = Math.cos(-params.angle);
  const sinA = Math.sin(-params.angle);
  const rot = (p: Vec2): Vec2 => ({
    x: p.x * cosA - p.y * sinA,
    y: p.x * sinA + p.y * cosA,
  });
  const cosI = Math.cos(params.angle);
  const sinI = Math.sin(params.angle);
  const unrot = (p: Vec2): Vec2 => ({
    x: p.x * cosI - p.y * sinI,
    y: p.x * sinI + p.y * cosI,
  });

  const outerR = polygon.outer.map(rot);
  const holesR = polygon.holes.map((h) => h.map(rot));

  // Compute y range.
  let yMin = Infinity, yMax = -Infinity;
  for (const p of outerR) {
    if (p.y < yMin) yMin = p.y;
    if (p.y > yMax) yMax = p.y;
  }
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) return [];

  // Clip each row.
  interface Span {
    rowIndex: number;
    y: number;
    x1: number;
    x2: number;
  }
  const spans: Span[] = [];
  const epsilon = params.rowSpacing * 1e-6;
  const rowCount = Math.max(0, Math.floor((yMax - yMin) / params.rowSpacing));
  for (let k = 0; k <= rowCount; k++) {
    const y = yMin + k * params.rowSpacing;
    if (y <= yMin + epsilon || y >= yMax - epsilon) continue; // skip tangent rows
    const xs = collectXIntersections(y, outerR, holesR);
    // Even-odd pairing.
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const x1 = xs[i];
      const x2 = xs[i + 1];
      if (x2 - x1 > params.maxStitchLength * 0.05) {
        spans.push({ rowIndex: k, y, x1, x2 });
      }
    }
  }
  if (spans.length === 0) return [];

  // Group spans by row index; within a row, sort by x1.
  const byRow = new Map<number, Span[]>();
  for (const s of spans) {
    const arr = byRow.get(s.rowIndex) ?? [];
    arr.push(s);
    byRow.set(s.rowIndex, arr);
  }
  for (const arr of byRow.values()) arr.sort((a, b) => a.x1 - b.x1);

  // Walk rows in order; alternate left-to-right / right-to-left for
  // boustrophedon travel. Multi-span rows (a row that crosses a hole)
  // become multiple short runs joined by a same-row jump.
  const runs: FillRun[] = [];
  const rowIndices = Array.from(byRow.keys()).sort((a, b) => a - b);
  let leftToRight = true;
  let lastEnd: Vec2 | null = null; // in rotated frame

  for (const rIdx of rowIndices) {
    const rowSpans = byRow.get(rIdx)!.slice();
    const orderedSpans = leftToRight ? rowSpans : rowSpans.slice().reverse();

    for (const span of orderedSpans) {
      const startX = leftToRight ? span.x1 : span.x2;
      const endX = leftToRight ? span.x2 : span.x1;

      // Stagger phase: shift the first stitch of the row so successive
      // rows put their needle penetrations at different x positions.
      const phaseStep = params.maxStitchLength / Math.max(1, params.staggers);
      const phase = ((rIdx % params.staggers) + params.staggers) % params.staggers * phaseStep;

      const stitches = stitchSpan(startX, endX, span.y, params.maxStitchLength, phase);
      if (stitches.length < 2) continue;

      // If the previous run ended near this run's start (same row, span
      // crossing hole; or row-to-row transition), keep them as one run so
      // the machine doesn't trim. Otherwise start a new run.
      const startPt = stitches[0];
      if (lastEnd && distSq(lastEnd, startPt) < (params.maxStitchLength * params.maxStitchLength) * 4) {
        // Append to the last run.
        const lastRun = runs[runs.length - 1];
        // Avoid duplicating the joining vertex.
        if (closeTo(lastRun.points[lastRun.points.length - 1], startPt)) {
          for (let i = 1; i < stitches.length; i++) lastRun.points.push(stitches[i]);
        } else {
          for (const s of stitches) lastRun.points.push(s);
        }
      } else {
        runs.push({ points: stitches.slice() });
      }
      lastEnd = stitches[stitches.length - 1];
    }
    leftToRight = !leftToRight;
  }

  // Optional second pass at perpendicular angle for cartoon-density fills.
  let allRuns = runs.map((r) => ({ points: r.points.map(unrot) }));
  if (params.passes > 1) {
    const extraParams: FillParams = {
      ...params,
      passes: 1,
      angle: params.angle + Math.PI / 2,
    };
    const extra = generateTatamiFill(polygon, extraParams);
    allRuns = allRuns.concat(extra);
  }
  return allRuns;
}

// ─── helpers ──────────────────────────────────────────────────────────────

function stitchSpan(
  startX: number,
  endX: number,
  y: number,
  maxStitch: number,
  phase: number,
): Vec2[] {
  const out: Vec2[] = [];
  const dir = Math.sign(endX - startX) || 1;
  const length = Math.abs(endX - startX);
  out.push({ x: startX, y });

  // Walk forward along the row, planting stitches at `maxStitch` spacing
  // from the phase-shifted origin so the first interior stitch lands at
  // a stagger-correct x position.
  let traveled = 0;
  // Distance from startX to the first stagger anchor inside the span.
  // Anchors live at x = startX + dir * (phase + n*maxStitch); pick the
  // first anchor strictly after startX.
  let firstAnchorOffset = phase;
  // If phase is 0, skip to the first multiple of maxStitch.
  if (firstAnchorOffset <= 1e-9) firstAnchorOffset = maxStitch;
  if (firstAnchorOffset > length) {
    out.push({ x: endX, y });
    return out;
  }
  traveled = firstAnchorOffset;
  while (traveled < length - 1e-9) {
    const x = startX + dir * traveled;
    out.push({ x, y });
    traveled += maxStitch;
  }
  // Final endpoint.
  if (out[out.length - 1].x !== endX) {
    out.push({ x: endX, y });
  }
  return out;
}

/**
 * Returns the sorted x-coordinates where the horizontal line y=yLine
 * crosses any edge of the polygon (outer + holes), in the rotated frame.
 *
 * Edge inclusion rule: an edge with endpoints (x1,y1)–(x2,y2) is treated as
 * crossing y=yLine if min(y1,y2) <= yLine < max(y1,y2). This half-open
 * convention prevents double-counting at exact-vertex intersections.
 */
function collectXIntersections(
  yLine: number,
  outer: Ring,
  holes: Ring[],
): number[] {
  const xs: number[] = [];
  pushRingIntersections(yLine, outer, xs);
  for (const h of holes) pushRingIntersections(yLine, h, xs);
  xs.sort((a, b) => a - b);
  return xs;
}

function pushRingIntersections(yLine: number, ring: Ring, out: number[]): void {
  const n = ring.length;
  if (n < 2) return;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = ring[j];
    const b = ring[i];
    const yLo = Math.min(a.y, b.y);
    const yHi = Math.max(a.y, b.y);
    if (yLo === yHi) continue; // horizontal edge: contributes no crossing
    if (yLine < yLo || yLine >= yHi) continue;
    const t = (yLine - a.y) / (b.y - a.y);
    out.push(a.x + t * (b.x - a.x));
  }
}

function distSq(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function closeTo(a: Vec2, b: Vec2, eps = 1e-6): boolean {
  return distSq(a, b) <= eps * eps;
}
