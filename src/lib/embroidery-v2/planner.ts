/**
 * Path planner / IR → StitchPlan bridge (M4).
 *
 * Walks a DesignIR and emits a StitchPlan that is structurally identical
 * to the one produced by the existing `digitize()` pipeline, so all
 * downstream code (DST/PES/JEF/VP3/EXP writers, preview, export UI) works
 * unchanged when the v2 engine is selected.
 *
 * Sequencing strategy:
 *   1. Group regions by `zOrder` (base → mid → detail → highlight). Lower
 *      layers stitch first so later layers can cover their edges.
 *   2. Within each layer, group by `threadId` to minimise color changes.
 *   3. Within each thread group, order regions by nearest-neighbour TSP
 *      heuristic (greedy: each next region is the one whose first stitch
 *      is closest to the current needle position). For small numbers of
 *      regions this is within ~10–20 % of optimal and is O(n²) cheap.
 *   4. For each region, generate its stitch points:
 *        - fill   → optional edge-walk underlay + tatami auto-fill
 *        - satin  → optional center-walk underlay + zig-zag rails
 *        - running → resampled polyline (with bean repeats if requested)
 *      and emit JUMP commands between disconnected runs.
 *   5. Concatenate into per-thread StitchBlocks. Color changes are
 *      implicit in the block boundaries; the existing encoder injects
 *      COLOR_CHANGE commands.
 *
 * What this planner does NOT do (room for future improvement):
 *   - True Eulerian travel-graph routing inside fills (M3-deferred).
 *   - 2-opt or LKH refinement of region ordering.
 *   - Hoop fitting — the existing `fitToHoop` from stitch-pipeline can
 *     wrap our output if the design exceeds the hoop, but the v2 IR is
 *     expected to come in already at the right scale.
 */

import { JUMP, STITCH, TRIM, type Stitch, type StitchBlock, type StitchPlan } from '../processing/stitch-pipeline/types';
import type {
  DesignIR,
  Region,
  Vec2,
  ZOrder,
} from './ir';
import { generateTatamiFill } from './auto-fill';
import { generateEdgeWalkUnderlay } from './underlay';
import { generateRunningStitch, generateSatinColumn } from './stitch-generators';

const Z_PRIORITY: ZOrder[] = ['base', 'mid', 'detail', 'highlight'];

export interface PlannerOptions {
  /**
   * If true, emit edge-walk underlay before each fill region whose params
   * declare one. Defaults to `true`. Disable for fast preview rendering.
   */
  enableUnderlay?: boolean;
  /**
   * Minimum jump distance (mm) below which two stitch runs are joined as
   * a continuous path (no JUMP marker emitted). Helps avoid trim noise.
   * Defaults to `0` (always JUMP between runs).
   */
  joinThresholdMm?: number;
  /**
   * Jump distance (mm) above which the carried thread is trimmed first.
   * Defaults to `5` to avoid visible cross-design travel threads.
   */
  trimThresholdMm?: number;
}

export function planStitchPlan(
  ir: DesignIR,
  opts: PlannerOptions = {},
): StitchPlan {
  const enableUnderlay = opts.enableUnderlay ?? true;
  const joinThreshold = opts.joinThresholdMm ?? 0;
  const trimThreshold = opts.trimThresholdMm ?? 5;

  // ─── 1. Group by (zOrder, threadId). ───────────────────────────────
  const buckets = new Map<string, Region[]>(); // key = `${zIdx}::${threadId}`
  for (const region of ir.regions) {
    if (region.role === 'suppress') continue;
    if (region.role === 'underlay-only') continue; // handled by parent fill
    const zIdx = Z_PRIORITY.indexOf(region.zOrder);
    const key = `${zIdx < 0 ? 99 : zIdx}::${region.threadId}`;
    const arr = buckets.get(key) ?? [];
    arr.push(region);
    buckets.set(key, arr);
  }

  const sortedKeys = Array.from(buckets.keys()).sort((a, b) => {
    const [za, ta] = a.split('::');
    const [zb, tb] = b.split('::');
    if (za !== zb) return parseInt(za, 10) - parseInt(zb, 10);
    return ta.localeCompare(tb);
  });

  // ─── 2. Plan each bucket → StitchBlock. ────────────────────────────
  const blocks: StitchBlock[] = [];
  let cursor: Vec2 = { x: 0, y: 0 };
  const threadById = new Map(ir.threads.map((t) => [t.id, t]));

  for (const key of sortedKeys) {
    const regions = buckets.get(key)!;
    const [, threadId] = key.split('::');
    const thread = threadById.get(threadId);
    const colorHex = rgbToHex(thread?.matchedThread?.rgb ?? thread?.rgb ?? [0, 0, 0]);

    const ordered = nearestNeighbourOrder(regions, cursor);
    const stitches: Stitch[] = [];
    let mergedAny = false;
    for (const region of ordered) {
      const runs = generateRegion(region, enableUnderlay);
      for (const run of runs) {
        if (run.length < 2) continue;
        const start = run[0];
        if (stitches.length === 0) {
          stitches.push({ x: start.x, y: start.y, cmd: JUMP });
        } else {
          const last = stitches[stitches.length - 1];
          const d = Math.hypot(start.x - last.x, start.y - last.y);
          if (d > joinThreshold) {
            if (d > trimThreshold) {
              stitches.push({ x: last.x, y: last.y, cmd: TRIM });
            }
            stitches.push({ x: start.x, y: start.y, cmd: JUMP });
          }
        }
        for (let i = 0; i < run.length; i++) {
          stitches.push({ x: run[i].x, y: run[i].y, cmd: STITCH });
        }
        cursor = run[run.length - 1];
        mergedAny = true;
      }
    }
    if (mergedAny) blocks.push({ stitches, color: colorHex });
  }

  // ─── 3. Assemble plan-level metadata. ──────────────────────────────
  const stitchCount = blocks.reduce((acc, b) => acc + b.stitches.filter((s) => s.cmd === STITCH).length, 0);
  return {
    blocks,
    width: ir.hoop.widthMm,
    height: ir.hoop.heightMm,
    stitchCount,
    colorChanges: Math.max(0, blocks.length - 1),
  };
}

// ─── Per-region generation ────────────────────────────────────────────────

function generateRegion(region: Region, enableUnderlay: boolean): Vec2[][] {
  const runs: Vec2[][] = [];

  if (region.role === 'fill' && region.geometry.kind === 'polygon' && region.params.kind === 'fill') {
    if (enableUnderlay && region.params.fill.underlay?.edgeWalk) {
      const u = generateEdgeWalkUnderlay(region.geometry.polygon, {
        insetMm: region.params.fill.underlay.edgeWalk.insetMm,
        stitchLengthMm: region.params.fill.underlay.edgeWalk.stitchLengthMm,
      });
      if (u.length >= 2) runs.push(u);
    }
    const fillRuns = generateTatamiFill(region.geometry.polygon, region.params.fill);
    for (const run of fillRuns) runs.push(run.points);
  }

  if (region.role === 'satin' && region.geometry.kind === 'rails' && region.params.kind === 'satin') {
    if (enableUnderlay && region.params.satin.underlay?.centerWalk) {
      const center = centerPolylineFromRails(region.geometry.rails.rails);
      const cw = region.params.satin.underlay.centerWalk;
      // Crude underlay: resample at stitchLengthMm and run forward+back per repeat.
      const resampled = resampleByStep(center, cw.stitchLengthMm);
      if (resampled.length >= 2) {
        const path: Vec2[] = [];
        for (let r = 0; r < cw.repeats; r++) {
          const seq = r % 2 === 0 ? resampled : resampled.slice().reverse();
          for (const p of seq) path.push(p);
        }
        runs.push(path);
      }
    }
    const stitches = generateSatinColumn(region.geometry.rails, region.params.satin);
    if (stitches.length >= 2) runs.push(stitches);
  }

  if (region.role === 'running' && region.geometry.kind === 'polyline' && region.params.kind === 'running') {
    const stitches = generateRunningStitch(region.geometry.polyline, region.params.running);
    if (stitches.length >= 2) runs.push(stitches);
  }

  return runs;
}

// ─── Region ordering ──────────────────────────────────────────────────────

/**
 * Greedy nearest-neighbour ordering: at each step pick the region whose
 * "anchor point" (first stitch the generator will emit) is closest to the
 * current needle position. Tie-broken by region id for determinism.
 */
function nearestNeighbourOrder(regions: Region[], start: Vec2): Region[] {
  const remaining = regions.slice();
  const out: Region[] = [];
  let pos = start;
  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const anchor = regionAnchor(remaining[i]);
      const d = Math.hypot(anchor.x - pos.x, anchor.y - pos.y);
      if (d < bestDist || (d === bestDist && remaining[i].id < remaining[bestIdx].id)) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const chosen = remaining.splice(bestIdx, 1)[0];
    out.push(chosen);
    pos = regionEndpoint(chosen);
  }
  return out;
}

function regionAnchor(region: Region): Vec2 {
  if (region.startCommand === 'fixed' && region.startPointMm) return region.startPointMm;
  if (region.geometry.kind === 'polygon') return region.geometry.polygon.outer[0];
  if (region.geometry.kind === 'rails') return region.geometry.rails.rails[0][0];
  return region.geometry.polyline[0];
}

function regionEndpoint(region: Region): Vec2 {
  if (region.endCommand === 'fixed' && region.endPointMm) return region.endPointMm;
  if (region.geometry.kind === 'polygon') {
    const o = region.geometry.polygon.outer;
    return o[o.length - 1];
  }
  if (region.geometry.kind === 'rails') {
    const ra = region.geometry.rails.rails[0];
    return ra[ra.length - 1];
  }
  const pl = region.geometry.polyline;
  return pl[pl.length - 1];
}

// ─── small utilities ──────────────────────────────────────────────────────

function rgbToHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
}

function centerPolylineFromRails(rails: [Vec2[], Vec2[]]): Vec2[] {
  const [a, b] = rails;
  const n = Math.max(a.length, b.length);
  if (n === 0) return [];
  const sampledA = resamplePolylineToCount(a, n);
  const sampledB = resamplePolylineToCount(b, n);
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const pa = sampledA[i];
    const pb = sampledB[i];
    out.push({ x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 });
  }
  return out;
}

function resamplePolylineToCount(line: Vec2[], count: number): Vec2[] {
  if (line.length === 0 || count === 0) return [];
  if (count === 1) return [line[0]];

  const cumulativeLengths = [0];
  let totalLength = 0;
  for (let i = 1; i < line.length; i++) {
    totalLength += Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y);
    cumulativeLengths.push(totalLength);
  }
  if (totalLength <= 1e-12) return Array.from({ length: count }, () => line[0]);

  const sampled: Vec2[] = [];
  let segmentIndex = 1;
  for (let i = 0; i < count; i++) {
    const targetLength = totalLength * i / (count - 1);
    while (segmentIndex < cumulativeLengths.length - 1 && cumulativeLengths[segmentIndex] < targetLength) {
      segmentIndex++;
    }
    const segmentStartLength = cumulativeLengths[segmentIndex - 1];
    const segmentLength = cumulativeLengths[segmentIndex] - segmentStartLength;
    const fraction = segmentLength <= 1e-12 ? 0 : (targetLength - segmentStartLength) / segmentLength;
    const start = line[segmentIndex - 1];
    const end = line[segmentIndex];
    sampled.push({
      x: start.x + (end.x - start.x) * fraction,
      y: start.y + (end.y - start.y) * fraction,
    });
  }
  return sampled;
}

function resampleByStep(line: Vec2[], step: number): Vec2[] {
  if (line.length < 2 || step <= 0) return line.slice();
  const out: Vec2[] = [line[0]];
  let nextStep = step;
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLen < 1e-12) continue;
    while (nextStep <= walked + segLen + 1e-12) {
      const f = (nextStep - walked) / segLen;
      out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
      nextStep += step;
    }
    walked += segLen;
  }
  const last = line[line.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last.x - tail.x, last.y - tail.y) > step * 0.05) {
    out.push(last);
  }
  return out;
}
