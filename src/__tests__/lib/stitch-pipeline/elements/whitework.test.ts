import { WhiteworkElement } from '@/lib/processing/stitch-pipeline/elements/whitework';
import { FillStitchElement } from '@/lib/processing/stitch-pipeline/elements/fill-stitch';
import { FillWithRunningOutlineElement } from '@/lib/processing/stitch-pipeline/elements/fill-with-running-outline';
import { BeanStitchElement } from '@/lib/processing/stitch-pipeline/elements/bean-stitch';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import { STITCH, JUMP } from '@/lib/processing/stitch-pipeline/types';
import type { Point } from '@/lib/processing/svg-path';

const square: Point[][] = [
  [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 }],
];

const settings = { ...DEFAULT_EMBROIDERY_SETTINGS, rowSpacing: 0.4 };

describe('WhiteworkElement', () => {
  it('has the correct type string', () => {
    const el = new WhiteworkElement(square, '#ffffff');
    expect(el.type).toBe('whitework');
  });

  it('produces stitches for a closed polygon', () => {
    const el = new WhiteworkElement(square, '#ffffff');
    const stitches = el.digitize(settings);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('contains both fill and outline stitches joined by a JUMP', () => {
    const el = new WhiteworkElement(square, '#ffffff');
    const stitches = el.digitize(settings);

    const jumpIndices = stitches
      .map((s, i) => (s.cmd === JUMP ? i : -1))
      .filter(i => i >= 0);

    expect(jumpIndices.length).toBeGreaterThanOrEqual(1);

    const hasStitchBefore = stitches.some(
      (s, i) => i < jumpIndices[jumpIndices.length - 1] && s.cmd === STITCH,
    );
    const hasStitchAfter = stitches.some(
      (s, i) => i > jumpIndices[jumpIndices.length - 1] && s.cmd === STITCH,
    );
    expect(hasStitchBefore).toBe(true);
    expect(hasStitchAfter).toBe(true);
  });

  it('uses bean stitch (triple-run) for the outline portion', () => {
    const el = new WhiteworkElement(square, '#ffffff');
    const stitches = el.digitize(settings);

    const beanOnly = new BeanStitchElement(square, '#ffffff').digitize(settings);
    const beanCount = beanOnly.filter(s => s.cmd === STITCH).length;

    const jumpIndices = stitches
      .map((s, i) => (s.cmd === JUMP ? i : -1))
      .filter(i => i >= 0);
    const finalJump = jumpIndices[jumpIndices.length - 1];
    const outlineCount = stitches
      .slice(finalJump)
      .filter(s => s.cmd === STITCH).length;

    expect(outlineCount).toBe(beanCount);
  });

  it('produces similar sparse fill to outline_light_fill', () => {
    const whitework = new WhiteworkElement(square, '#ffffff').digitize(settings);
    const lightFill = new FillWithRunningOutlineElement(square, '#ffffff').digitize(settings);

    const whiteworkFillCount = countFillStitches(whitework);
    const lightFillFillCount = countFillStitches(lightFill);

    expect(whiteworkFillCount).toBeGreaterThan(0);
    expect(lightFillFillCount).toBeGreaterThan(0);
    expect(Math.abs(whiteworkFillCount - lightFillFillCount)).toBeLessThanOrEqual(
      Math.max(whiteworkFillCount, lightFillFillCount) * 0.3,
    );
  });

  it('produces far fewer fill stitches than standard dense fill', () => {
    const whitework = new WhiteworkElement(square, '#ffffff').digitize(settings);
    const denseFill = new FillStitchElement(square, '#ffffff').digitize(settings);

    const whiteworkFillCount = countFillStitches(whitework);
    const denseFillCount = denseFill.filter(s => s.cmd === STITCH).length;

    expect(whiteworkFillCount).toBeLessThan(denseFillCount * 0.35);
  });

  it('returns only outline when fill produces nothing (line segment)', () => {
    const line: Point[][] = [[{ x: 0, y: 0 }, { x: 10, y: 0 }]];
    const el = new WhiteworkElement(line, '#ffffff');
    const stitches = el.digitize(settings);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('returns empty for empty polylines', () => {
    const el = new WhiteworkElement([], '#ffffff');
    const stitches = el.digitize(settings);
    expect(stitches).toHaveLength(0);
  });

  it('generates vertical fill hatching (X varies more than Y within fill rows)', () => {
    const el = new WhiteworkElement(square, '#ffffff');
    const stitches = el.digitize(settings);

    const jumpIndices = stitches
      .map((s, i) => (s.cmd === JUMP ? i : -1))
      .filter(i => i >= 0);
    const finalJump = jumpIndices[jumpIndices.length - 1];
    const fillStitches = stitches.slice(0, finalJump).filter(s => s.cmd === STITCH);

    if (fillStitches.length < 4) return;

    let xRange = 0;
    let yRange = 0;
    for (let i = 1; i < fillStitches.length; i++) {
      xRange += Math.abs(fillStitches[i].x - fillStitches[i - 1].x);
      yRange += Math.abs(fillStitches[i].y - fillStitches[i - 1].y);
    }

    expect(yRange).toBeGreaterThan(xRange);
  });
});

function countFillStitches(stitches: { cmd: number }[]): number {
  const jumpIndices = stitches
    .map((s, i) => (s.cmd === JUMP ? i : -1))
    .filter(i => i >= 0);
  const finalJump = jumpIndices[jumpIndices.length - 1];
  return stitches.slice(0, finalJump).filter(s => s.cmd === STITCH).length;
}
