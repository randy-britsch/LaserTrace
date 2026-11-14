import { readFileSync } from 'node:fs';
import path from 'node:path';
import { digitizeWithEngine } from '@/lib/embroidery-engine';
import { analyzePesStitches } from '@/lib/embroidery/pes-stitch-diagnostics';
import { readPes } from '@/lib/processing/embroidery-reader';
import { writePesV6 } from '@/lib/processing/pes-writer';
import { STITCH } from '@/lib/processing/stitch';
import { encode } from '@/lib/processing/stitch-encoder';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';

const fixtures = path.resolve(process.cwd(), 'test-fixtures/embroidery/autoroute-comparison');
const settings = {
  ...DEFAULT_EMBROIDERY_SETTINGS,
  engine: 'v1' as const,
  artworkStyle: 'line_art' as const,
  stitchType: 'running_stitch' as const,
  runningStitchLength: 2.5,
  hoopWidth: 100,
  hoopHeight: 100,
  trimJumpDistanceMm: 0.6,
  threadColors: ['#111111', '#cc0000', '#0055cc'],
};
const experimental = {
  experimentalCycleAware: true,
  experimentalPreferCorners: true,
  minimumCornerAngleDegrees: 25,
  experimentalComponentRouting: true,
  experimentalMaxSewnGapMm: 3,
};

describe.each([
  ['baseline', undefined],
  ['experimental', experimental],
] as const)('%s auto-route comparison fixtures', (_name, routeOptions) => {
  it.each([
    ['outline', 1],
    ['intersections', 1],
    ['curves', 1],
    ['gaps-and-tiny', 1],
    ['letterforms', 1],
    ['multicolor', 2],
  ])('encodes %s deterministically with %i color blocks', (name, colorCount) => {
    const svg = readFileSync(path.join(fixtures, `${name}.svg`), 'utf8');
    const options = routeOptions ? { experimentalRunningStitch: routeOptions } : {};
    const exportPes = () => writePesV6(encode(digitizeWithEngine(svg, settings, options), {
      maxJumpLength: 120, lockTrimmedRuns: false,
    }), { hoopWidthMm: 100, hoopHeightMm: 100 });
    const bytes = exportPes();
    expect(exportPes()).toEqual(bytes);
    const plan = readPes(bytes);
    const diagnostics = analyzePesStitches(plan);
    expect(plan.blocks).toHaveLength(colorCount);
    expect(diagnostics.commandCounts.stitches).toBeGreaterThan(0);
    if (!diagnostics.sewnBounds) throw new Error('Expected non-empty sewn bounds.');
    expect(diagnostics.sewnBounds.minX).toBeGreaterThanOrEqual(0);
    expect(diagnostics.sewnBounds.minY).toBeGreaterThanOrEqual(0);
    expect(diagnostics.sewnBounds.maxX).toBeLessThanOrEqual(100);
    expect(diagnostics.sewnBounds.maxY).toBeLessThanOrEqual(100);
  });

  it('explicitly rejects trim locks on unsecured tiny runs', () => {
    const svg = readFileSync(path.join(fixtures, 'gaps-and-tiny.svg'), 'utf8');
    const options = routeOptions ? { experimentalRunningStitch: routeOptions } : {};
    const plan = digitizeWithEngine(svg, settings, options);
    expect(() => encode(plan, { maxJumpLength: 120, lockTrimmedRuns: true }))
      .toThrow(/without a stitch of at least 0.5 mm/);
  });
});

describe('experimental route quality regressions', () => {
  it('visits each letterform once without repeated long-gap trips', () => {
    const svg = readFileSync(path.join(fixtures, 'letterforms.svg'), 'utf8');
    const plan = digitizeWithEngine(svg, settings, { experimentalRunningStitch: experimental });
    const report = analyzePesStitches(readPes(writePesV6(encode(plan, {
      maxJumpLength: 120, lockTrimmedRuns: true,
    }))));
    expect(report.sewingRuns.count).toBe(3);
    expect(report.commandCounts.trims).toBe(2);
    expect(report.commandCounts.jumps).toBe(3);
    expect(report.sewingRuns.noDistinctSegment).toBe(0);
  });

  it('preserves both ends of tiny features but still rejects unsecurable trim locks', () => {
    const svg = readFileSync(path.join(fixtures, 'gaps-and-tiny.svg'), 'utf8');
    const plan = digitizeWithEngine(svg, settings, { experimentalRunningStitch: experimental });
    expect(() => encode(plan, { maxJumpLength: 120, lockTrimmedRuns: true }))
      .toThrow(/without a stitch of at least 0.5 mm/);
    const analysis = readPes(writePesV6(encode(plan, {
      maxJumpLength: 120, tieOn: false, tieOff: false,
    })));
    const report = analyzePesStitches(analysis);
    expect(report.sewingRuns.count).toBe(6);
    expect(report.sewingRuns.oneStitch).toBe(0);
    expect(report.sewingRuns.noDistinctSegment).toBe(0);
    const positions = analysis.blocks[0].stitches.map(stitch => `${stitch.x},${stitch.y}`);
    for (const position of ['10,70', '10.3,70', '30,70', '30.4,70']) {
      expect(positions).toContain(position);
    }
  });

  it('retains a tiny feature created by hoop shrinking and refuses its trim lock', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200mm" height="50mm" viewBox="0 0 200 50"><path d="M 0 10 L 200 10 M 50 20 L 50.8 20" fill="none" stroke="#111111"/></svg>';
    const plan = digitizeWithEngine(svg, settings, { experimentalRunningStitch: experimental });
    expect(plan.width).toBeCloseTo(100);
    expect(() => encode(plan, { maxJumpLength: 120, lockTrimmedRuns: true }))
      .toThrow(/without a stitch of at least 0.5 mm/);
    const analysis = readPes(writePesV6(encode(plan, {
      maxJumpLength: 120, tieOn: false, tieOff: false,
    })));
    const report = analyzePesStitches(analysis);
    expect(report.sewingRuns.count).toBe(2);
    expect(report.sewingRuns.noDistinctSegment).toBe(0);
    const stitches = analysis.blocks[0].stitches;
    expect(stitches.some((stitch, index) => {
      const previous = stitches[index - 1];
      return previous?.cmd === STITCH && stitch.cmd === STITCH
        && Math.abs(Math.hypot(stitch.x - previous.x, stitch.y - previous.y) - 0.4) < 1e-8;
    })).toBe(true);
  });
});
