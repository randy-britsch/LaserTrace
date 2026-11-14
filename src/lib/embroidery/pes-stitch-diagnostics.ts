import { COLOR_CHANGE, END, JUMP, STITCH, STOP, TRIM, type StitchPlan } from '../processing/stitch';

interface Point {
  x: number;
  y: number;
}

export interface PesStitchDiagnostics {
  units: 'mm';
  commandCounts: { stitches: number; jumps: number; trims: number; colorChanges: number };
  sewnBounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  stitchLengths: {
    zero: number;
    underHalfMm: number;
    underOneMm: number;
    overSevenMm: number;
    maxMm: number;
    maxConsecutiveUnderHalfMm: number;
  };
  exactSegments: {
    distinct: number;
    repeated: number;
    traversalsOfRepeatedSegments: number;
    maxTraversals: number;
    immediateReversals: number;
  };
  sewingRuns: {
    count: number;
    longest: number;
    longestStartStitch: number | null;
    oneStitch: number;
    twoStitches: number;
    noDistinctSegment: number;
    startSegmentUnderHalfMm: number;
    endSegmentUnderHalfMm: number;
  };
  consecutiveWindows: { size: 50; maxWidthMm: 2; maxHeightMm: 2; matchingWindows: number };
  needlePenetrationsPerSquareMm: {
    max: number;
    hotspots: Array<{ x: number; y: number; count: number }>;
  };
}

function segmentKey(a: Point, b: Point): string {
  const first = `${a.x},${a.y}`;
  const second = `${b.x},${b.y}`;
  return first < second ? `${first}:${second}` : `${second}:${first}`;
}

/** Analyze decoded PEC positions. Distances and segment keys use its 0.1 mm grid. */
export function analyzePesStitches(plan: StitchPlan): PesStitchDiagnostics {
  const counts = { stitches: 0, jumps: 0, trims: 0, colorChanges: Math.max(0, plan.blocks.length - 1) };
  const lengths = { zero: 0, underHalfMm: 0, underOneMm: 0, overSevenMm: 0, maxMm: 0, maxConsecutiveUnderHalfMm: 0 };
  const segments = new Map<string, number>();
  const cells = new Map<string, { x: number; y: number; count: number }>();
  let bounds: PesStitchDiagnostics['sewnBounds'] = null;
  let position: Point = { x: 0, y: 0 };
  let previousSewn: Point | null = null;
  let priorSewn: Point | null = null;
  let shortRun = 0;
  let runLength = 0;
  let runStart = 0;
  const sewingRuns: PesStitchDiagnostics['sewingRuns'] = {
    count: 0, longest: 0, longestStartStitch: null, oneStitch: 0, twoStitches: 0,
    noDistinctSegment: 0, startSegmentUnderHalfMm: 0, endSegmentUnderHalfMm: 0,
  };
  let firstRunPoint: Point | null = null;
  let firstDistinctPoint: Point | null = null;
  let lastRunPoint: Point | null = null;
  let penultimateDistinctPoint: Point | null = null;
  const squaredDistance = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  const finishRun = () => {
    if (runLength === 0) return;
    if (runLength === 1) sewingRuns.oneStitch++;
    if (runLength === 2) sewingRuns.twoStitches++;
    if (!firstDistinctPoint || !firstRunPoint || !lastRunPoint || !penultimateDistinctPoint) {
      sewingRuns.noDistinctSegment++;
    } else {
      if (squaredDistance(firstRunPoint, firstDistinctPoint) < 25) sewingRuns.startSegmentUnderHalfMm++;
      if (squaredDistance(lastRunPoint, penultimateDistinctPoint) < 25) sewingRuns.endSegmentUnderHalfMm++;
    }
    runLength = 0;
    firstRunPoint = null;
    firstDistinctPoint = null;
    lastRunPoint = null;
    penultimateDistinctPoint = null;
  };
  const consecutiveWindows: PesStitchDiagnostics['consecutiveWindows'] = {
    size: 50, maxWidthMm: 2, maxHeightMm: 2, matchingWindows: 0,
  };
  const window: Point[] = [];
  let immediateReversals = 0;

  for (const block of plan.blocks) {
    previousSewn = null;
    priorSewn = null;
    shortRun = 0;
    window.length = 0;
    for (const stitch of block.stitches) {
      if (!Number.isFinite(stitch.x) || !Number.isFinite(stitch.y)) {
        throw new Error('Cannot analyze a PES stitch with non-finite coordinates.');
      }
      const point = { x: Math.round(stitch.x * 10), y: Math.round(stitch.y * 10) };
      if (stitch.cmd === STITCH) {
        counts.stitches++;
        if (runLength === 0) {
          sewingRuns.count++;
          runStart = counts.stitches;
          firstRunPoint = point;
        } else if (lastRunPoint && squaredDistance(lastRunPoint, point) > 0) {
          if (!firstDistinctPoint) firstDistinctPoint = point;
          penultimateDistinctPoint = lastRunPoint;
        }
        lastRunPoint = point;
        runLength++;
        if (runLength > sewingRuns.longest) {
          sewingRuns.longest = runLength;
          sewingRuns.longestStartStitch = runStart;
        }
        window.push(point);
        if (window.length > consecutiveWindows.size) window.shift();
        if (window.length === consecutiveWindows.size) {
          const xs = window.map(p => p.x);
          const ys = window.map(p => p.y);
          if (Math.max(...xs) - Math.min(...xs) <= consecutiveWindows.maxWidthMm * 10
            && Math.max(...ys) - Math.min(...ys) <= consecutiveWindows.maxHeightMm * 10) {
            consecutiveWindows.matchingWindows++;
          }
        }
        const dx = point.x - position.x;
        const dy = point.y - position.y;
        const squared = dx * dx + dy * dy;
        if (squared === 0) lengths.zero++;
        if (squared < 25) {
          lengths.underHalfMm++;
          shortRun++;
          lengths.maxConsecutiveUnderHalfMm = Math.max(lengths.maxConsecutiveUnderHalfMm, shortRun);
        } else {
          shortRun = 0;
        }
        if (squared < 100) lengths.underOneMm++;
        if (squared > 4900) lengths.overSevenMm++;
        lengths.maxMm = Math.max(lengths.maxMm, Math.sqrt(squared) / 10);

        if (previousSewn && (previousSewn.x !== point.x || previousSewn.y !== point.y)) {
          const key = segmentKey(previousSewn, point);
          segments.set(key, (segments.get(key) ?? 0) + 1);
          if (priorSewn && priorSewn.x === point.x && priorSewn.y === point.y) immediateReversals++;
        }
        priorSewn = previousSewn;
        previousSewn = point;

        const x = point.x / 10;
        const y = point.y / 10;
        bounds = bounds
          ? { minX: Math.min(bounds.minX, x), minY: Math.min(bounds.minY, y), maxX: Math.max(bounds.maxX, x), maxY: Math.max(bounds.maxY, y) }
          : { minX: x, minY: y, maxX: x, maxY: y };
        const cellX = Math.floor(x);
        const cellY = Math.floor(y);
        const cellKey = `${cellX},${cellY}`;
        const cell = cells.get(cellKey) ?? { x: cellX, y: cellY, count: 0 };
        cell.count++;
        cells.set(cellKey, cell);
      } else {
        if (stitch.cmd === JUMP) counts.jumps++;
        else if (stitch.cmd === TRIM) counts.trims++;
        else if (stitch.cmd !== COLOR_CHANGE && stitch.cmd !== END && stitch.cmd !== STOP) {
          throw new Error(`Cannot analyze unsupported PES command ${stitch.cmd}.`);
        }
        previousSewn = null;
        priorSewn = null;
        shortRun = 0;
        finishRun();
        window.length = 0;
      }
      position = point;
    }
    finishRun();
  }

  const repetitions = Array.from(segments.values());
  const hotspots = Array.from(cells.values()).sort((a, b) => b.count - a.count || a.x - b.x || a.y - b.y).slice(0, 10);
  return {
    units: 'mm',
    commandCounts: counts,
    sewnBounds: bounds,
    stitchLengths: { ...lengths, maxMm: Math.round(lengths.maxMm * 1000) / 1000 },
    exactSegments: {
      distinct: segments.size,
      repeated: repetitions.filter(count => count > 1).length,
      traversalsOfRepeatedSegments: repetitions.reduce((sum, count) => sum + (count > 1 ? count : 0), 0),
      maxTraversals: repetitions.reduce((max, count) => Math.max(max, count), 0),
      immediateReversals,
    },
    sewingRuns,
    consecutiveWindows,
    needlePenetrationsPerSquareMm: { max: hotspots[0]?.count ?? 0, hotspots },
  };
}
