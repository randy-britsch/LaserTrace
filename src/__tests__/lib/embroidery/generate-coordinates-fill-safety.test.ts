import { generateStitchCoordinates } from '@/lib/embroidery/generate-coordinates';
import type { StitchPlan } from '@/lib/embroidery/stitch-plan';

function bigFillPlan(): StitchPlan {
  return {
    id: 'plan-fill-safety',
    sourceObjectIds: ['obj-1'],
    widthMm: 400,
    heightMm: 400,
    units: 'mm',
    threadPalette: [{ id: 'thread-1', colorHex: '#1f4b7a' }],
    operations: [
      {
        id: 'fill-1',
        type: 'fill',
        objectId: 'obj-1',
        colorHex: '#1f4b7a',
        geometry: {
          pathData: 'M 0 0 L 200 0 L 200 200 L 0 200',
          bounds: { x: 0, y: 0, width: 200, height: 200 },
        },
        stitchSettings: {
          density: 0.42,
          angleDeg: 45,
        },
        estimatedStitches: 250000,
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
      estimatedStitchCount: 250000,
      estimatedThreadChanges: 0,
    },
    warnings: [],
  };
}

describe('generate-stitch-coordinates fill safety', () => {
  it('reduces pathological fill command counts below the configured cap', () => {
    const coords = generateStitchCoordinates(bigFillPlan(), {
      pathAwareFill: true,
      defaultFillSpacingMm: 0.4,
      defaultFillAngleDeg: 45,
      maxCoordinateCommands: 75000,
    });

    expect(coords.summary.commandCount).toBeLessThanOrEqual(75000);
    expect(coords.warnings.some((warning) => warning.includes('fill spacing'))).toBe(true);
  });

  it('fails with a controlled error when the hard coordinate cap is exceeded', () => {
    expect(() => generateStitchCoordinates(bigFillPlan(), {
      pathAwareFill: false,
      defaultFillSpacingMm: 0.4,
      maxCoordinateCommands: 100,
    })).toThrow(/coordinate command limit/i);
  });

  // Regression: a compound logo-flat path (many rings) over-generates points
  // beyond the conservative pre-check estimate, so the post-generation
  // per-object cap retry fires. That retry path calls roundTo; previously
  // roundTo was undefined in this module, throwing "roundTo is not defined"
  // and aborting the whole pipeline (0 stitches) for real wordmarks.
  it('recovers via the post-generation cap retry without throwing for compound fills', () => {
    const ringParts: string[] = [];
    for (let i = 0; i < 80; i++) {
      const x = 5 + (i % 10) * 18;
      const y = 5 + Math.floor(i / 10) * 18;
      ringParts.push(`M ${x} ${y} L ${x + 14} ${y} L ${x + 14} ${y + 14} L ${x} ${y + 14} Z`);
    }
    const compoundPlan: StitchPlan = {
      id: 'plan-compound-fill',
      sourceObjectIds: ['obj-1'],
      widthMm: 200,
      heightMm: 200,
      units: 'mm',
      threadPalette: [{ id: 'thread-1', colorHex: '#000000' }],
      operations: [
        {
          id: 'op-0',
          type: 'fill',
          objectId: 'obj-1',
          colorHex: '#000000',
          geometry: {
            pathData: ringParts.join(' '),
            bounds: { x: 0, y: 0, width: 190, height: 160 },
          },
          stitchSettings: { density: 0.45, angleDeg: 0 },
          estimatedStitches: 1000,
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
        estimatedStitchCount: 1000,
        estimatedThreadChanges: 0,
      },
      warnings: [],
    };

    let coords!: ReturnType<typeof generateStitchCoordinates>;
    expect(() => {
      coords = generateStitchCoordinates(compoundPlan, {
        pathAwareFill: true,
        defaultFillSpacingMm: 0.4,
        defaultFillAngleDeg: 0,
        maxEstimatedFillStitchesPerObject: 200,
        maxEstimatedFillStitchesTotal: 100000,
        minFillSpacingMm: 0.4,
        maxCoordinateCommands: 1_000_000,
      });
    }).not.toThrow();

    expect(coords.summary.commandCount).toBeGreaterThan(0);
    expect(
      coords.warnings.some((warning) =>
        warning.includes('after actual stitch count exceeded safety cap'),
      ),
    ).toBe(true);
  });
});
