import { recoverReviewedLogoRegions } from '@/lib/embroidery/logo-review-recovery';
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

function makeExtent(width = 100, height = 100): EmbroideryObject {
  return {
    id: 'extent',
    source: { kind: 'manual', sourceId: 'extent' },
    role: 'ignore',
    color: { hex: '#000000' },
    geometry: {
      bounds: { x: 0, y: 0, width, height },
      areaMm2: 1,
      minWidthMm: 1,
      maxWidthMm: 1,
    },
    stitch: {},
    order: 99,
    warnings: [],
  };
}

describe('logo review recovery', () => {
  it('keeps huge background-like reviewed object in review', () => {
    const result = recoverReviewedLogoRegions([
      makeObject({
        color: { hex: '#ffffff' },
        geometry: {
          pathData: 'M 0 0 L 100 0 L 100 100 L 0 100',
          bounds: { x: 0, y: 0, width: 100, height: 100 },
          areaMm2: 10000,
          minWidthMm: 100,
          maxWidthMm: 100,
        },
      }),
    ]);

    expect(result.objects[0].role).toBe('review');
    expect(result.summary.skippedBackgroundLikeCount).toBe(1);
    expect(result.warnings).toContain('Kept 1 large logo region in review as likely background.');
  });

  it('recovers internal white logo subpaths from a skipped background-like path', () => {
    const result = recoverReviewedLogoRegions([
      makeObject({
        color: { hex: '#ffffff' },
        geometry: {
          pathData: 'M 0 0 L 100 0 L 100 100 L 0 100 Z M 20 20 L 40 20 L 40 28 L 20 28 Z M 46 20 L 70 20 L 70 28 L 46 28 Z',
          bounds: { x: 0, y: 0, width: 100, height: 100 },
          areaMm2: 10000,
          minWidthMm: 100,
          maxWidthMm: 100,
        },
      }),
    ]);

    expect(result.objects[0].role).toBe('review');
    expect(result.objects.filter((object) => object.role === 'fill' || object.role === 'satin')).toHaveLength(2);
    expect(result.summary.skippedBackgroundLikeCount).toBe(1);
    expect(result.summary.recoveredFillCount + result.summary.recoveredSatinCount).toBe(2);
  });

  it('preserves contained counters inside recovered white letter subpaths', () => {
    const result = recoverReviewedLogoRegions([
      makeObject({
        color: { hex: '#ffffff' },
        geometry: {
          pathData: 'M 0 0 L 100 0 L 100 100 L 0 100 Z M 20 20 L 46 20 L 46 58 L 20 58 Z M 28 28 L 38 28 L 38 50 L 28 50 Z M 55 20 L 82 20 L 82 58 L 55 58 Z M 64 28 L 74 28 L 74 38 L 64 38 Z',
          bounds: { x: 0, y: 0, width: 100, height: 100 },
          areaMm2: 10000,
          minWidthMm: 100,
          maxWidthMm: 100,
        },
      }),
    ]);

    const recoveredLetters = result.objects.filter((object) => object.role === 'fill');
    expect(recoveredLetters).toHaveLength(2);
    expect(recoveredLetters.every((object) => (object.geometry.pathData?.match(/[Mm]/g) ?? []).length === 2)).toBe(true);
    expect(result.summary.recoveredFillCount).toBe(2);
  });

  it('skips tiny upper-logo white details from background recovery', () => {
    const result = recoverReviewedLogoRegions([
      makeObject({
        color: { hex: '#ffffff' },
        geometry: {
          pathData: 'M 0 0 L 100 0 L 100 100 L 0 100 Z M 48 10 L 51 10 L 51 20 L 48 20 Z M 20 68 L 42 68 L 42 82 L 20 82 Z',
          bounds: { x: 0, y: 0, width: 100, height: 100 },
          areaMm2: 10000,
          minWidthMm: 100,
          maxWidthMm: 100,
        },
      }),
    ]);

    const recovered = result.objects.filter((object) => object.role === 'fill' || object.role === 'satin');
    expect(recovered).toHaveLength(1);
    expect(recovered[0].geometry.bounds.y).toBeGreaterThan(60);
  });

  it('recovers medium reviewed region as fill', () => {
    const result = recoverReviewedLogoRegions([
      makeObject({
        id: 'review-fill',
        geometry: {
          pathData: 'M 10 10 L 40 10 L 40 30 L 10 30',
          bounds: { x: 10, y: 10, width: 30, height: 20 },
          areaMm2: 600,
          minWidthMm: 20,
          maxWidthMm: 30,
        },
      }),
      makeExtent(100, 100),
    ]);

    expect(result.objects[0].role).toBe('fill');
    expect(result.summary.recoveredFillCount).toBe(1);
  });

  it('recovers narrow reviewed region as satin', () => {
    const result = recoverReviewedLogoRegions([
      makeObject({
        id: 'review-satin',
        geometry: {
          pathData: 'M 10 10 L 40 10 L 40 12 L 10 12',
          bounds: { x: 10, y: 10, width: 30, height: 2 },
          areaMm2: 60,
          minWidthMm: 2,
          maxWidthMm: 30,
        },
      }),
      makeExtent(100, 100),
    ]);

    expect(result.objects[0].role).toBe('satin');
    expect(result.summary.recoveredSatinCount).toBe(1);
  });

  it('keeps over-budget reviewed region in review', () => {
    const result = recoverReviewedLogoRegions([
      makeObject({
        id: 'review-over-budget',
        geometry: {
          pathData: 'M 0 0 L 120 0 L 120 100 L 0 100',
          bounds: { x: 0, y: 0, width: 120, height: 100 },
          areaMm2: 12000,
          minWidthMm: 100,
          maxWidthMm: 120,
        },
      }),
      makeExtent(200, 100),
    ]);

    expect(result.objects[0].role).toBe('review');
    expect(result.objects[0].warnings).toContain(
      'Kept reviewed logo region in review because estimated fill stitches exceeded safety budget.',
    );
  });

  it('does not touch non-review objects', () => {
    const result = recoverReviewedLogoRegions([
      makeObject({
        source: { kind: 'centerline', sourceId: 'line-1' },
        role: 'running',
      }),
      makeExtent(100, 100),
    ]);

    expect(result.objects[0].role).toBe('running');
    expect(result.summary.recoveredFillCount).toBe(0);
    expect(result.summary.recoveredSatinCount).toBe(0);
  });
});
