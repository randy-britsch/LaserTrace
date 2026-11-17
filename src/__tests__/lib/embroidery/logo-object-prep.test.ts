import { prepareLogoObjects } from '@/lib/embroidery/logo-object-prep';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function makeObject(overrides: Partial<EmbroideryObject> = {}): EmbroideryObject {
  return {
    id: 'obj-1',
    source: { kind: 'svg-path', sourceId: 'p-1' },
    role: 'review',
    color: { hex: '#224466' },
    geometry: {
      pathData: 'M 0 0 L 20 0 L 20 12 L 0 12',
      bounds: { x: 0, y: 0, width: 20, height: 12 },
      areaMm2: 240,
      minWidthMm: 12,
      maxWidthMm: 20,
    },
    stitch: {},
    order: 0,
    warnings: [],
    ...overrides,
  };
}

function makeDesignExtent(overrides: Partial<EmbroideryObject> = {}): EmbroideryObject {
  return {
    id: 'extent',
    source: { kind: 'manual', sourceId: 'extent' },
    role: 'ignore',
    color: { hex: '#000000' },
    geometry: {
      bounds: { x: 0, y: 0, width: 100, height: 100 },
      areaMm2: 1,
      minWidthMm: 1,
      maxWidthMm: 1,
    },
    stitch: {},
    order: 99,
    warnings: [],
    ...overrides,
  };
}

describe('prepareLogoObjects', () => {
  it('keeps a canvas-spanning colored outline when its actual fill is sparse', () => {
    const result = prepareLogoObjects([makeObject({
      role: 'fill',
      color: { hex: '#c6ac7d' },
      geometry: {
        pathData: 'M 0 0 H 100 V 100 H 0 Z M 10 10 H 90 V 90 H 10 Z',
        bounds: { x: 0, y: 0, width: 100, height: 100 },
        areaMm2: 10000,
        minWidthMm: 100,
        maxWidthMm: 100,
      },
    })]);

    expect(result.objects[0].role).toBe('fill');
    expect(result.objects[0].warnings).not.toEqual(expect.arrayContaining([
      expect.stringContaining('possible background'),
    ]));
  });

  it('promotes large logo regions to fill even when the SVG path is open-ended', () => {
    const result = prepareLogoObjects([
      makeObject(),
      makeDesignExtent({
        geometry: {
          bounds: { x: 50, y: 50, width: 50, height: 50 },
          areaMm2: 1,
          minWidthMm: 1,
          maxWidthMm: 1,
        },
      }),
    ]);

    expect(result.objects[0].role).toBe('fill');
    expect(result.summary.promotedFillCount).toBe(1);
    expect(result.warnings).toContain('Promoted 1 logo region to fill objects.');
  });

  it('promotes narrow logo regions to satin candidates', () => {
    const result = prepareLogoObjects([
      makeObject({
        geometry: {
          pathData: 'M 0 0 L 7 0 L 7 2 L 0 2',
          bounds: { x: 0, y: 0, width: 7, height: 2 },
          areaMm2: 14,
          minWidthMm: 2,
          maxWidthMm: 7,
        },
      }),
    ]);

    expect(result.objects[0].role).toBe('satin');
    expect(result.summary.promotedSatinCount).toBe(1);
    expect(result.warnings).toContain('Converted 1 narrow logo region to satin candidates.');
  });

  it('normalizes compact near-white logo foreground details to white thread', () => {
    const result = prepareLogoObjects([
      makeObject({
        role: 'fill',
        color: { hex: '#f6f7f9' },
        geometry: {
          pathData: 'M 0 0 L 5 0 L 5 3 L 0 3 Z',
          bounds: { x: 0, y: 0, width: 6, height: 4 },
          areaMm2: 24,
          minWidthMm: 4,
          maxWidthMm: 6,
        },
      }),
      makeDesignExtent({
        geometry: {
          bounds: { x: 50, y: 50, width: 50, height: 50 },
          areaMm2: 1,
          minWidthMm: 1,
          maxWidthMm: 1,
        },
      }),
    ]);

    expect(result.objects[0].color.hex).toBe('#ffffff');
    expect(result.objects[0].role).toBe('fill');
  });

  it('keeps compact near-white narrow foreground details as fills', () => {
    const result = prepareLogoObjects([
      makeObject({
        role: 'running',
        color: { hex: '#f6f7f9' },
        geometry: {
          pathData: 'M 0 0 L 6 0 L 4 2 L 0 2 Z',
          bounds: { x: 0, y: 0, width: 6, height: 2 },
          areaMm2: 12,
          minWidthMm: 2,
          maxWidthMm: 6,
        },
      }),
      makeDesignExtent({
        geometry: {
          bounds: { x: 50, y: 50, width: 50, height: 50 },
          areaMm2: 1,
          minWidthMm: 1,
          maxWidthMm: 1,
        },
      }),
    ]);

    expect(result.objects[0].color.hex).toBe('#ffffff');
    expect(result.objects[0].role).toBe('fill');
    expect(result.summary.promotedFillCount).toBe(1);
    expect(result.summary.promotedSatinCount).toBe(0);
  });

  it('preserves large near-white logo fills as their source thread color', () => {
    const result = prepareLogoObjects([
      makeObject({
        color: { hex: '#f6f7f9' },
        geometry: {
          pathData: 'M 0 0 L 40 0 L 40 20 L 0 20 Z',
          bounds: { x: 0, y: 0, width: 40, height: 20 },
          areaMm2: 800,
          minWidthMm: 20,
          maxWidthMm: 40,
        },
      }),
    ]);

    expect(result.objects[0].color.hex).toBe('#f6f7f9');
  });

  it('moves open stroke objects to review instead of leaving them as running', () => {
    const result = prepareLogoObjects([
      makeObject({
        source: { kind: 'centerline', sourceId: 'line-1' },
        role: 'running',
        geometry: {
          pathData: 'M 0 0 L 18 0',
          bounds: { x: 0, y: 0, width: 18, height: 0.8 },
          areaMm2: 14.4,
          minWidthMm: 0.8,
          maxWidthMm: 18,
        },
      }),
    ]);

    expect(result.objects[0].role).toBe('review');
    expect(result.summary.suppressedRunningCount).toBe(1);
    expect(result.warnings).toContain('Moved 1 open logo path to review instead of running.');
  });

  it('ignores tiny closed logo details', () => {
    const result = prepareLogoObjects([
      makeObject({
        geometry: {
          pathData: 'M 0 0 L 1 0 L 1 1 L 0 1 Z',
          bounds: { x: 0, y: 0, width: 1, height: 1 },
          areaMm2: 1,
          minWidthMm: 1,
          maxWidthMm: 1,
        },
      }),
    ]);

    expect(result.objects[0].role).toBe('ignore');
    expect(result.summary.reviewCount).toBe(0);
  });

  it('returns summary counts across fill, satin, running suppression, and review', () => {
    const result = prepareLogoObjects([
      makeObject({ id: 'fill-1' }),
      makeObject({
        id: 'satin-1',
        geometry: {
          pathData: 'M 0 0 L 8 0 L 8 2 L 0 2 Z',
          bounds: { x: 0, y: 0, width: 8, height: 2 },
          areaMm2: 16,
          minWidthMm: 2,
          maxWidthMm: 8,
        },
      }),
      makeObject({
        id: 'line-1',
        source: { kind: 'centerline', sourceId: 'line-1' },
        role: 'running',
        geometry: {
          pathData: 'M 0 0 L 16 0',
          bounds: { x: 0, y: 0, width: 16, height: 0.9 },
          areaMm2: 14.4,
          minWidthMm: 0.9,
          maxWidthMm: 16,
        },
      }),
      makeDesignExtent(),
    ]);

    expect(result.summary).toMatchObject({
      inputObjectCount: 4,
      outputObjectCount: 4,
      promotedFillCount: 1,
      promotedSatinCount: 1,
      suppressedRunningCount: 1,
      reviewCount: 1,
    });
  });

  it('warns when no fill or satin regions were found', () => {
    const result = prepareLogoObjects([
      makeObject({
        id: 'line-1',
        source: { kind: 'centerline', sourceId: 'line-1' },
        role: 'running',
        geometry: {
          pathData: 'M 0 0 L 1 0',
          bounds: { x: 0, y: 0, width: 1, height: 0.5 },
          areaMm2: 0.5,
          minWidthMm: 0.5,
          maxWidthMm: 1,
        },
      }),
    ]);

    expect(result.warnings).toContain('Logo prep found no closed fill regions; consider color-region tracing fallback.');
  });
});
