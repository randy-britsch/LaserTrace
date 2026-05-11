import { fitPlanToCanvas, renderStitches } from '@/lib/stitch-renderer';
import { STITCH, JUMP } from '@/lib/processing/stitch';
import type { StitchPlan } from '@/lib/processing/stitch';

function makePlan(overrides: Partial<StitchPlan> = {}): StitchPlan {
  return {
    blocks: [{
      color: '#ff0000',
      stitches: [
        { x: 0, y: 0, cmd: STITCH },
        { x: 10, y: 0, cmd: STITCH },
        { x: 10, y: 10, cmd: STITCH },
        { x: 0, y: 10, cmd: STITCH },
      ],
    }],
    width: 10,
    height: 10,
    stitchCount: 4,
    colorChanges: 0,
    ...overrides,
  };
}

describe('fitPlanToCanvas', () => {
  it('returns tx and ty transform functions', () => {
    const layout = fitPlanToCanvas(makePlan(), 400, 400);
    expect(typeof layout.tx).toBe('function');
    expect(typeof layout.ty).toBe('function');
  });

  it('returns positive scale', () => {
    const layout = fitPlanToCanvas(makePlan(), 400, 400);
    expect(layout.scale).toBeGreaterThan(0);
  });

  it('returns positive lineWidth', () => {
    const layout = fitPlanToCanvas(makePlan(), 400, 400);
    expect(layout.lineWidth).toBeGreaterThanOrEqual(1.5);
  });

  it('centers the design', () => {
    const layout = fitPlanToCanvas(makePlan(), 400, 400, 0);
    const centerX = layout.tx(5);
    expect(centerX).toBeCloseTo(200, 0);
  });

  it('respects padding', () => {
    const noPad = fitPlanToCanvas(makePlan(), 400, 400, 0);
    const withPad = fitPlanToCanvas(makePlan(), 400, 400, 50);
    expect(withPad.scale).toBeLessThan(noPad.scale);
  });

  it('handles rectangular canvas', () => {
    const layout = fitPlanToCanvas(makePlan(), 800, 200);
    expect(layout.scale).toBeGreaterThan(0);
    const left = layout.tx(0);
    const right = layout.tx(10);
    expect(right).toBeGreaterThan(left);
  });

  it('handles single-point plan', () => {
    const plan: StitchPlan = {
      blocks: [{ color: '#000', stitches: [{ x: 5, y: 5, cmd: STITCH }] }],
      width: 0,
      height: 0,
      stitchCount: 1,
      colorChanges: 0,
    };
    const layout = fitPlanToCanvas(plan, 400, 400);
    expect(layout.scale).toBeGreaterThan(0);
  });

  it('handles empty blocks without crashing', () => {
    const plan: StitchPlan = {
      blocks: [{ color: '#000', stitches: [] }],
      width: 0,
      height: 0,
      stitchCount: 0,
      colorChanges: 0,
    };
    expect(() => fitPlanToCanvas(plan, 400, 400)).not.toThrow();
  });
});

describe('renderStitches', () => {
  function mockCtx(): CanvasRenderingContext2D {
    return {
      strokeStyle: '',
      lineWidth: 0,
      lineCap: '',
      lineJoin: '',
      fillStyle: '',
      beginPath: jest.fn(),
      moveTo: jest.fn(),
      lineTo: jest.fn(),
      stroke: jest.fn(),
      arc: jest.fn(),
      fill: jest.fn(),
      save: jest.fn(),
      restore: jest.fn(),
      setLineDash: jest.fn(),
    } as unknown as CanvasRenderingContext2D;
  }

  const layout = {
    tx: (x: number) => x * 10,
    ty: (y: number) => y * 10,
    lineWidth: 2,
    scale: 10,
  };

  it('draws stitch segments', () => {
    const ctx = mockCtx();
    renderStitches(ctx, makePlan(), layout);
    expect(ctx.beginPath).toHaveBeenCalled();
    expect(ctx.lineTo).toHaveBeenCalled();
    expect(ctx.stroke).toHaveBeenCalled();
  });

  it('skips empty blocks', () => {
    const ctx = mockCtx();
    const plan: StitchPlan = {
      blocks: [{ color: '#000', stitches: [] }],
      width: 0, height: 0, stitchCount: 0, colorChanges: 0,
    };
    renderStitches(ctx, plan, layout);
    expect(ctx.beginPath).not.toHaveBeenCalled();
  });

  it('renders jump stitches when showJumps is true', () => {
    const ctx = mockCtx();
    const plan: StitchPlan = {
      blocks: [{
        color: '#ff0000',
        stitches: [
          { x: 0, y: 0, cmd: STITCH },
          { x: 5, y: 0, cmd: STITCH },
          { x: 20, y: 0, cmd: JUMP },
          { x: 25, y: 0, cmd: STITCH },
        ],
      }],
      width: 25, height: 1, stitchCount: 3, colorChanges: 0,
    };
    renderStitches(ctx, plan, layout, { showJumps: true });
    expect(ctx.save).toHaveBeenCalled();
    expect(ctx.setLineDash).toHaveBeenCalledWith([2, 3]);
    expect(ctx.restore).toHaveBeenCalled();
  });

  it('renders dots when showDots is true', () => {
    const ctx = mockCtx();
    renderStitches(ctx, makePlan(), layout, { showDots: true });
    expect(ctx.arc).toHaveBeenCalled();
    expect(ctx.fill).toHaveBeenCalled();
  });

  it('applies rowSkip for dense fill blocks', () => {
    const stitches: StitchPlan['blocks'][number]['stitches'] = [];
    for (let row = 0; row < 30; row++) {
      stitches.push({ x: 0, y: row, cmd: JUMP });
      for (let col = 0; col < 5; col++) {
        stitches.push({ x: col, y: row, cmd: STITCH });
      }
    }
    const plan: StitchPlan = {
      blocks: [{ color: '#ff0000', stitches }],
      width: 5, height: 30, stitchCount: 150, colorChanges: 0,
    };
    const ctx1 = mockCtx();
    renderStitches(ctx1, plan, layout, { rowSkip: 1 });
    const calls1 = (ctx1.lineTo as jest.Mock).mock.calls.length;

    const ctx2 = mockCtx();
    renderStitches(ctx2, plan, layout, { rowSkip: 3 });
    const calls2 = (ctx2.lineTo as jest.Mock).mock.calls.length;

    expect(calls2).toBeLessThan(calls1);
  });

  it('handles multiple blocks', () => {
    const ctx = mockCtx();
    const plan: StitchPlan = {
      blocks: [
        {
          color: '#ff0000',
          stitches: [
            { x: 0, y: 0, cmd: STITCH },
            { x: 5, y: 0, cmd: STITCH },
          ],
        },
        {
          color: '#0000ff',
          stitches: [
            { x: 0, y: 10, cmd: STITCH },
            { x: 5, y: 10, cmd: STITCH },
          ],
        },
      ],
      width: 5, height: 10, stitchCount: 4, colorChanges: 1,
    };
    renderStitches(ctx, plan, layout);
    expect(ctx.stroke).toHaveBeenCalled();
  });
});
