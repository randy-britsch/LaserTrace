import { DecorativeLineStitchElement, ManualStitchElement } from '@/lib/processing/stitch-pipeline/elements/decorative-line-stitch';
import { JUMP, STITCH, TRIM } from '@/lib/processing/stitch-pipeline/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import type { Point } from '@/lib/processing/svg-path';

const settings = {
  ...DEFAULT_EMBROIDERY_SETTINGS,
  runningStitchLength: 2.5,
  rowSpacing: 0.6,
};

describe('DecorativeLineStitchElement', () => {
  const straightLine: Point[][] = [[{ x: 0, y: 0 }, { x: 20, y: 0 }]];

  it('zigzag alternates stitch positions across the centerline', () => {
    const stitches = new DecorativeLineStitchElement(straightLine, '#000000', 'zigzag').digitize(settings);
    const sewn = stitches.filter((stitch) => stitch.cmd === STITCH);

    expect(sewn.length).toBeGreaterThan(4);
    expect(sewn.some((stitch) => stitch.y > 0.1)).toBe(true);
    expect(sewn.some((stitch) => stitch.y < -0.1)).toBe(true);
    expect(stitches.every((stitch) => Number.isFinite(stitch.x) && Number.isFinite(stitch.y))).toBe(true);
  });

  it('ripple creates a smooth transverse wave instead of a straight running line', () => {
    const stitches = new DecorativeLineStitchElement(straightLine, '#000000', 'ripple').digitize(settings);
    const sewn = stitches.filter((stitch) => stitch.cmd === STITCH);

    expect(sewn.length).toBeGreaterThan(4);
    expect(sewn.some((stitch) => stitch.y > 0.1)).toBe(true);
    expect(sewn.some((stitch) => stitch.y < -0.1)).toBe(true);
    expect(stitches.every((stitch) => Number.isFinite(stitch.x) && Number.isFinite(stitch.y))).toBe(true);
  });

  it('preserves authored vertices as manual stitches and skips tiny moves', () => {
    const line: Point[][] = [[
      { x: 0, y: 0 },
      { x: 0.1, y: 0 },
      { x: 3, y: 0 },
      { x: 7, y: 0 },
    ]];
    const stitches = new ManualStitchElement(line, '#000000').digitize(settings);

    expect(stitches.filter((stitch) => stitch.cmd === STITCH).map(({ x, y }) => [x, y]))
      .toEqual([[0, 0], [3, 0], [7, 0]]);
  });

  it('separates paths with jumps and trims long travel gaps', () => {
    const paths: Point[][] = [
      [{ x: 0, y: 0 }, { x: 3, y: 0 }],
      [{ x: 30, y: 30 }, { x: 33, y: 30 }],
    ];
    const stitches = new ManualStitchElement(paths, '#000000').digitize(settings);

    expect(stitches.some((stitch) => stitch.cmd === JUMP)).toBe(true);
    expect(stitches.some((stitch) => stitch.cmd === TRIM)).toBe(true);
  });
});
