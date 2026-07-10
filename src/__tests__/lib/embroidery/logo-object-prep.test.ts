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

function makeDesignExtent(): EmbroideryObject {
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
  };
}

describe('prepareLogoObjects', () => {
  it('promotes large logo regions to fill even when the SVG path is open-ended', () => {
    const result = prepareLogoObjects([
      makeObject(),
      makeDesignExtent(),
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