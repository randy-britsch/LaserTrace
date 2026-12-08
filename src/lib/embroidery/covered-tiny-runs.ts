import { JUMP, STITCH, TRIM, type Stitch, type StitchBlock, type StitchPlan } from '../processing/stitch';

const MAX_RUN_STITCHES = 20;
const MAX_RUN_SPAN_MM = 1.5;
const COVER_DISTANCE_MM = 0.2;
const CELL_MM = COVER_DISTANCE_MM;

interface CoveredPoint { x: number; y: number; color: string }
interface Run { travel: Stitch[]; stitches: Stitch[] }

function splitRuns(stitches: readonly Stitch[]): Run[] {
  const runs: Run[] = [];
  let travel: Stitch[] = [];
  let sewn: Stitch[] = [];
  for (const stitch of stitches) {
    if (stitch.cmd === STITCH) {
      sewn.push(stitch);
    } else {
      if (sewn.length > 0) {
        runs.push({ travel, stitches: sewn });
        travel = [];
        sewn = [];
      }
      travel.push(stitch);
    }
  }
  if (sewn.length > 0) runs.push({ travel, stitches: sewn });
  return runs;
}

function trailingCommands(stitches: readonly Stitch[]): Stitch[] {
  const lastSewn = stitches.findLastIndex(stitch => stitch.cmd === STITCH);
  return lastSewn < 0 ? stitches.slice() : stitches.slice(lastSewn + 1);
}

function key(x: number, y: number): string {
  return `${x},${y}`;
}

/**
 * Remove only compact, isolated sewing runs that a later color will sew over.
 * All needle positions must be within a thread-width of later stitches; this
 * deliberately leaves exposed outlines, dots, and counter edges intact.
 */
export function removeCoveredTinyRuns(plan: StitchPlan, trimGapMm = 3): StitchPlan {
  const covered = new Map<string, CoveredPoint[]>();
  const blocks: StitchBlock[] = Array(plan.blocks.length);
  let changed = false;

  const isCovered = (stitch: Stitch, color: string): boolean => {
    const cx = Math.floor(stitch.x / CELL_MM);
    const cy = Math.floor(stitch.y / CELL_MM);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const point of covered.get(key(cx + dx, cy + dy)) ?? []) {
          if (point.color !== color
            && Math.hypot(point.x - stitch.x, point.y - stitch.y) <= COVER_DISTANCE_MM) return true;
        }
      }
    }
    return false;
  };

  for (let index = plan.blocks.length - 1; index >= 0; index--) {
    const block = plan.blocks[index];
    const color = block.color.toLowerCase();
    const runs = splitRuns(block.stitches);
    const kept: Stitch[] = [];
    let blockChanged = false;
    for (const run of runs) {
      const points = run.stitches;
      const tiny = run.travel.every(stitch => stitch.cmd === JUMP || stitch.cmd === TRIM)
        && points.length <= MAX_RUN_STITCHES
        && Math.max(...points.map(point => point.x)) - Math.min(...points.map(point => point.x)) <= MAX_RUN_SPAN_MM
        && Math.max(...points.map(point => point.y)) - Math.min(...points.map(point => point.y)) <= MAX_RUN_SPAN_MM;
      if (tiny && points.every(point => isCovered(point, color))) {
        changed = true;
        blockChanged = true;
        continue;
      }
      if (kept.length > 0) {
        const previous = kept[kept.length - 1];
        const first = points[0];
        const gap = Math.hypot(first.x - previous.x, first.y - previous.y);
        if (gap > trimGapMm && !run.travel.some(stitch => stitch.cmd === TRIM)) {
          kept.push({ x: first.x, y: first.y, cmd: TRIM });
        }
        kept.push(...run.travel);
        if (!run.travel.some(stitch => stitch.cmd === JUMP)) {
          kept.push({ x: first.x, y: first.y, cmd: JUMP });
        }
      } else {
        // A trim before the first sewn run has nothing to cut.
        kept.push(...run.travel.filter(stitch => stitch.cmd !== TRIM));
      }
      kept.push(...points);
    }
    const tail = trailingCommands(block.stitches);
    if (blockChanged && kept.length > 0) kept.push(...tail);
    blocks[index] = blockChanged ? { ...block, stitches: kept } : block;
    for (const stitch of blocks[index].stitches) {
      if (stitch.cmd !== STITCH) continue;
      const cellKey = key(Math.floor(stitch.x / CELL_MM), Math.floor(stitch.y / CELL_MM));
      const cell = covered.get(cellKey) ?? [];
      cell.push({ x: stitch.x, y: stitch.y, color });
      covered.set(cellKey, cell);
    }
  }

  if (!changed) return plan;
  const nonempty = blocks.filter(block => block.stitches.some(stitch => stitch.cmd === STITCH));
  return {
    ...plan,
    blocks: nonempty,
    stitchCount: nonempty.reduce((sum, block) => sum + block.stitches.filter(stitch => stitch.cmd === STITCH).length, 0),
    colorChanges: Math.max(0, nonempty.length - 1),
  };
}
