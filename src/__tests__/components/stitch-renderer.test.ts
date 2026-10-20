import {
  hexToRgb,
  rgbLuminance,
  contrastRatio,
  renderFabricStitches,
} from '@/components/stitch-preview/stitch-renderer';
import { STITCH, JUMP } from '@/lib/processing/stitch-pipeline/types';
import type { StitchPlan } from '@/lib/processing/stitch-pipeline/types';
import type { StitchLayout } from '@/lib/stitch-renderer';

describe('hexToRgb', () => {
  it('parses black', () => {
    expect(hexToRgb('#000000')).toEqual({ r: 0, g: 0, b: 0 });
  });

  it('parses white', () => {
    expect(hexToRgb('#ffffff')).toEqual({ r: 255, g: 255, b: 255 });
  });

  it('parses red', () => {
    expect(hexToRgb('#ff0000')).toEqual({ r: 255, g: 0, b: 0 });
  });

  it('parses arbitrary color', () => {
    expect(hexToRgb('#1a2b3c')).toEqual({ r: 26, g: 43, b: 60 });
  });
});

describe('rgbLuminance', () => {
  it('returns 0 for black', () => {
    expect(rgbLuminance(0, 0, 0)).toBe(0);
  });

  it('returns 1 for white', () => {
    expect(rgbLuminance(255, 255, 255)).toBeCloseTo(1, 2);
  });

  it('weights green channel highest', () => {
    const green = rgbLuminance(0, 255, 0);
    const red = rgbLuminance(255, 0, 0);
    const blue = rgbLuminance(0, 0, 255);
    expect(green).toBeGreaterThan(red);
    expect(red).toBeGreaterThan(blue);
  });
});

describe('contrastRatio', () => {
  it('returns 0 for identical luminances', () => {
    expect(contrastRatio(0.5, 0.5)).toBe(0);
  });

  it('returns 1 for max contrast', () => {
    expect(contrastRatio(0, 1)).toBe(1);
  });

  it('handles reversed order', () => {
    expect(contrastRatio(0.8, 0.3)).toBeCloseTo(0.5, 5);
  });
});

describe('renderFabricStitches', () => {
  function mockCtx(): CanvasRenderingContext2D {
    return {
      lineJoin: '',
      lineCap: '',
      strokeStyle: '',
      lineWidth: 0,
      fillStyle: '',
      beginPath: jest.fn(),
      moveTo: jest.fn(),
      lineTo: jest.fn(),
      stroke: jest.fn(),
      ellipse: jest.fn(),
      fill: jest.fn(),
    } as unknown as CanvasRenderingContext2D;
  }

  const layout: StitchLayout = {
    tx: (x: number) => x * 2,
    ty: (y: number) => y * 2,
    scale: 2,
    lineWidth: 1.5,
  };

  it('returns hasLowContrast false for high-contrast combo', () => {
    const plan: StitchPlan = {
      blocks: [{
        color: '#000000',
        stitches: [
          { x: 0, y: 0, cmd: STITCH },
          { x: 5, y: 5, cmd: STITCH },
        ],
      }],
      width: 10,
      height: 10,
      stitchCount: 2,
      colorChanges: 0,
    };

    const { hasLowContrast } = renderFabricStitches(mockCtx(), plan, layout, '#ffffff');
    expect(hasLowContrast).toBe(false);
  });

  it('returns hasLowContrast true for white thread on white fabric', () => {
    const plan: StitchPlan = {
      blocks: [{
        color: '#ffffff',
        stitches: [
          { x: 0, y: 0, cmd: STITCH },
          { x: 5, y: 5, cmd: STITCH },
        ],
      }],
      width: 10,
      height: 10,
      stitchCount: 2,
      colorChanges: 0,
    };

    const { hasLowContrast } = renderFabricStitches(mockCtx(), plan, layout, '#ffffff');
    expect(hasLowContrast).toBe(true);
  });

  it('handles empty blocks', () => {
    const plan: StitchPlan = {
      blocks: [{
        color: '#ff0000',
        stitches: [],
      }],
      width: 0,
      height: 0,
      stitchCount: 0,
      colorChanges: 0,
    };

    const { hasLowContrast } = renderFabricStitches(mockCtx(), plan, layout, '#ffffff');
    expect(hasLowContrast).toBe(false);
  });

  it('handles multiple blocks with jump commands', () => {
    const plan: StitchPlan = {
      blocks: [
        {
          color: '#ff0000',
          stitches: [
            { x: 0, y: 0, cmd: STITCH },
            { x: 5, y: 0, cmd: STITCH },
            { x: 10, y: 0, cmd: JUMP },
            { x: 20, y: 0, cmd: STITCH },
            { x: 25, y: 0, cmd: STITCH },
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
      width: 25,
      height: 10,
      stitchCount: 6,
      colorChanges: 1,
    };

    const ctx = mockCtx();
    const { hasLowContrast } = renderFabricStitches(ctx, plan, layout, '#ffffff');
    expect(hasLowContrast).toBe(false);
    expect(ctx.stroke).toHaveBeenCalled();
  });

  it('preserves saturated gold against light fabric', () => {
    const plan: StitchPlan = {
      blocks: [{
        color: '#f0bd52',
        stitches: [
          { x: 0, y: 0, cmd: STITCH },
          { x: 5, y: 0, cmd: STITCH },
          { x: 10, y: 0, cmd: STITCH },
        ],
      }],
      width: 10,
      height: 10,
      stitchCount: 3,
      colorChanges: 0,
    };
    const ctx = mockCtx();
    const strokes: string[] = [];
    (ctx.stroke as jest.Mock).mockImplementation(() => {
      strokes.push(ctx.strokeStyle as string);
    });

    const result = renderFabricStitches(ctx, plan, layout, '#ede8df');

    expect(result.hasLowContrast).toBe(true);
    expect(strokes).toContain('#f0bd52');
    expect(strokes).toContain('rgba(255, 235, 128, 0.12)');
    expect(strokes).not.toContain('rgba(235, 225, 200, 0.5)');
  });

  it('uses stronger shadow strokes for white-on-white (low contrast)', () => {
    const plan: StitchPlan = {
      blocks: [{
        color: '#ffffff',
        stitches: [
          { x: 0, y: 0, cmd: STITCH },
          { x: 5, y: 0, cmd: STITCH },
          { x: 10, y: 0, cmd: STITCH },
        ],
      }],
      width: 10,
      height: 10,
      stitchCount: 3,
      colorChanges: 0,
    };

    const ctx = mockCtx();
    const strokes: string[] = [];
    const originalStroke = ctx.stroke as jest.Mock;
    originalStroke.mockImplementation(() => {
      strokes.push(ctx.strokeStyle as string);
    });

    renderFabricStitches(ctx, plan, layout, '#ffffff');

    const hasWarmHighlight = strokes.some(s => s === 'rgba(235, 225, 200, 0.5)');
    expect(hasWarmHighlight).toBe(true);
  });

  it('keeps white thread visually white on cream fabric', () => {
    const plan: StitchPlan = {
      blocks: [{
        color: '#ffffff',
        stitches: [
          { x: 0, y: 0, cmd: STITCH },
          { x: 5, y: 0, cmd: STITCH },
          { x: 10, y: 0, cmd: STITCH },
        ],
      }],
      width: 10,
      height: 10,
      stitchCount: 3,
      colorChanges: 0,
    };

    const ctx = mockCtx();
    const strokes: string[] = [];
    const originalStroke = ctx.stroke as jest.Mock;
    originalStroke.mockImplementation(() => {
      strokes.push(ctx.strokeStyle as string);
    });

    const { hasLowContrast } = renderFabricStitches(ctx, plan, layout, '#ede8df');

    expect(hasLowContrast).toBe(true);
    expect(strokes).toContain('rgba(255, 255, 255, 0.82)');
    expect(strokes).not.toContain('rgba(235, 225, 200, 0.5)');
  });

  it('detects fill blocks and draws needle points', () => {
    const stitches: StitchPlan['blocks'][number]['stitches'] = [];
    for (let row = 0; row < 30; row++) {
      stitches.push({ x: 0, y: row * 2, cmd: JUMP });
      for (let col = 0; col < 5; col++) {
        stitches.push({ x: col * 2, y: row * 2, cmd: STITCH });
      }
    }

    const plan: StitchPlan = {
      blocks: [{ color: '#ff0000', stitches }],
      width: 20,
      height: 20,
      stitchCount: 100,
      colorChanges: 0,
    };

    const ctx = mockCtx();
    renderFabricStitches(ctx, plan, layout, '#ffffff');
    expect(ctx.ellipse).toHaveBeenCalled();
  });
});
