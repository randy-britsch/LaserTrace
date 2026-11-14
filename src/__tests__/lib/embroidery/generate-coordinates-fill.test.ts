import { generateStitchCoordinates } from '@/lib/embroidery/generate-coordinates';
import type { StitchPlan } from '@/lib/embroidery/stitch-plan';

function planWithFill(operationOverrides: Partial<StitchPlan['operations'][number]> = {}): StitchPlan {
  const fillOp: StitchPlan['operations'][number] = {
    id: 'fill-1',
    type: 'fill',
    objectId: 'obj-1',
    colorHex: '#111111',
    geometry: {
      pathData: 'M 0 0 L 20 0 L 20 10 L 0 10 Z',
      bounds: { x: 10, y: 5, width: 20, height: 10 },
    },
    stitchSettings: {},
    estimatedStitches: 100,
    warnings: [],
    ...operationOverrides,
  };

  return {
    id: 'plan-fill',
    sourceObjectIds: ['obj-1'],
    widthMm: 120,
    heightMm: 80,
    units: 'mm',
    threadPalette: [{ id: 'thread-1', colorHex: '#111111' }],
    operations: [fillOp],
    summary: {
      operationCount: 1,
      fillCount: 1,
      satinCount: 0,
      runningCount: 0,
      colorChangeCount: 0,
      trimCount: 0,
      estimatedStitchCount: 100,
      estimatedThreadChanges: 0,
    },
    warnings: [],
  };
}

describe('generate-stitch-coordinates fill routing', () => {
  it('applies fill density once when choosing the scanline spacing', () => {
    const coords = generateStitchCoordinates(planWithFill({
      stitchSettings: { density: 0.9, angleDeg: 0 },
    }), {
      defaultFillSpacingMm: 0.8,
      minFillSpacingMm: 0.2,
    });
    const rows = [...new Set(coords.commands
      .filter((command) => command.type === 'stitch')
      .map((command) => command.y))].sort((a, b) => a - b);

    expect(rows.length).toBeGreaterThan(10);
    expect(rows[1] - rows[0]).toBeCloseTo(0.4, 2);
  });

  it('routes fill operations through serpentine generation with jump to first row', () => {
    const coords = generateStitchCoordinates(planWithFill());

    expect(coords.commands[0]?.type).toBe('jump');
    expect(coords.commands.some((command) => command.type === 'stitch')).toBe(true);
  });

  it('respects operation fill angle when provided', () => {
    const withAngle0 = generateStitchCoordinates(planWithFill({ stitchSettings: { angleDeg: 0 } }));
    const withAngle90 = generateStitchCoordinates(planWithFill({ stitchSettings: { angleDeg: 90 } }));

    const firstStitches0 = withAngle0.commands.filter((command) => command.type === 'stitch').slice(0, 6);
    const firstStitches90 = withAngle90.commands.filter((command) => command.type === 'stitch').slice(0, 6);

    const xSpread0 = Math.max(...firstStitches0.map((point) => point.x)) - Math.min(...firstStitches0.map((point) => point.x));
    const xSpread90 = Math.max(...firstStitches90.map((point) => point.x)) - Math.min(...firstStitches90.map((point) => point.x));

    expect(xSpread0).toBeGreaterThan(xSpread90);
  });

  it('respects max fill stitch length option', () => {
    const coords = generateStitchCoordinates(planWithFill(), {
      maxFillStitchLengthMm: 1.5,
      fillEdgeMarginMm: 0,
      defaultFillSpacingMm: 1,
    });

    const stitches = coords.commands.filter((command) => command.type === 'stitch' && command.sourceOperationId === 'fill-1');
    for (let i = 1; i < stitches.length; i++) {
      const a = stitches[i - 1];
      const b = stitches[i];
      if (Math.abs(a.y - b.y) > 1e-6) continue;
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThanOrEqual(1.51);
    }
  });

  it('adds bounds-only fill warning when pathData exists', () => {
    const coords = generateStitchCoordinates(planWithFill());
    expect(coords.warnings.some((warning) => warning.includes('fill generated from bounds approximation'))).toBe(true);
  });

  it('does not alter satin/running approximations', () => {
    const plan: StitchPlan = {
      id: 'plan-mixed',
      sourceObjectIds: ['a', 'b'],
      widthMm: 100,
      heightMm: 100,
      units: 'mm',
      threadPalette: [{ id: 'thread-1', colorHex: '#111111' }],
      operations: [
        {
          id: 'run-1',
          type: 'running',
          objectId: 'a',
          colorHex: '#111111',
          geometry: {
            points: [{ x: 0, y: 0 }, { x: 20, y: 0 }],
          },
          stitchSettings: {},
          estimatedStitches: 20,
          warnings: [],
        },
        {
          id: 'sat-1',
          type: 'satin',
          objectId: 'b',
          colorHex: '#111111',
          geometry: {
            pathData: 'M 10 10 L 40 10 L 40 14 L 10 14 Z',
            bounds: { x: 10, y: 10, width: 30, height: 4 },
          },
          stitchSettings: {},
          estimatedStitches: 100,
          warnings: [],
        },
      ],
      summary: {
        operationCount: 2,
        fillCount: 0,
        satinCount: 1,
        runningCount: 1,
        colorChangeCount: 0,
        trimCount: 0,
        estimatedStitchCount: 120,
        estimatedThreadChanges: 0,
      },
      warnings: [],
    };

    const coords = generateStitchCoordinates(plan);
    expect(coords.warnings.some((warning) => warning.includes('satin bounds approximation skipped'))).toBe(true);
    expect(coords.commands.some((command) => command.sourceOperationId === 'run-1' && command.type === 'stitch')).toBe(true);
  });
});
