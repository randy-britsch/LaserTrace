import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { digitizeWithEngine } from '@/lib/embroidery-engine';
import { readPes } from '@/lib/processing/embroidery-reader';
import { writePesV6 } from '@/lib/processing/pes-writer';
import { encode } from '@/lib/processing/stitch-encoder';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import { analyzePesStitches } from '@/lib/embroidery/pes-stitch-diagnostics';
import * as routing from '@/lib/processing/stitch-pipeline/running-stitch-autoroute';
import * as hoopFitter from '@/lib/processing/stitch-pipeline/hoop-fitter';
import { STITCH, type StitchPlan } from '@/lib/processing/stitch';
import type { Point } from '@/lib/processing/svg-path';

const fixtures = path.resolve(process.cwd(), 'test-fixtures/embroidery');

async function pathMask(paths: string[]): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1300" height="1800"><path d="${paths.join(' ')}" fill="none" stroke="white" stroke-width="2"/></svg>`;
  return sharp(Buffer.from(svg)).flatten({ background: '#000' }).greyscale().raw().toBuffer();
}

async function stitchMask(plan: StitchPlan): Promise<Buffer> {
  const paths: string[] = [];
  for (const block of plan.blocks) {
    let previous: { x: number; y: number } | null = null;
    for (const stitch of block.stitches) {
      if (stitch.cmd !== STITCH) {
        previous = null;
        continue;
      }
      if (previous) paths.push(`M${previous.x * 10} ${previous.y * 10}L${stitch.x * 10} ${stitch.y * 10}`);
      previous = stitch;
    }
  }
  return pathMask(paths);
}

async function sourceMask(lines: Point[][], transform: { scale: number; x: number; y: number }): Promise<Buffer> {
  const paths = lines.filter(line => line.length > 1).map(line => 'M' + line.map(point =>
    `${(point.x * transform.scale + transform.x) * 10} ${(point.y * transform.scale + transform.y) * 10}`,
  ).join('L'));
  return pathMask(paths);
}

function rasterCoverage(reference: Buffer, candidate: Buffer): number {
  let total = 0;
  let matched = 0;
  for (let index = 0; index < reference.length; index++) {
    if (reference[index] < 128) continue;
    total++;
    const x = index % 1300;
    const y = Math.floor(index / 1300);
    let found = false;
    for (let dy = -3; dy <= 3 && !found; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const px = x + dx;
        const py = y + dy;
        if (dx * dx + dy * dy <= 9 && px >= 0 && px < 1300 && py >= 0 && py < 1800
          && candidate[py * 1300 + px] >= 128) {
          found = true;
          break;
        }
      }
    }
    if (found) matched++;
  }
  if (total === 0) throw new Error('Cannot compare an empty stitch mask.');
  return matched / total;
}

it('reproduces the stitch sequence in the supplied Lindon PES from its archived trace', () => {
  const trace = readFileSync(path.join(fixtures, 'lindon-lasertrace-trace.svg'));
  expect(createHash('sha256').update(trace).digest('hex'))
    .toBe('80f0b054bac8f0c2299f275fa725c017137ae159a53fae8b743dbebbb0dbf66c');
  const original = readPes(readFileSync(path.join(fixtures, 'lindon-lasertrace.pes')));
  const plan = digitizeWithEngine(trace.toString('utf8'), {
    ...DEFAULT_EMBROIDERY_SETTINGS,
    engine: 'v1',
    artworkStyle: 'line_art',
    stitchType: 'running_stitch',
    hoopWidth: 130,
    hoopHeight: 180,
    trimJumpDistanceMm: 0.6,
  });
  const generated = readPes(writePesV6(encode(plan, { maxJumpLength: 120 }), {
    hoopWidthMm: 130,
    hoopHeightMm: 180,
  }));
  expect(generated.blocks.map(block => block.stitches))
    .toEqual(original.blocks.map(block => block.stitches));
});

it('measures experimental cycle-aware routing and locking without changing the default route', async () => {
  const trace = readFileSync(path.join(fixtures, 'lindon-lasertrace-trace.svg'), 'utf8');
  const route = routing.autorouteRunningStitchPolylines;
  const fitToHoop = hoopFitter.fitToHoop;
  const source: Point[][] = [];
  let transform: { scale: number; x: number; y: number } | null = null;
  const routeSpy = jest.spyOn(routing, 'autorouteRunningStitchPolylines')
    .mockImplementation((polylines, options) => {
      source.push(...polylines);
      return route(polylines, options);
    });
  const fitSpy = jest.spyOn(hoopFitter, 'fitToHoop')
    .mockImplementation((blocks, ...args) => {
      const fitted = fitToHoop(blocks, ...args);
      const bounds = hoopFitter.computeBoundingBox(blocks);
      const before = blocks[0]?.stitches[0];
      const after = fitted.blocks[0]?.stitches[0];
      if (!bounds || !before || !after) throw new Error('Cannot compare source geometry without fitted stitches.');
      const scale = fitted.width / (bounds.maxX - bounds.minX || 1);
      transform = { scale, x: after.x - before.x * scale, y: after.y - before.y * scale };
      return fitted;
    });
  try {
    const plan = digitizeWithEngine(trace, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      engine: 'v1',
      artworkStyle: 'line_art',
      stitchType: 'running_stitch',
      hoopWidth: 130,
      hoopHeight: 180,
      trimJumpDistanceMm: 0.6,
    }, { experimentalRunningStitch: {
      experimentalCycleAware: true, experimentalPreferCorners: true, minimumCornerAngleDegrees: 25,
    } });
    const candidate = readPes(writePesV6(encode(plan, { maxJumpLength: 120, lockTrimmedRuns: true }), {
      hoopWidthMm: 130,
      hoopHeightMm: 180,
    }));
    const report = analyzePesStitches(candidate);
    expect(report.exactSegments.traversalsOfRepeatedSegments).toBeLessThanOrEqual(Math.floor(1711 * 0.7));
    expect(report.needlePenetrationsPerSquareMm.max).toBeLessThanOrEqual(22);
    expect(report.stitchLengths.underHalfMm).toBeLessThanOrEqual(729);
    expect(report.commandCounts.trims).toBe(2);
    expect(report.sewingRuns.oneStitch).toBe(0);
    expect(report.sewingRuns.noDistinctSegment).toBe(0);
    expect(candidate.blocks.some(block => block.stitches.some(stitch =>
      stitch.cmd === STITCH && stitch.x === 75.5 && stitch.y === 130.6,
    ))).toBe(true);
    const original = readPes(readFileSync(path.join(fixtures, 'lindon-lasertrace.pes')));
    const [referenceMask, candidateMask] = await Promise.all([stitchMask(original), stitchMask(candidate)]);
    // This raster floor detects regressions; it does not prove that every detail is retained.
    expect(rasterCoverage(referenceMask, candidateMask)).toBeGreaterThanOrEqual(0.9985);
    expect(rasterCoverage(candidateMask, referenceMask)).toBeGreaterThanOrEqual(0.9985);
    if (!transform || source.length === 0) throw new Error('Source geometry was not captured.');
    const artworkMask = await sourceMask(source, transform);
    expect(rasterCoverage(artworkMask, candidateMask)).toBeGreaterThanOrEqual(0.9999);
    expect(rasterCoverage(candidateMask, artworkMask)).toBeGreaterThanOrEqual(0.9999);
  } finally {
    fitSpy.mockRestore();
    routeSpy.mockRestore();
  }
}, 30000);

it('limits repeated Lindon passes while retaining the design and lockable sewing runs', async () => {
  const trace = readFileSync(path.join(fixtures, 'lindon-lasertrace-trace.svg'), 'utf8');
  const plan = digitizeWithEngine(trace, {
    ...DEFAULT_EMBROIDERY_SETTINGS,
    engine: 'v1', artworkStyle: 'line_art', stitchType: 'running_stitch',
    hoopWidth: 130, hoopHeight: 180, trimJumpDistanceMm: 0.6,
  }, { experimentalRunningStitch: {
    experimentalLimitedRetrace: true,
    experimentalPreferCorners: true,
    minimumCornerAngleDegrees: 25,
  } });
  const candidate = readPes(writePesV6(encode(plan, {
    maxJumpLength: 120, lockTrimmedRuns: true,
  }), { hoopWidthMm: 130, hoopHeightMm: 180 }));
  const original = readPes(readFileSync(path.join(fixtures, 'lindon-lasertrace.pes')));
  const report = analyzePesStitches(candidate);
  const [referenceMask, candidateMask] = await Promise.all([stitchMask(original), stitchMask(candidate)]);

  expect(report.commandCounts.stitches).toBeLessThan(original.blocks[0].stitches.length);
  expect(report.commandCounts.trims).toBeGreaterThan(2);
  expect(report.commandCounts.trims).toBeLessThanOrEqual(20);
  expect(report.exactSegments.traversalsOfRepeatedSegments).toBeLessThan(1200);
  expect(report.stitchLengths.underHalfMm).toBeLessThan(700);
  expect(report.needlePenetrationsPerSquareMm.max).toBeLessThanOrEqual(12);
  expect(report.sewingRuns.oneStitch).toBe(0);
  expect(report.sewingRuns.twoStitches).toBe(0);
  expect(report.sewingRuns.startSegmentUnderHalfMm).toBe(0);
  expect(report.sewingRuns.endSegmentUnderHalfMm).toBe(0);
  expect(rasterCoverage(referenceMask, candidateMask)).toBeGreaterThanOrEqual(0.9985);
  expect(rasterCoverage(candidateMask, referenceMask)).toBeGreaterThanOrEqual(0.9985);
}, 30000);

it('retains the archived Lindon geometry with experimental component routing', async () => {
  const trace = readFileSync(path.join(fixtures, 'lindon-lasertrace-trace.svg'), 'utf8');
  const plan = digitizeWithEngine(trace, {
    ...DEFAULT_EMBROIDERY_SETTINGS,
    engine: 'v1', artworkStyle: 'line_art', stitchType: 'running_stitch',
    runningStitchLength: 2.5, hoopWidth: 130, hoopHeight: 180, trimJumpDistanceMm: 0.6,
  }, { experimentalRunningStitch: {
    experimentalCycleAware: true, experimentalPreferCorners: true, minimumCornerAngleDegrees: 25,
    experimentalComponentRouting: true, experimentalMaxSewnGapMm: 3,
  } });
  const candidate = readPes(writePesV6(encode(plan, { maxJumpLength: 120, lockTrimmedRuns: true })));
  const report = analyzePesStitches(candidate);
  expect(report.commandCounts.stitches).toBeLessThanOrEqual(4473);
  expect(report.commandCounts.trims).toBe(0);
  expect(report.sewingRuns.count).toBe(1);
  expect(report.sewingRuns.noDistinctSegment).toBe(0);
  const original = readPes(readFileSync(path.join(fixtures, 'lindon-lasertrace.pes')));
  const [referenceMask, candidateMask] = await Promise.all([stitchMask(original), stitchMask(candidate)]);
  expect(rasterCoverage(referenceMask, candidateMask)).toBeGreaterThanOrEqual(0.9985);
  expect(rasterCoverage(candidateMask, referenceMask)).toBeGreaterThanOrEqual(0.9985);
}, 30000);

it('preserves mixed sewn and jumped connections through PES encoding with trim locks', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="20mm" viewBox="0 0 50 20"><path d="M 0 5 L 5 5 M 6 5 L 10 5 M 30 5 L 35 5" fill="none" stroke="black"/></svg>';
  const plan = digitizeWithEngine(svg, {
    ...DEFAULT_EMBROIDERY_SETTINGS,
    engine: 'v1', artworkStyle: 'line_art', stitchType: 'running_stitch',
    runningStitchLength: 2.5, hoopWidth: 50, hoopHeight: 20, trimJumpDistanceMm: 0.6,
  }, { experimentalRunningStitch: {
    experimentalCycleAware: true, experimentalComponentRouting: true, experimentalMaxSewnGapMm: 3,
  } });
  const candidate = readPes(writePesV6(encode(plan, { maxJumpLength: 120, lockTrimmedRuns: true })));
  const report = analyzePesStitches(candidate);
  expect(report.commandCounts.trims).toBe(1);
  expect(report.sewingRuns.count).toBe(2);
  expect(report.sewingRuns.noDistinctSegment).toBe(0);
  expect(report.sewingRuns.startSegmentUnderHalfMm).toBe(0);
  expect(report.sewingRuns.endSegmentUnderHalfMm).toBe(0);
  const runs: number[][] = [];
  let run: number[] = [];
  for (const stitch of candidate.blocks[0].stitches) {
    if (stitch.cmd === STITCH) run.push(stitch.x);
    else if (run.length) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length) runs.push(run);
  expect(runs.map(points => Math.max(...points) - Math.min(...points)).sort((a, b) => a - b))
    .toEqual([5, 10]);
});

it.each([
  ['line-art-simple.svg', 3, 2],
  ['line-art-open-paths.svg', 3, 2],
  ['line-art-bold-outline.svg', 2, 1],
])('encodes experimental line-art fixture %s with locked, distinct runs', (fixture, expectedRuns, expectedTrims) => {
  const trace = readFileSync(path.join(fixtures, fixture), 'utf8');
  const plan = digitizeWithEngine(trace, {
    ...DEFAULT_EMBROIDERY_SETTINGS,
    engine: 'v1', artworkStyle: 'line_art', stitchType: 'running_stitch',
    hoopWidth: 130, hoopHeight: 180, trimJumpDistanceMm: 0.6,
  }, { experimentalRunningStitch: {
    experimentalCycleAware: true, experimentalPreferCorners: true, minimumCornerAngleDegrees: 25,
  } });
  const report = analyzePesStitches(readPes(writePesV6(encode(plan, {
    maxJumpLength: 120, lockTrimmedRuns: true,
  }))));
  expect(report.commandCounts.trims).toBe(expectedTrims);
  expect(report.sewingRuns.count).toBe(expectedRuns);
  expect(report.sewingRuns.noDistinctSegment).toBe(0);
  expect(report.sewingRuns.startSegmentUnderHalfMm).toBe(0);
  expect(report.sewingRuns.endSegmentUnderHalfMm).toBe(0);
});

it('rejects experimental running-stitch settings for unsupported designs and engines', () => {
  const trace = readFileSync(path.join(fixtures, 'line-art-simple.svg'), 'utf8');
  const settings = { ...DEFAULT_EMBROIDERY_SETTINGS, artworkStyle: 'line_art' as const, stitchType: 'running_stitch' as const };
  const options = { experimentalRunningStitch: { experimentalCycleAware: true } };
  expect(() => digitizeWithEngine(trace, { ...settings, engine: 'v2' }, options)).toThrow(/requires the v1/i);
  expect(() => digitizeWithEngine(trace, { ...settings, engine: 'v1', outlineOnly: true }, options)).toThrow(/only supports plain v1/i);
});

it('exports the experimental Lindon file reproducibly and refuses to overwrite an existing file', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lasertrace-lindon-'));
  try {
    const file = path.join(dir, 'experimental.pes');
    const script = path.resolve(process.cwd(), 'scripts/export-experimental-lindon.cjs');
    const result = JSON.parse(execFileSync(process.execPath, [script, file], { encoding: 'utf8' }));
    const bytes = readFileSync(file);
    expect(result.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(result.threadColor).toBe('#b00020');
    expect(result.commandCounts).toEqual({ stitches: 4477, jumps: 4, trims: 2, colorChanges: 0 });
    writeFileSync(file, 'do not overwrite');
    expect(() => execFileSync(process.execPath, [script, file], { stdio: 'pipe' })).toThrow();
    expect(readFileSync(file, 'utf8')).toBe('do not overwrite');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
