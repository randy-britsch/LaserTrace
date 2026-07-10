import type { StitchPlan } from '@/lib/embroidery/stitch-plan';
import { generateStitchCoordinates } from '@/lib/embroidery/generate-coordinates';

describe('stitch-coordinate plan schema', () => {
  it('creates coordinate plan schema', () => {
    const plan: StitchPlan = {
      id: 'plan-1',
      sourceObjectIds: ['obj-1'],
      widthMm: 100,
      heightMm: 80,
      units: 'mm',
      threadPalette: [{ id: 'thread-1', colorHex: '#111111' }],
      operations: [
        {
          id: 'op-1',
          type: 'running',
          objectId: 'obj-1',
          colorHex: '#111111',
          geometry: {
            points: [{ x: 0, y: 0 }, { x: 20, y: 0 }],
          },
          stitchSettings: { stitchLengthMm: 2.5 },
          estimatedStitches: 8,
          warnings: [],
        },
      ],
      summary: {
        operationCount: 1,
        fillCount: 0,
        satinCount: 0,
        runningCount: 1,
        colorChangeCount: 0,
        trimCount: 0,
        estimatedStitchCount: 8,
        estimatedThreadChanges: 0,
      },
      warnings: [],
    };

    const coordinatePlan = generateStitchCoordinates(plan);

    expect(coordinatePlan).toEqual(expect.objectContaining({
      id: expect.any(String),
      units: 'mm',
      widthMm: expect.any(Number),
      heightMm: expect.any(Number),
      threadPalette: expect.any(Array),
      commands: expect.any(Array),
      summary: expect.objectContaining({
        commandCount: expect.any(Number),
        stitchCount: expect.any(Number),
        jumpCount: expect.any(Number),
        trimCount: expect.any(Number),
        colorChangeCount: expect.any(Number),
        stopCount: expect.any(Number),
        threadChanges: expect.any(Number),
      }),
      warnings: expect.any(Array),
    }));
  });
});
