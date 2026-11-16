import { COLOR_CHANGE, END, JUMP, STITCH, STOP, TRIM } from './stitch';
import type { EncodedPattern, EncodedStitch } from './stitch-encoder';

// PEC stores needle positions on a 0.1 mm grid. Work on that grid so a
// sub-grid movement cannot turn into a second penetration at the same hole.
const MIN_SEW_STEP_TENTHS = 5;
const MIN_SHORT_CHAIN = 5;

type GridPoint = { x: number; y: number };

function distanceSquared(a: GridPoint, b: GridPoint): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

function toGrid(stitch: EncodedStitch): EncodedStitch {
  return {
    ...stitch,
    x: Math.round(stitch.x * 10),
    y: Math.round(stitch.y * 10),
  };
}

function isRunningContourChain(start: GridPoint, chain: EncodedStitch[]): boolean {
  const distinct: GridPoint[] = [start];
  for (const point of chain) {
    if (distanceSquared(distinct[distinct.length - 1], point) > 0) distinct.push(point);
  }
  if (distinct.length < MIN_SHORT_CHAIN) return false;

  let lengthTenths = 0;
  let reversals = 0;
  for (let index = 1; index < distinct.length; index++) {
    lengthTenths += Math.sqrt(distanceSquared(distinct[index - 1], distinct[index]));
    if (index < 2) continue;
    const before = distinct[index - 2];
    const corner = distinct[index - 1];
    const after = distinct[index];
    const dot = (corner.x - before.x) * (after.x - corner.x)
      + (corner.y - before.y) * (after.y - corner.y);
    if (dot < 0) reversals++;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of distinct) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  const width = maxX - minX;
  const height = maxY - minY;
  return lengthTenths >= 20
    && Math.hypot(width, height) >= 20
    && reversals <= Math.max(1, Math.floor((distinct.length - 2) * 0.1));
}

/**
 * Remove redundant needle penetrations and compress long chains of tiny
 * contour steps before writing either PES design records or the PEC stream.
 * Short isolated stitches, including tie stitches and small details, remain.
 * Every omitted contour point is within 0.5 mm of a retained needle point.
 */
export function normalizePesStitches(pattern: EncodedPattern): EncodedPattern {
  const grid = pattern.stitches.map(toGrid);
  const output: EncodedStitch[] = [];
  let position: GridPoint = { x: 0, y: 0 };

  const appendStitch = (stitch: EncodedStitch) => {
    if (distanceSquared(position, stitch) === 0) return;
    output.push(stitch);
    position = stitch;
  };

  for (let index = 0; index < grid.length;) {
    const command = grid[index];
    if (command.cmd !== STITCH) {
      if (command.cmd === JUMP) {
        output.push(command);
        position = command;
      } else if (command.cmd === TRIM || command.cmd === COLOR_CHANGE
        || command.cmd === STOP || command.cmd === END) {
        output.push({ ...command, x: position.x, y: position.y });
      } else {
        output.push(command);
        position = command;
      }
      index++;
      continue;
    }

    let end = index;
    while (end < grid.length && grid[end].cmd === STITCH) end++;
    // A short run needs both endpoints for later re-encoding, and a lock needs
    // its forward/back/forward anchor. Other stationary run starts are spare
    // needle penetrations, including those before densely sampled contours.
    const isLock = end - index >= 4
      && distanceSquared(grid[index], grid[index + 2]) === 0
      && distanceSquared(grid[index + 1], grid[index + 3]) === 0;
    const startAnchor = end - index >= 2
      && (end - index === 2 || isLock)
      && distanceSquared(position, grid[index]) === 0
      && distanceSquared(grid[index], grid[index + 1]) >= MIN_SEW_STEP_TENTHS ** 2;
    if (startAnchor) output.push(grid[index]);
    let previousSource: GridPoint = position;
    let shortChain: EncodedStitch[] = [];
    const flushChain = () => {
      if (shortChain.length >= MIN_SHORT_CHAIN && isRunningContourChain(position, shortChain)) {
        for (const stitch of shortChain) {
          if (distanceSquared(position, stitch) >= MIN_SEW_STEP_TENTHS ** 2) appendStitch(stitch);
        }
      } else {
        for (const stitch of shortChain) appendStitch(stitch);
      }
      shortChain = [];
    };

    for (let cursor = index + (startAnchor ? 1 : 0); cursor < end; cursor++) {
      const stitch = grid[cursor];
      if (distanceSquared(previousSource, stitch) < MIN_SEW_STEP_TENTHS ** 2) {
        shortChain.push(stitch);
      } else {
        flushChain();
        appendStitch(stitch);
      }
      previousSource = stitch;
    }
    flushChain();
    index = end;
  }

  return {
    ...pattern,
    stitches: output.map((stitch) => ({ ...stitch, x: stitch.x / 10, y: stitch.y / 10 })),
  };
}
