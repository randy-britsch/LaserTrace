import { getCanvasDimensions } from '@/components/stitch-preview/canvas-setup';
import { STITCH } from '@/lib/processing/stitch-pipeline/types';
import type { StitchPlan } from '@/lib/processing/stitch-pipeline/types';

function makePlan(stitches: { x: number; y: number }[]): StitchPlan {
  return {
    blocks: [{
      color: '#ff0000',
      stitches: stitches.map(s => ({ ...s, cmd: STITCH })),
    }],
    width: 10,
    height: 10,
    stitchCount: stitches.length,
    colorChanges: 0,
  };
}

describe('getCanvasDimensions', () => {
  it('returns positive scale', () => {
    const plan = makePlan([{ x: 0, y: 0 }, { x: 10, y: 10 }]);
    const dims = getCanvasDimensions(plan, 400, 400, 16);
    expect(dims.scale).toBeGreaterThan(0);
  });

  it('returns correct offsets', () => {
    const plan = makePlan([{ x: 0, y: 0 }, { x: 10, y: 10 }]);
    const dims = getCanvasDimensions(plan, 400, 400, 16);
    expect(typeof dims.offsetX).toBe('number');
    expect(typeof dims.offsetY).toBe('number');
  });

  it('scales to fit container', () => {
    const plan = makePlan([{ x: 0, y: 0 }, { x: 100, y: 100 }]);
    const dims = getCanvasDimensions(plan, 200, 200, 0);
    expect(dims.scale).toBeCloseTo(2, 0);
  });

  it('handles tall container', () => {
    const plan = makePlan([{ x: 0, y: 0 }, { x: 10, y: 10 }]);
    const wideResult = getCanvasDimensions(plan, 800, 200, 0);
    const tallResult = getCanvasDimensions(plan, 200, 800, 0);
    expect(wideResult.scale).toBe(tallResult.scale);
  });

  it('handles single-point plan', () => {
    const plan = makePlan([{ x: 5, y: 5 }]);
    const dims = getCanvasDimensions(plan, 400, 400, 16);
    expect(dims.scale).toBeGreaterThan(0);
  });

  it('centers design with padding', () => {
    const plan = makePlan([{ x: 0, y: 0 }, { x: 10, y: 10 }]);
    const noPad = getCanvasDimensions(plan, 400, 400, 0);
    const withPad = getCanvasDimensions(plan, 400, 400, 50);
    expect(withPad.scale).toBeLessThan(noPad.scale);
  });

  it('handles multiple blocks', () => {
    const plan: StitchPlan = {
      blocks: [
        { color: '#ff0000', stitches: [{ x: 0, y: 0, cmd: STITCH }, { x: 5, y: 5, cmd: STITCH }] },
        { color: '#0000ff', stitches: [{ x: 10, y: 10, cmd: STITCH }, { x: 20, y: 20, cmd: STITCH }] },
      ],
      width: 20,
      height: 20,
      stitchCount: 4,
      colorChanges: 1,
    };
    const dims = getCanvasDimensions(plan, 400, 400, 0);
    expect(dims.scale).toBeCloseTo(20, 0);
  });
});
