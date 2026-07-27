import { createStitchPlan } from '@/lib/embroidery/plan-stitches';
import { sortEmbroideryObjectsForPlanning } from '@/lib/embroidery/plan-order';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function obj(overrides: Partial<EmbroideryObject>): EmbroideryObject {
  return {
    id: 'obj-1',
    source: { kind: 'svg-path' },
    role: 'fill',
    color: { hex: '#111111' },
    geometry: {
      pathData: 'M 0 0 L 10 0 L 10 10 L 0 10 Z',
      bounds: { x: 0, y: 0, width: 10, height: 10 },
      areaMm2: 100,
      minWidthMm: 10,
      maxWidthMm: 10,
    },
    stitch: {
      density: 0.45,
      stitchAngle: 45,
      underlay: true,
      pullCompensationMm: 0.2,
    },
    warnings: [],
    ...overrides,
  };
}

describe('plan-stitches', () => {
  it('ignores ignore/review objects', () => {
    const plan = createStitchPlan([
      obj({ id: 'fill-1', role: 'fill' }),
      obj({ id: 'ignore-1', role: 'ignore' }),
      obj({ id: 'review-1', role: 'review' }),
    ]);

    expect(plan.operations.some((op) => op.objectId === 'ignore-1')).toBe(false);
    expect(plan.operations.some((op) => op.objectId === 'review-1')).toBe(false);
    expect(plan.summary.fillCount).toBe(1);
  });

  it('creates fill/satin/running operations from roles', () => {
    const plan = createStitchPlan([
      obj({ id: 'f', role: 'fill', color: { hex: '#aa0000' } }),
      obj({ id: 's', role: 'satin', color: { hex: '#aa0000' } }),
      obj({ id: 'r', role: 'running', color: { hex: '#aa0000' } }),
    ]);

    expect(plan.summary.fillCount).toBe(1);
    expect(plan.summary.satinCount).toBe(1);
    expect(plan.summary.runningCount).toBe(1);
  });

  it('inserts color-change operations between colors', () => {
    const plan = createStitchPlan([
      obj({ id: 'a', role: 'fill', color: { hex: '#111111' } }),
      obj({ id: 'b', role: 'fill', color: { hex: '#eeeeee' } }),
    ]);

    expect(plan.summary.colorChangeCount).toBeGreaterThanOrEqual(1);
    expect(plan.operations.some((op) => op.type === 'color-change')).toBe(true);
  });

  it('adds late dark contrast outlines for compact light logo details', () => {
    const plan = createStitchPlan([
      obj({
        id: 'blue-base',
        role: 'fill',
        color: { hex: '#333a72' },
        geometry: {
          pathData: 'M 0 0 L 20 0 L 20 20 L 0 20 Z',
          bounds: { x: 0, y: 0, width: 20, height: 20 },
          areaMm2: 400,
          minWidthMm: 20,
          maxWidthMm: 20,
        },
      }),
      obj({
        id: 'white-fang',
        role: 'fill',
        color: { hex: '#ffffff' },
        geometry: {
          pathData: 'M 0 0 L 6 0 L 4 2 L 0 2 Z',
          bounds: { x: 6, y: 6, width: 6, height: 2 },
          areaMm2: 12,
          minWidthMm: 2,
          maxWidthMm: 6,
        },
      }),
    ], { classificationMode: 'logo-fill', groupByColor: true });

    const outline = plan.operations.at(-1);
    expect(outline).toMatchObject({
      type: 'running',
      objectId: 'white-fang',
      colorHex: '#333a72',
    });
    expect(outline?.geometry.points?.length).toBeGreaterThan(2);
    expect(outline?.warnings).toContain('Added contrast outline for compact light logo detail.');
  });

  it('inserts trim operation for distant objects', () => {
    const plan = createStitchPlan([
      obj({ id: 'a', role: 'fill', color: { hex: '#111111' }, geometry: { pathData: 'M 0 0 L 5 0 L 5 5 L 0 5 Z', bounds: { x: 0, y: 0, width: 5, height: 5 }, areaMm2: 25, minWidthMm: 5, maxWidthMm: 5 } }),
      obj({ id: 'b', role: 'fill', color: { hex: '#111111' }, geometry: { pathData: 'M 80 80 L 90 80 L 90 90 L 80 90 Z', bounds: { x: 80, y: 80, width: 10, height: 10 }, areaMm2: 100, minWidthMm: 10, maxWidthMm: 10 } }),
    ], { trimDistanceMm: 8, groupByColor: false });

    expect(plan.summary.trimCount).toBeGreaterThanOrEqual(1);
    expect(plan.operations.some((op) => op.type === 'trim')).toBe(true);
  });

  it('orders objects by color then role then size', () => {
    const ordered = sortEmbroideryObjectsForPlanning([
      obj({ id: 'r2', role: 'running', color: { hex: '#222222' }, geometry: { pathData: 'M 0 0 L 2 0', bounds: { x: 0, y: 0, width: 2, height: 1 }, areaMm2: 2, minWidthMm: 1, maxWidthMm: 2 } }),
      obj({ id: 'f2-small', role: 'fill', color: { hex: '#222222' }, geometry: { pathData: 'M 0 0 L 4 0 L 4 4 L 0 4 Z', bounds: { x: 0, y: 0, width: 4, height: 4 }, areaMm2: 16, minWidthMm: 4, maxWidthMm: 4 } }),
      obj({ id: 'f1-large', role: 'fill', color: { hex: '#111111' }, geometry: { pathData: 'M 0 0 L 10 0 L 10 10 L 0 10 Z', bounds: { x: 0, y: 0, width: 10, height: 10 }, areaMm2: 100, minWidthMm: 10, maxWidthMm: 10 } }),
      obj({ id: 's2', role: 'satin', color: { hex: '#222222' }, geometry: { pathData: 'M 0 0 L 6 0 L 6 2 L 0 2 Z', bounds: { x: 0, y: 0, width: 6, height: 2 }, areaMm2: 12, minWidthMm: 2, maxWidthMm: 6 } }),
    ], true);

    // Color groups keep deterministic insertion order from input.
    // Within a color: fill first (larger to smaller), then satin, then running.
    expect(ordered[0].id).toBe('f2-small');
    expect(ordered[1].id).toBe('s2');
    expect(ordered[2].id).toBe('r2');
    expect(ordered[3].id).toBe('f1-large');
  });
});
