import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { analyzePesStitches } from '@/lib/embroidery/pes-stitch-diagnostics';
import { readPes } from '@/lib/processing/embroidery-reader';
import { JUMP, STITCH, TRIM, type StitchPlan } from '@/lib/processing/stitch';

describe('PES stitch diagnostics', () => {
  it('reproduces the independent Lindon PEC baseline', () => {
    const bytes = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-lasertrace.pes'));
    expect(createHash('sha256').update(bytes).digest('hex'))
      .toBe('b0c9b26f2719c58c48b77b4fc140572ebc3244b38017b2cad25fa84e813a1b78');

    const report = analyzePesStitches(readPes(bytes));
    expect(report.commandCounts).toEqual({ stitches: 6366, jumps: 4, trims: 2, colorChanges: 0 });
    expect(report.sewnBounds).toEqual({ minX: 10.5, minY: 40.6, maxX: 119.5, maxY: 139.4 });
    expect(report.stitchLengths).toEqual({
      zero: 4,
      underHalfMm: 729,
      underOneMm: 4263,
      overSevenMm: 0,
      maxMm: 2.915,
      maxConsecutiveUnderHalfMm: 5,
    });
    expect(report.exactSegments).toEqual({
      distinct: 5438,
      repeated: 787,
      traversalsOfRepeatedSegments: 1711,
      maxTraversals: 5,
      immediateReversals: 363,
    });
    expect(report.sewingRuns).toEqual({
      count: 3, longest: 6331, longestStartStitch: 36, oneStitch: 0, twoStitches: 0,
      noDistinctSegment: 0, startSegmentUnderHalfMm: 0, endSegmentUnderHalfMm: 1,
    });
    expect(report.consecutiveWindows.matchingWindows).toBe(0);
    expect(report.needlePenetrationsPerSquareMm.max).toBe(22);
  });

  it('measures stitched segments, quantized lengths and jumps independently', () => {
    const plan: StitchPlan = {
      blocks: [{
        color: '#ff0000',
        stitches: [
          { x: 1, y: 1, cmd: JUMP },
          { x: 1, y: 1, cmd: STITCH },
          { x: 1.3, y: 1, cmd: STITCH },
          { x: 1, y: 1, cmd: STITCH },
          { x: 1, y: 1, cmd: TRIM },
          { x: 2, y: 1, cmd: JUMP },
          { x: 2, y: 1, cmd: STITCH },
          { x: 2.5, y: 1, cmd: STITCH },
        ],
      }],
      width: 1.5,
      height: 0,
      stitchCount: 5,
      colorChanges: 0,
    };

    const report = analyzePesStitches(plan);
    expect(report.commandCounts).toEqual({ stitches: 5, jumps: 2, trims: 1, colorChanges: 0 });
    expect(report.stitchLengths).toEqual({
      zero: 2,
      underHalfMm: 4,
      underOneMm: 5,
      overSevenMm: 0,
      maxMm: 0.5,
      maxConsecutiveUnderHalfMm: 3,
    });
    expect(report.exactSegments).toEqual({
      distinct: 2,
      repeated: 1,
      traversalsOfRepeatedSegments: 2,
      maxTraversals: 2,
      immediateReversals: 1,
    });
    expect(report.sewingRuns).toEqual({
      count: 2, longest: 3, longestStartStitch: 1, oneStitch: 0, twoStitches: 1,
      noDistinctSegment: 0, startSegmentUnderHalfMm: 1, endSegmentUnderHalfMm: 1,
    });
    expect(report.needlePenetrationsPerSquareMm.hotspots).toEqual([
      { x: 1, y: 1, count: 3 },
      { x: 2, y: 1, count: 2 },
    ]);
  });

  it('counts overlapping 50-stitch windows only within uninterrupted runs', () => {
    const run = Array.from({ length: 51 }, (_, index) => ({ x: index % 2, y: 0, cmd: STITCH }));
    const plan: StitchPlan = {
      blocks: [{ color: '#000000', stitches: [...run, { x: 0, y: 0, cmd: JUMP }, ...run.slice(0, 49)] }],
      width: 1,
      height: 0,
      stitchCount: 100,
      colorChanges: 0,
    };
    const report = analyzePesStitches(plan);
    expect(report.consecutiveWindows.matchingWindows).toBe(2);
    expect(report.sewingRuns).toMatchObject({ count: 2, longest: 51, longestStartStitch: 1 });
  });

  it('classifies run boundaries, duplicates, jumps, and color blocks on the PEC grid', () => {
    const plan: StitchPlan = {
      blocks: [
        { color: '#000000', stitches: [
          { x: 0, y: 0, cmd: STITCH },
          { x: 0, y: 0, cmd: STITCH },
          { x: 0, y: 0, cmd: TRIM },
          { x: 1, y: 0, cmd: STITCH },
          { x: 1.4, y: 0, cmd: STITCH },
          { x: 2, y: 0, cmd: STITCH },
          { x: 2, y: 0, cmd: STITCH },
          { x: 2, y: 0, cmd: JUMP },
          { x: 3, y: 0, cmd: STITCH },
        ] },
        { color: '#ffffff', stitches: [
          { x: 4, y: 0, cmd: STITCH },
          { x: 4.5, y: 0, cmd: STITCH },
          { x: 4.9, y: 0, cmd: STITCH },
        ] },
      ],
      width: 5, height: 0, stitchCount: 10, colorChanges: 1,
    };
    expect(analyzePesStitches(plan).sewingRuns).toEqual({
      count: 4, longest: 4, longestStartStitch: 3, oneStitch: 1, twoStitches: 1,
      noDistinctSegment: 2, startSegmentUnderHalfMm: 1, endSegmentUnderHalfMm: 1,
    });
  });

  it('rejects non-finite coordinates and unsupported commands', () => {
    const plan: StitchPlan = {
      blocks: [{ color: '#000000', stitches: [{ x: NaN, y: 0, cmd: STITCH }] }],
      width: 0,
      height: 0,
      stitchCount: 1,
      colorChanges: 0,
    };
    expect(() => analyzePesStitches(plan)).toThrow('non-finite');
    plan.blocks[0].stitches[0] = { x: 0, y: 0, cmd: 99 };
    expect(() => analyzePesStitches(plan)).toThrow('unsupported PES command 99');
  });
});
