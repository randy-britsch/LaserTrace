import { FillWithRunningOutlineElement } from '@/lib/processing/stitch-pipeline/elements/fill-with-running-outline';
import { FillStitchElement } from '@/lib/processing/stitch-pipeline/elements/fill-stitch';
import { FillWithSatinOutlineElement } from '@/lib/processing/stitch-pipeline/elements/fill-with-satin-outline';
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

  it('spaces the interior texture more lightly than standard fill', () => {
    const light = new FillWithRunningOutlineElement(square, '#ffffff').digitize(settings);
    const denseFill = new FillStitchElement(square, '#ffffff').digitize(settings);
    const jumpIndices = light
      .map((s, i) => (s.cmd === JUMP ? i : -1))
      .filter(i => i >= 0);
    const finalJump = jumpIndices[jumpIndices.length - 1];
    const lightFillCount = light
      .slice(0, finalJump)
      .filter(s => s.cmd === STITCH)
      .length;
    const denseFillCount = denseFill.filter(s => s.cmd === STITCH).length;

    expect(lightFillCount).toBeGreaterThan(0);
    expect(lightFillCount).toBeLessThan(denseFillCount * 0.6);
  });

  it('uses denser interior rows for generated sparse image fills', () => {
    const standard = new FillWithRunningOutlineElement(square, '#ffffff').digitize(settings);
    const generated = new FillWithRunningOutlineElement(square, '#ffffff', { sparseFill: true }).digitize(settings);
    const patchGenerated = new FillWithRunningOutlineElement(square, '#ffffff', {
      sparseFill: true,
      sparseRowSpacing: 0.9,
    }).digitize(settings);

    const countInterior = (stitches: typeof generated): number => {
      const jumpIndices = stitches
        .map((s, i) => (s.cmd === JUMP ? i : -1))
        .filter(i => i >= 0);
      const finalJump = jumpIndices[jumpIndices.length - 1];
      return stitches
        .slice(0, finalJump)
        .filter(s => s.cmd === STITCH)
        .length;
    };

    expect(countInterior(generated)).toBeGreaterThan(countInterior(standard));
    expect(countInterior(patchGenerated)).toBeGreaterThan(countInterior(generated));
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
    const running = new FillWithRunningOutlineElement(square, '#ffffff');
    const satin = new FillWithSatinOutlineElement(square, '#ffffff');

    const runningCount = running.digitize(settings).length;
    const satinCount = satin.digitize(settings).length;

    expect(runningCount).toBeLessThan(satinCount);
  });
});
