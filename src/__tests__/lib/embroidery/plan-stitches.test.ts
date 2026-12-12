import { createStitchPlan } from '@/lib/embroidery/plan-stitches';
import { generateStitchCoordinates } from '@/lib/embroidery/generate-coordinates';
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

  it.each([80, 160, 240])('keeps same-color logo fills and satin-classified regions consistent at %i mm', (designSize) => {
    const scale = designSize / 160;
    const plan = createStitchPlan([
      obj({
        id: 'upper-fill',
        role: 'fill',
        color: { hex: '#111111' },
        geometry: {
          pathData: `M 0 0 L ${80 * scale} 0 L ${80 * scale} ${70 * scale} L 0 ${70 * scale} Z`,
          bounds: { x: 0, y: 0, width: 80 * scale, height: 70 * scale },
          areaMm2: 5600 * scale * scale,
          minWidthMm: 70 * scale,
          maxWidthMm: 80 * scale,
        },
        stitch: { density: 0.48, stitchAngle: 45, underlay: true, pullCompensationMm: 0.2 },
      }),
      obj({
        id: 'lower-satin',
        role: 'satin',
        color: { hex: '#111111' },
        geometry: {
          pathData: `M ${80 * scale} 0 L ${designSize} 0 L ${designSize} ${90 * scale} L ${80 * scale} ${90 * scale} Z`,
          bounds: { x: 80 * scale, y: 0, width: 80 * scale, height: 90 * scale },
          areaMm2: 7200 * scale * scale,
          minWidthMm: 80 * scale,
          maxWidthMm: 90 * scale,
        },
        stitch: { density: 0.45, stitchAngle: 90, underlay: true, pullCompensationMm: 0.25 },
      }),
      obj({
        id: 'upper-detail-fill',
        role: 'fill',
        color: { hex: '#111111' },
        geometry: {
          pathData: `M 0 ${90 * scale} L ${30 * scale} ${90 * scale} L ${30 * scale} ${120 * scale} L 0 ${120 * scale} Z`,
          bounds: { x: 0, y: 90 * scale, width: 30 * scale, height: 30 * scale },
          areaMm2: 900 * scale * scale,
          minWidthMm: 30 * scale,
          maxWidthMm: 30 * scale,
        },
        stitch: { density: 0.42, stitchAngle: 90, underlay: true, pullCompensationMm: 0.2 },
      }),
    ], { classificationMode: 'logo-fill', groupByColor: true, widthMm: designSize, heightMm: designSize });

    expect(plan.widthMm).toBe(designSize);
    expect(plan.heightMm).toBe(designSize);

    const fill = plan.operations.find((operation) => operation.objectId === 'upper-fill');
    const satin = plan.operations.find((operation) => operation.type === 'satin' && operation.objectId === 'lower-satin');
    const detailFill = plan.operations.find((operation) => operation.type === 'fill' && operation.objectId === 'upper-detail-fill');

    expect(fill?.stitchSettings.angleDeg).toBe(45);
    expect(satin?.stitchSettings.angleDeg).toBe(45);
    expect(detailFill?.stitchSettings.angleDeg).toBe(45);
    expect(fill?.stitchSettings.density).toBe(0.48);
    expect(satin?.stitchSettings.density).toBe(0.48);
    expect(detailFill?.stitchSettings.density).toBe(0.48);

    const coordinates = generateStitchCoordinates(plan, {
      logoFlatFill: true,
      pathAwareFill: true,
      defaultFillSpacingMm: 0.4,
      defaultFillAngleDeg: 45,
      maxFillStitchLengthMm: 3,
      fillEdgeMarginMm: 0,
      minFillSpacingMm: 0.4,
    });
    const firstRowAngle = (operationId: string | undefined) => {
      if (!operationId) return null;
      let previous: { x: number; y: number } | null = null;
      for (const command of coordinates.commands) {
        if (command.type !== 'stitch' || command.sourceOperationId !== operationId) {
          previous = null;
          continue;
        }
        if (previous) {
          let angle = Math.atan2(command.y - previous.y, command.x - previous.x) % Math.PI;
          if (angle < 0) angle += Math.PI;
          return angle;
        }
        previous = command;
      }
      return null;
    };

    const fillAngle = firstRowAngle(fill?.id);
    const satinAngle = firstRowAngle(satin?.id);
    expect(fillAngle).not.toBeNull();
    expect(satinAngle).not.toBeNull();
    expect(satinAngle).toBeCloseTo(fillAngle as number, 2);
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

  it('separates large light logo foregrounds from the base fill', () => {
    const plan = createStitchPlan([
      obj({
        id: 'blue-oval',
        role: 'fill',
        color: { hex: '#003da5' },
        geometry: {
          pathData: 'M 0 32 C 0 12 20 0 50 0 C 80 0 100 12 100 32 C 100 52 80 65 50 65 C 20 65 0 52 0 32 Z',
          bounds: { x: 0, y: 0, width: 100, height: 65 },
          areaMm2: 5100,
          minWidthMm: 65,
          maxWidthMm: 100,
        },
      }),
      obj({
        id: 'white-y',
        role: 'fill',
        color: { hex: '#ffffff' },
        geometry: {
          pathData: 'M 20 10 L 35 10 L 50 30 L 65 10 L 80 10 L 58 40 L 58 55 L 42 55 L 42 40 Z',
          bounds: { x: 20, y: 10, width: 60, height: 45 },
          areaMm2: 2100,
          minWidthMm: 45,
          maxWidthMm: 60,
        },
      }),
    ], { classificationMode: 'logo-fill', groupByColor: true });

    const blueFill = plan.operations.find((op) => op.type === 'fill' && op.objectId === 'blue-oval');
    const whiteFill = plan.operations.find((op) => op.type === 'fill' && op.objectId === 'white-y');
    expect(blueFill?.stitchSettings.angleDeg).toBe(45);
    expect(whiteFill?.stitchSettings.angleDeg).toBe(135);

    const outline = plan.operations.at(-1);
    expect(outline).toMatchObject({
      type: 'running',
      objectId: 'white-y',
      colorHex: '#003da5',
    });
    expect(outline?.geometry.points?.length).toBeGreaterThan(2);
    expect(outline?.warnings).toContain('Added contrast outline for light logo foreground.');
  });

  it('inserts trim operation for distant objects', () => {
    const plan = createStitchPlan([
      obj({ id: 'a', role: 'fill', color: { hex: '#111111' }, geometry: { pathData: 'M 0 0 L 5 0 L 5 5 L 0 5 Z', bounds: { x: 0, y: 0, width: 5, height: 5 }, areaMm2: 25, minWidthMm: 5, maxWidthMm: 5 } }),
      obj({ id: 'b', role: 'fill', color: { hex: '#111111' }, geometry: { pathData: 'M 80 80 L 90 80 L 90 90 L 80 90 Z', bounds: { x: 80, y: 80, width: 10, height: 10 }, areaMm2: 100, minWidthMm: 10, maxWidthMm: 10 } }),
    ], { trimDistanceMm: 8, groupByColor: false });

    expect(plan.summary.trimCount).toBeGreaterThanOrEqual(1);
    expect(plan.operations.some((op) => op.type === 'trim')).toBe(true);
  });

  it('uses actual travel rather than bounding-box centers for same-color source outlines', () => {
    const plan = createStitchPlan([
      obj({
        id: 'outline-a',
        role: 'running',
        source: { kind: 'centerline', sourceRegionRole: 'outline' },
        color: { hex: '#24384a' },
        geometry: {
          points: [{ x: 0, y: 0, jump: true }, { x: 20, y: 0 }],
          bounds: { x: 0, y: 0, width: 100, height: 10 },
          areaMm2: 0,
          minWidthMm: 0,
          maxWidthMm: 100,
        },
      }),
      obj({
        id: 'outline-b',
        role: 'running',
        source: { kind: 'centerline', sourceRegionRole: 'outline' },
        color: { hex: '#24384a' },
        geometry: {
          points: [{ x: 21, y: 0, jump: true }, { x: 21, y: 1 }],
          bounds: { x: 21, y: 0, width: 100, height: 10 },
          areaMm2: 0,
          minWidthMm: 0,
          maxWidthMm: 100,
        },
      }),
    ], { trimDistanceMm: 8, groupByColor: false, classificationMode: 'logo-fill' });

    expect(plan.operations.some((operation) => operation.type === 'trim')).toBe(false);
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
