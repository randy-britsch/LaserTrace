import { generateFillCommands } from '@/lib/embroidery/fill-generator';
import type { StitchOperation } from '@/lib/embroidery/stitch-plan';

function makeFillOperation(overrides: Partial<StitchOperation> = {}): StitchOperation {
  return {
    id: 'fill-1',
    type: 'fill',
    objectId: 'obj-1',
    colorHex: '#111111',
    geometry: {
      pathData: 'M 0 0 L 12 0 L 12 6 L 0 6 Z',
      bounds: { x: 0, y: 0, width: 12, height: 6 },
    },
    stitchSettings: {},
    estimatedStitches: 100,
    warnings: [],
    ...overrides,
  };
}

describe('fill-generator path-aware routing', () => {
  it('uses clipped scanline path-aware fill for rectangle path data', () => {
    const result = generateFillCommands(makeFillOperation(), {
      defaultFillSpacingMm: 2,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 3,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
    });

    expect(result.strategy).toBe('path-aware');
    expect(result.points.length).toBeGreaterThan(0);
    expect(result.warnings.length).toBe(0);
  });

  it('widens tiny counters in portrait artwork so details stay open at stitch scale', () => {
    const result = generateFillCommands(makeFillOperation({
      colorHex: '#111111',
      geometry: {
        pathData: 'M 0 0 L 50 0 L 50 72 L 0 72 Z M 20 2 L 20.3 2 L 20.3 8 L 20 8 Z',
        bounds: { x: 0, y: 0, width: 50, height: 72 },
      },
    }), {
      defaultFillSpacingMm: 0.4,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 3,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
      compoundFillRule: 'even-odd',
    });

    const pointsAtCounterCenterline = result.points.filter((point) => Math.abs(point.y - 5) < 1e-6);
    const leftSide = pointsAtCounterCenterline.filter((point) => point.x < 20.3);
    const rightSide = pointsAtCounterCenterline.filter((point) => point.x > 20.3);

    expect(Math.max(...leftSide.map((point) => point.x))).toBeLessThanOrEqual(19.6);
    expect(Math.min(...rightSide.map((point) => point.x))).toBeGreaterThanOrEqual(20.7);
  });

  it('widens a narrow negative-space notch open to the outer contour', () => {
    const result = generateFillCommands(makeFillOperation({
      geometry: {
        pathData: 'M 0 0 L 12 0 L 12 10 L 12.3 10 L 12.3 0 L 30 0 L 30 20 L 0 20 Z',
        bounds: { x: 0, y: 0, width: 30, height: 20 },
      },
    }), {
      defaultFillSpacingMm: 0.4,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 3,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
      compoundFillRule: 'even-odd',
    });

    const pointsAtNotchCenterline = result.points.filter((point) => Math.abs(point.y - 5) < 1e-6);
    const leftOfNotch = pointsAtNotchCenterline.filter((point) => point.x < 12.3);
    const rightOfNotch = pointsAtNotchCenterline.filter((point) => point.x > 12.3);

    expect(Math.max(...leftOfNotch.map((point) => point.x))).toBeLessThanOrEqual(11.6);
    expect(Math.min(...rightOfNotch.map((point) => point.x))).toBeGreaterThanOrEqual(12.7);
  });

  it('preserves the same fine negative-space detail in wide colored artwork', () => {
    const result = generateFillCommands(makeFillOperation({
      colorHex: '#285f89',
      geometry: {
        pathData: 'M 0 0 L 72 0 L 72 50 L 0 50 Z M 30 20 L 30.3 20 L 30.3 28 L 30 28 Z',
        bounds: { x: 0, y: 0, width: 72, height: 50 },
      },
    }), {
      defaultFillSpacingMm: 0.4,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 3,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
      compoundFillRule: 'even-odd',
    });

    const pointsAtCounterCenterline = result.points.filter((point) => Math.abs(point.y - 24) < 1e-6);
    const leftSide = pointsAtCounterCenterline.filter((point) => point.x < 30.3);
    const rightSide = pointsAtCounterCenterline.filter((point) => point.x > 30.3);

    expect(Math.max(...leftSide.map((point) => point.x))).toBeLessThanOrEqual(29.6);
    expect(Math.min(...rightSide.map((point) => point.x))).toBeGreaterThanOrEqual(30.7);
  });

  it('applies stitch-scale clearance to fine and large counters', () => {
    const result = generateFillCommands(makeFillOperation({
      geometry: {
        pathData: 'M 0 0 L 72 0 L 72 50 L 0 50 Z M 10 20 L 10.3 20 L 10.3 28 L 10 28 Z M 30 20 L 38 20 L 38 30 L 30 30 Z',
        bounds: { x: 0, y: 0, width: 72, height: 50 },
      },
    }), {
      defaultFillSpacingMm: 0.4,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 3,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
      compoundFillRule: 'even-odd',
    });

    const pointsAtCounterCenterline = result.points.filter((point) => Math.abs(point.y - 24) < 1e-6);
    const fineLeft = pointsAtCounterCenterline.filter((point) => point.x < 10.3);
    const fineRight = pointsAtCounterCenterline.filter((point) => point.x > 10.3 && point.x < 30);
    const largeLeft = pointsAtCounterCenterline.filter((point) => point.x > 30 && point.x < 38);
    const largeRight = pointsAtCounterCenterline.filter((point) => point.x > 38);

    expect(Math.max(...fineLeft.map((point) => point.x))).toBeLessThanOrEqual(9.6);
    expect(Math.min(...fineRight.map((point) => point.x))).toBeGreaterThanOrEqual(10.7);
    expect(Math.max(...largeLeft.map((point) => point.x))).toBeLessThanOrEqual(29.6);
    expect(Math.min(...largeRight.map((point) => point.x))).toBeGreaterThanOrEqual(38.4);
  });

  it('samples curved boundary travel without sewing every contour vertex', () => {
    const contour = Array.from({ length: 361 }, (_, index) => {
      const radians = index * Math.PI / 180;
      const x = (25 + 24 * Math.cos(radians)).toFixed(3);
      const y = (25 + 24 * Math.sin(radians)).toFixed(3);
      return `${index === 0 ? 'M' : 'L'} ${x} ${y}`;
    }).join(' ') + ' Z';
    const result = generateFillCommands(makeFillOperation({
      geometry: { pathData: contour, bounds: { x: 1, y: 1, width: 48, height: 48 } },
    }), {
      defaultFillSpacingMm: 0.25,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 4,
      fillEdgeMarginMm: 0.03,
      pathAwareFill: true,
      compoundFillRule: 'even-odd',
    });

    let consecutiveShortStitches = 0;
    let longestShortRun = 0;
    for (let index = 1; index < result.points.length; index++) {
      const previous = result.points[index - 1];
      const current = result.points[index];
      if (current.jump) {
        consecutiveShortStitches = 0;
        continue;
      }
      const length = Math.hypot(current.x - previous.x, current.y - previous.y);
      consecutiveShortStitches = length < 0.5 ? consecutiveShortStitches + 1 : 0;
      longestShortRun = Math.max(longestShortRun, consecutiveShortStitches);
    }
    expect(result.strategy).toBe('path-aware');
    expect(result.points.length).toBeGreaterThan(1000);
    expect(longestShortRun).toBeLessThanOrEqual(2);
  });

  it('clips triangle rows so higher rows are shorter', () => {
    const result = generateFillCommands(makeFillOperation({
      geometry: {
        pathData: 'M 0 0 L 12 0 L 6 8 Z',
        bounds: { x: 0, y: 0, width: 12, height: 8 },
      },
    }), {
      defaultFillSpacingMm: 2,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 3,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
    });

    const byRow = new Map<number, Array<{ x: number; y: number }>>();
    for (const point of result.points) {
      const y = Number(point.y.toFixed(6));
      const row = byRow.get(y) ?? [];
      row.push(point);
      byRow.set(y, row);
    }

    const rows = [...byRow.entries()].sort((a, b) => a[0] - b[0]).map((entry) => entry[1]);
    expect(rows.length).toBeGreaterThan(2);

    const firstWidth = Math.max(...rows[0].map((p) => p.x)) - Math.min(...rows[0].map((p) => p.x));
    const lastWidth = Math.max(...rows[rows.length - 1].map((p) => p.x)) - Math.min(...rows[rows.length - 1].map((p) => p.x));
    expect(firstWidth).toBeGreaterThan(lastWidth);
  });

  it('outlines small negative-space details without filling them with thread', () => {
    const operation = makeFillOperation({
      geometry: {
        pathData: 'M 0 0 L 18 0 L 18 12 L 0 12 Z M 6 4 L 10 4 L 10 7 L 6 7 Z',
        bounds: { x: 0, y: 0, width: 18, height: 12 },
      },
    });

    const withoutDetails = generateFillCommands(operation, {
      defaultFillSpacingMm: 2,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 3,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
      compoundFillRule: 'even-odd',
      preserveSmallDetails: false,
    });
    const withDetails = generateFillCommands(operation, {
      defaultFillSpacingMm: 2,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 3,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
      compoundFillRule: 'even-odd',
      preserveSmallDetails: true,
      preserveCounterOutlines: true,
    });

    expect(withDetails.points.length).toBeGreaterThan(withoutDetails.points.length);
    expect(withDetails.warnings).toEqual(expect.arrayContaining([
      expect.stringMatching(/Preserved \d+ interior negative-space contours?\./),
    ]));
  });

  it('adds small detail outlines when requested for a logo fill', () => {
    const operation = makeFillOperation({
      geometry: {
        pathData: 'M 0 0 L 18 0 L 18 12 L 0 12 Z M 6 4 L 8 4 L 8 7 L 6 7 Z',
        bounds: { x: 0, y: 0, width: 18, height: 12 },
      },
    });
    const result = generateFillCommands(operation, {
      defaultFillSpacingMm: 2,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 3,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
      preserveSmallDetailOutlines: true,
    });

    expect(result.warnings).toContain('Preserved 1 small logo detail outline.');
  });

  it('adds thread contours around interior negative-space details when enabled', () => {
    const operation = makeFillOperation({
      geometry: {
        pathData: 'M 0 0 L 30 0 L 30 20 L 0 20 Z M 10 8 L 20 8 L 20 12 L 10 12 Z',
        bounds: { x: 0, y: 0, width: 30, height: 20 },
      },
    });
    const options = {
      defaultFillSpacingMm: 0.5,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
      compoundFillRule: 'even-odd',
    } as const;
    const withoutCounter = generateFillCommands(operation, options);
    const result = generateFillCommands(operation, {
      ...options,
      preserveCounterOutlines: true,
    });

    expect(result.points.length).toBeGreaterThan(withoutCounter.points.length);
    expect(result.warnings).toEqual(expect.arrayContaining([
      'Preserved 1 interior negative-space contour.',
    ]));
  });

  it('uses path-aware fill for standard arc commands', () => {
    const result = generateFillCommands(makeFillOperation({
      geometry: {
        pathData: 'M 0 0 A 6 6 0 0 1 12 0 Z',
        bounds: { x: 0, y: 0, width: 12, height: 6 },
      },
    }), {
      defaultFillSpacingMm: 1,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
    });

    expect(result.strategy).toBe('path-aware');
    expect(result.points.length).toBeGreaterThan(0);
    expect(result.warnings).toHaveLength(0);
  });

  it('supports non-zero angle in path-aware mode without angle fallback warning', () => {
    const result = generateFillCommands(makeFillOperation({
      stitchSettings: { angleDeg: 90 },
    }), {
      defaultFillSpacingMm: 1,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
    });

    expect(result.strategy).toBe('path-aware');
    expect(result.points.length).toBeGreaterThan(0);
    expect(result.warnings.some((warning) => warning.includes('supports 0-degree fill only'))).toBe(false);
  });

  it('subdivides long path-aware clipped segments by max stitch length', () => {
    const result = generateFillCommands(makeFillOperation(), {
      defaultFillSpacingMm: 2,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 1.5,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
    });

    for (let i = 1; i < result.points.length; i++) {
      const a = result.points[i - 1];
      const b = result.points[i];
      if (Math.abs(a.y - b.y) > 1e-6) continue;
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThanOrEqual(1.51);
    }
  });

  it('alternates row direction in path-aware scanline traversal', () => {
    const result = generateFillCommands(makeFillOperation(), {
      defaultFillSpacingMm: 2,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
    });

    const byRow = new Map<number, Array<{ x: number; y: number }>>();
    for (const point of result.points) {
      const y = Number(point.y.toFixed(6));
      const row = byRow.get(y) ?? [];
      row.push(point);
      byRow.set(y, row);
    }
    const rows = [...byRow.entries()].sort((a, b) => a[0] - b[0]).map((entry) => entry[1]);

    expect(rows.length).toBeGreaterThan(1);
    const row0 = rows[0];
    const row1 = rows[1];
    expect(row0[0].x).toBeLessThan(row0[row0.length - 1].x);
    expect(row1[0].x).toBeGreaterThan(row1[row1.length - 1].x);
  });

  it('can preserve tiny logo detail rings with outline stitches', () => {
    const result = generateFillCommands(makeFillOperation({
      geometry: {
        pathData: 'M 0 0 L 20 0 L 20 20 L 0 20 Z M 8 6 L 9.2 6 L 9.2 7.2 L 8 7.2 Z',
        bounds: { x: 0, y: 0, width: 20, height: 20 },
      },
    }), {
      defaultFillSpacingMm: 5,
      defaultFillAngleDeg: 45,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
      pathAwareFill: true,
      fitPathDataToBounds: true,
      compoundFillRule: 'even-odd',
      preserveSmallDetails: true,
      preserveCounterOutlines: true,
    });

    const detailJumps = result.points.filter((point) => point.jump);

    expect(result.strategy).toBe('path-aware');
    expect(detailJumps.length).toBeGreaterThan(0);
    expect(result.warnings.some((warning) => warning.includes('Preserved'))).toBe(true);
  });
});
