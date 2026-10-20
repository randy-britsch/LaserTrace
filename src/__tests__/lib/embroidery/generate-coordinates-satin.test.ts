import { generateStitchCoordinates } from '@/lib/embroidery/generate-coordinates';
import type { StitchPlan } from '@/lib/embroidery/stitch-plan';

function planWithSatin(
  bounds: { x: number; y: number; width: number; height: number },
  pathData?: string,
): StitchPlan {
  return {
    id: 'plan-satin',
    sourceObjectIds: ['obj-1'],
    widthMm: 120,
    heightMm: 80,
    units: 'mm',
    threadPalette: [{ id: 'thread-1', colorHex: '#111111' }],
    operations: [
      {
        id: 'sat-1',
        type: 'satin',
        objectId: 'obj-1',
        colorHex: '#111111',
        geometry: {
          ...(pathData ? { pathData } : {}),
          bounds,
        },
        stitchSettings: {},
        estimatedStitches: 100,
        warnings: [],
      },
    ],
    summary: {
      operationCount: 1,
      fillCount: 0,
      satinCount: 1,
      runningCount: 0,
      colorChangeCount: 0,
      trimCount: 0,
      estimatedStitchCount: 100,
      estimatedThreadChanges: 0,
    },
    warnings: [],
  };
}

describe('generate-stitch-coordinates satin routing', () => {
  it('routes satin operations through alternating satin generation', () => {
    const coords = generateStitchCoordinates(planWithSatin({ x: 10, y: 5, width: 20, height: 4 }));

    const satinStitches = coords.commands.filter(
      (command) => command.type === 'stitch' && command.sourceOperationId === 'sat-1',
    );

    expect(coords.commands[0]?.type).toBe('jump');
    expect(satinStitches.length).toBeGreaterThan(6);

    for (let i = 0; i < Math.min(8, satinStitches.length - 1); i += 2) {
      expect(satinStitches[i].y).not.toBe(satinStitches[i + 1].y);
    }
  });

  it('warns when satin is too wide', () => {
    const coords = generateStitchCoordinates(planWithSatin({ x: 0, y: 0, width: 20, height: 12 }), {
      maxSatinStitchWidthMm: 8,
    });

    expect(coords.warnings.some((warning) => warning.includes('satin is too wide'))).toBe(true);
  });

  it('warns when satin is too narrow', () => {
    const coords = generateStitchCoordinates(planWithSatin({ x: 0, y: 0, width: 20, height: 0.6 }), {
      minSatinStitchWidthMm: 0.8,
    });

    expect(coords.warnings.some((warning) => warning.includes('satin is too narrow'))).toBe(true);
  });

  it('skips path-backed satin when path-aware fill is disabled', () => {
    const coords = generateStitchCoordinates(
      planWithSatin({ x: 0, y: 0, width: 20, height: 4 }, 'M 0 0 L 20 0 L 20 4 L 0 4 Z'),
    );

    expect(coords.commands.some(command => command.sourceOperationId === 'sat-1' && command.type === 'stitch')).toBe(false);
    expect(coords.warnings.some(warning => warning.includes('satin bounds approximation skipped'))).toBe(true);
  });

  it('clips path-backed satin fallback stitches to the source path', () => {
    const coords = generateStitchCoordinates(
      planWithSatin({ x: 0, y: 0, width: 20, height: 10 }, 'M 0 0 L 20 0 L 0 10 Z'),
      { pathAwareFill: true, defaultFillSpacingMm: 1, fillEdgeMarginMm: 0 },
    );
    const stitches = coords.commands.filter(
      command => command.type === 'stitch' && command.sourceOperationId === 'sat-1',
    );

    expect(stitches.length).toBeGreaterThan(0);
    expect(stitches.every(command => command.x / 20 + command.y / 10 <= 1.001)).toBe(true);
    expect(coords.warnings.some(warning => warning.includes('satin path skipped'))).toBe(false);
  });

  it('does not change fill/running behavior', () => {
    const plan: StitchPlan = {
      id: 'plan-mixed',
      sourceObjectIds: ['f', 'r'],
      widthMm: 100,
      heightMm: 80,
      units: 'mm',
      threadPalette: [{ id: 'thread-1', colorHex: '#111111' }],
      operations: [
        {
          id: 'fill-1',
          type: 'fill',
          objectId: 'f',
          colorHex: '#111111',
          geometry: {
            pathData: 'M 0 0 L 20 0 L 20 10 L 0 10 Z',
            bounds: { x: 5, y: 5, width: 20, height: 10 },
          },
          stitchSettings: {},
          estimatedStitches: 100,
          warnings: [],
        },
        {
          id: 'run-1',
          type: 'running',
          objectId: 'r',
          colorHex: '#111111',
          geometry: {
            points: [{ x: 0, y: 40 }, { x: 30, y: 40 }],
          },
          stitchSettings: {},
          estimatedStitches: 20,
          warnings: [],
        },
      ],
      summary: {
        operationCount: 2,
        fillCount: 1,
        satinCount: 0,
        runningCount: 1,
        colorChangeCount: 0,
        trimCount: 0,
        estimatedStitchCount: 120,
        estimatedThreadChanges: 0,
      },
      warnings: [],
    };

    const coords = generateStitchCoordinates(plan);
    expect(coords.warnings.some((warning) => warning.includes('fill generated from bounds approximation'))).toBe(true);
    expect(coords.commands.some((command) => command.sourceOperationId === 'run-1' && command.type === 'stitch')).toBe(true);
  });
});
