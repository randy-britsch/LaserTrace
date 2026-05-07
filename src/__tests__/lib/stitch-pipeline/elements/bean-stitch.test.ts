import { BeanStitchElement } from '@/lib/processing/stitch-pipeline/elements/bean-stitch';
import { RunningStitchElement } from '@/lib/processing/stitch-pipeline/elements/running-stitch';
import { STITCH, JUMP, TRIM } from '@/lib/processing/stitch-pipeline/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import type { Point } from '@/lib/processing/svg-path';

const settings = { ...DEFAULT_EMBROIDERY_SETTINGS, runningStitchLength: 2.5 };

describe('BeanStitchElement', () => {
  it('output has ~3x the stitch count of equivalent running stitch (triple stitch pattern)', () => {
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 25, y: 0 },
    ];

    const runner = new RunningStitchElement([line], '#000');
    const runStitches = runner.digitize(settings);
    const runStitchCount = runStitches.filter(s => s.cmd === STITCH).length;

    const bean = new BeanStitchElement([line], '#000');
    const beanStitches = bean.digitize(settings);
    const beanStitchCount = beanStitches.filter(s => s.cmd === STITCH).length;

    // Bean stitch triples each segment: for N anchors, we get 1 + (N-1)*3 stitches
    // Running stitch produces N anchors; bean produces 1 + (N-1)*3
    // Ratio should be close to 3x minus a small constant for the first stitch
    expect(beanStitchCount).toBeGreaterThan(runStitchCount * 2);
    expect(beanStitchCount).toBeLessThanOrEqual(runStitchCount * 3 + 1);
  });

  it('pattern is: forward, back, forward for each segment', () => {
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    const bean = new BeanStitchElement([line], '#000');
    const stitches = bean.digitize(settings);

    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    expect(stitchOnly.length).toBeGreaterThanOrEqual(4);

    // After the first anchor, each group of 3 should be: forward, back, forward
    // Starting from index 1 (skipping first anchor), check triplet pattern
    for (let i = 1; i + 2 < stitchOnly.length; i += 3) {
      const forward1 = stitchOnly[i];
      const back = stitchOnly[i + 1];
      const forward2 = stitchOnly[i + 2];

      // forward1 and forward2 should be at the same position
      expect(forward1.x).toBeCloseTo(forward2.x, 5);
      expect(forward1.y).toBeCloseTo(forward2.y, 5);

      // back should be at the previous anchor position (different from forward)
      // back.x should equal the anchor before forward1
      const prevAnchor = i > 1 ? stitchOnly[i - 1] : stitchOnly[0];
      expect(back.x).toBeCloseTo(prevAnchor.x, 5);
      expect(back.y).toBeCloseTo(prevAnchor.y, 5);
    }
  });

  it('JUMP commands pass through unchanged', () => {
    const line1: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    const line2: Point[] = [
      { x: 50, y: 50 },
      { x: 60, y: 50 },
    ];
    const bean = new BeanStitchElement([line1, line2], '#000');
    const stitches = bean.digitize(settings);

    // There should be TRIM and JUMP between the two polylines
    const trimCount = stitches.filter(s => s.cmd === TRIM).length;
    const jumpCount = stitches.filter(s => s.cmd === JUMP).length;
    expect(trimCount).toBeGreaterThanOrEqual(1);
    expect(jumpCount).toBeGreaterThanOrEqual(1);
  });

  it('empty input returns empty', () => {
    const bean = new BeanStitchElement([], '#000');
    const stitches = bean.digitize(settings);
    expect(stitches).toHaveLength(0);
  });

  it('single point polyline returns empty', () => {
    const bean = new BeanStitchElement([[{ x: 5, y: 5 }]], '#000');
    const stitches = bean.digitize(settings);
    expect(stitches).toHaveLength(0);
  });

  it('all output coordinates are finite', () => {
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 30, y: 40 },
      { x: 60, y: 0 },
    ];
    const bean = new BeanStitchElement([line], '#000');
    const stitches = bean.digitize(settings);

    expect(stitches.length).toBeGreaterThan(0);
    for (const s of stitches) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
    }
  });

  it('bean stitch resets after JUMP (no back-stitch across jumps)', () => {
    const line1: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    const line2: Point[] = [
      { x: 50, y: 50 },
      { x: 60, y: 50 },
    ];
    const bean = new BeanStitchElement([line1, line2], '#000');
    const stitches = bean.digitize(settings);

    // Find JUMP index; the stitch after JUMP should not reference coordinates from line1
    const jumpIdx = stitches.findIndex(s => s.cmd === JUMP);
    if (jumpIdx >= 0 && jumpIdx + 1 < stitches.length) {
      const afterJump = stitches[jumpIdx + 1];
      // After jump, coordinates should be in line2's vicinity (x around 50-60)
      expect(afterJump.x).toBeGreaterThanOrEqual(49);
      expect(afterJump.x).toBeLessThanOrEqual(61);
    }
  });
});
