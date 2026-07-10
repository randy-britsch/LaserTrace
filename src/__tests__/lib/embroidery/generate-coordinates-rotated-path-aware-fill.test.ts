import { generateStitchCoordinates } from '@/lib/embroidery/generate-coordinates';
import type { StitchPlan } from '@/lib/embroidery/stitch-plan';

function planWithRotatedFill(pathData = 'M 0 0 L 20 0 L 20 10 L 0 10 Z'): StitchPlan {
  return {
    id: 'plan-rotated-path-aware',
    sourceObjectIds: ['obj-1'],
    widthMm: 120,
    heightMm: 80,
    units: 'mm',
    threadPalette: [{ id: 'thread-1', colorHex: '#111111' }],
    operations: [
      {
        id: 'fill-1',
        type: 'fill',
        objectId: 'obj-1',
        colorHex: '#111111',
        geometry: {
          pathData,
          bounds: { x: 10, y: 5, width: 20, height: 10 },
        },
        stitchSettings: { angleDeg: 45 },
        estimatedStitches: 100,
        warnings: [],
      },
    ],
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

describe('generate-stitch-coordinates rotated path-aware fill', () => {
  it('path-aware non-zero angle does not fallback solely due to angle', () => {
    const coords = generateStitchCoordinates(planWithRotatedFill(), {
      pathAwareFill: true,
      defaultFillSpacingMm: 2,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
    });

    expect(coords.commands.some((command) => command.type === 'stitch')).toBe(true);
    expect(coords.warnings.some((warning) => warning.includes('supports 0-degree fill only'))).toBe(false);
  });

  it('still falls back for unsupported path command with warning', () => {
    const coords = generateStitchCoordinates(planWithRotatedFill('M 0 0 A 10 10 0 0 1 20 0 Z'), {
      pathAwareFill: true,
      defaultFillSpacingMm: 2,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
    });

    expect(coords.warnings.some((warning) => warning.includes('Unsupported path command'))).toBe(true);
    expect(coords.warnings.some((warning) => warning.includes('used bounds-based fill fallback'))).toBe(true);
  });
});
