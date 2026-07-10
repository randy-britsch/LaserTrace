import { generateFillCommands } from '@/lib/embroidery/fill-generator';
import type { StitchOperation } from '@/lib/embroidery/stitch-plan';

function makeFillOperation(overrides: Partial<StitchOperation> = {}): StitchOperation {
  return {
    id: 'fill-rot-1',
    type: 'fill',
    objectId: 'obj-rot-1',
    colorHex: '#111111',
    geometry: {
      pathData: 'M 0 0 L 12 0 L 12 8 L 0 8 Z',
      bounds: { x: 0, y: 0, width: 12, height: 8 },
    },
    stitchSettings: {},
    estimatedStitches: 100,
    warnings: [],
    ...overrides,
  };
}

describe('fill-generator rotated path-aware', () => {
  it('path-aware angled fill does not fall back for rectangle path', () => {
    const result = generateFillCommands(makeFillOperation({ stitchSettings: { angleDeg: 45 } }), {
      defaultFillSpacingMm: 1.5,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
    });

    expect(result.strategy).toBe('path-aware');
    expect(result.points.length).toBeGreaterThan(0);
    expect(result.warnings.some((warning) => warning.includes('supports 0-degree fill only'))).toBe(false);
  });

  it('angled path-aware fill emits finite points within reasonable expanded bounds', () => {
    const result = generateFillCommands(makeFillOperation({ stitchSettings: { angleDeg: 45 } }), {
      defaultFillSpacingMm: 1,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
    });

    expect(result.points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true);

    const minX = Math.min(...result.points.map((point) => point.x));
    const maxX = Math.max(...result.points.map((point) => point.x));
    const minY = Math.min(...result.points.map((point) => point.y));
    const maxY = Math.max(...result.points.map((point) => point.y));

    expect(minX).toBeGreaterThanOrEqual(-3);
    expect(maxX).toBeLessThanOrEqual(15);
    expect(minY).toBeGreaterThanOrEqual(-3);
    expect(maxY).toBeLessThanOrEqual(11);
  });

  it('angle 0 path-aware output remains unchanged', () => {
    const a = generateFillCommands(makeFillOperation(), {
      defaultFillSpacingMm: 2,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
    });
    const b = generateFillCommands(makeFillOperation({ stitchSettings: { angleDeg: 0 } }), {
      defaultFillSpacingMm: 2,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
    });

    expect(a.points).toEqual(b.points);
    expect(a.rowCount).toBe(b.rowCount);
    expect(a.strategy).toBe('path-aware');
    expect(b.strategy).toBe('path-aware');
  });

  it('unsupported path still falls back with warning', () => {
    const result = generateFillCommands(makeFillOperation({
      geometry: {
        pathData: 'M 0 0 A 6 6 0 0 1 12 0 Z',
        bounds: { x: 0, y: 0, width: 12, height: 8 },
      },
      stitchSettings: { angleDeg: 45 },
    }), {
      defaultFillSpacingMm: 1,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
    });

    expect(result.strategy).toBe('bounds');
    expect(result.warnings.some((warning) => warning.includes('Unsupported path command'))).toBe(true);
    expect(result.warnings.some((warning) => warning.includes('used bounds-based fill fallback'))).toBe(true);
  });

  it('non-path fill still uses bounds behavior', () => {
    const result = generateFillCommands(makeFillOperation({
      geometry: {
        bounds: { x: 0, y: 0, width: 12, height: 8 },
      },
      stitchSettings: { angleDeg: 45 },
    }), {
      defaultFillSpacingMm: 1,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
    });

    expect(result.strategy).toBe('bounds');
    expect(result.points.length).toBeGreaterThan(0);
  });
});
