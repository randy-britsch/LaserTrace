import { createStitchPlan } from '@/lib/embroidery/plan-stitches';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function makeObject(id: string, role: EmbroideryObject['role'], hex: string): EmbroideryObject {
  return {
    id,
    source: { kind: 'svg-path' },
    role,
    color: { hex },
    geometry: {
      pathData: 'M 0 0 L 10 0 L 10 10 L 0 10 Z',
      bounds: { x: 0, y: 0, width: 10, height: 10 },
      areaMm2: 100,
      minWidthMm: 10,
      maxWidthMm: 10,
    },
    stitch: { density: 0.45, stitchAngle: 45, underlay: true },
    warnings: [],
  };
}

describe('stitch-plan schema', () => {
  it('returns stable StitchPlan schema', () => {
    const plan = createStitchPlan([
      makeObject('a', 'fill', '#111111'),
      makeObject('b', 'satin', '#111111'),
      makeObject('c', 'running', '#222222'),
    ], {
      widthMm: 100,
      heightMm: 100,
      trimDistanceMm: 8,
      groupByColor: true,
    });

    expect(plan).toEqual(expect.objectContaining({
      id: expect.any(String),
      sourceObjectIds: expect.any(Array),
      widthMm: expect.any(Number),
      heightMm: expect.any(Number),
      units: 'mm',
      threadPalette: expect.any(Array),
      operations: expect.any(Array),
      summary: expect.objectContaining({
        operationCount: expect.any(Number),
        fillCount: expect.any(Number),
        satinCount: expect.any(Number),
        runningCount: expect.any(Number),
        colorChangeCount: expect.any(Number),
        trimCount: expect.any(Number),
        estimatedStitchCount: expect.any(Number),
        estimatedThreadChanges: expect.any(Number),
      }),
      warnings: expect.any(Array),
    }));

    for (const op of plan.operations) {
      expect(op).toEqual(expect.objectContaining({
        id: expect.any(String),
        type: expect.stringMatching(/^(fill|satin|running|jump|trim|color-change|stop)$/),
        geometry: expect.any(Object),
        stitchSettings: expect.any(Object),
        estimatedStitches: expect.any(Number),
        warnings: expect.any(Array),
      }));
    }
  });
});
