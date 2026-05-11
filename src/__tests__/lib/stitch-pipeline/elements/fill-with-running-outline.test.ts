import { FillWithRunningOutlineElement } from '@/lib/processing/stitch-pipeline/elements/fill-with-running-outline';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import { STITCH, JUMP } from '@/lib/processing/stitch-pipeline/types';
import type { Point } from '@/lib/processing/svg-path';

const square: Point[][] = [
  [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 }],
];

const settings = { ...DEFAULT_EMBROIDERY_SETTINGS, rowSpacing: 0.8 };

describe('FillWithRunningOutlineElement', () => {
  it('has the correct type string', () => {
    const el = new FillWithRunningOutlineElement(square, '#ffffff');
    expect(el.type).toBe('fill-with-running-outline');
  });

  it('produces stitches for a closed polygon', () => {
    const el = new FillWithRunningOutlineElement(square, '#ffffff');
    const stitches = el.digitize(settings);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('contains both fill and outline stitches joined by a JUMP', () => {
    const el = new FillWithRunningOutlineElement(square, '#ffffff');
    const stitches = el.digitize(settings);

    const jumpIndices = stitches
      .map((s, i) => (s.cmd === JUMP ? i : -1))
      .filter(i => i >= 0);

    expect(jumpIndices.length).toBeGreaterThanOrEqual(1);

    const hasStitchBefore = stitches.some((s, i) => i < jumpIndices[jumpIndices.length - 1] && s.cmd === STITCH);
    const hasStitchAfter = stitches.some((s, i) => i > jumpIndices[jumpIndices.length - 1] && s.cmd === STITCH);
    expect(hasStitchBefore).toBe(true);
    expect(hasStitchAfter).toBe(true);
  });

  it('returns only outline when fill produces nothing (line segment)', () => {
    const line: Point[][] = [[{ x: 0, y: 0 }, { x: 10, y: 0 }]];
    const el = new FillWithRunningOutlineElement(line, '#ffffff');
    const stitches = el.digitize(settings);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('returns empty for empty polylines', () => {
    const el = new FillWithRunningOutlineElement([], '#ffffff');
    const stitches = el.digitize(settings);
    expect(stitches).toHaveLength(0);
  });

  it('produces fewer stitches than fill+satin at the same row spacing', () => {
    const { FillWithSatinOutlineElement } = require('@/lib/processing/stitch-pipeline/elements/fill-with-satin-outline');

    const running = new FillWithRunningOutlineElement(square, '#ffffff');
    const satin = new FillWithSatinOutlineElement(square, '#ffffff');

    const runningCount = running.digitize(settings).length;
    const satinCount = satin.digitize(settings).length;

    expect(runningCount).toBeLessThan(satinCount);
  });
});
