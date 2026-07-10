import {
  simplifyPatchColors,
  type PatchColorSimplificationOptions,
} from '@/lib/embroidery/patch-color-simplification';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function makeObject(overrides: Partial<EmbroideryObject> = {}): EmbroideryObject {
  return {
    id: 'obj-1',
    source: { kind: 'color-region', sourceId: 'region-1' },
    role: 'review',
    color: { hex: '#6699cc' },
    geometry: {
      pathData: 'M 0 0 L 8 0 L 8 8 z',
      bounds: { x: 0, y: 0, width: 8, height: 8 },
      areaMm2: 64,
      minWidthMm: 4,
      maxWidthMm: 8,
    },
    stitch: {},
    warnings: [],
    ...overrides,
  };
}

describe('patch color simplification', () => {
  const enabled: PatchColorSimplificationOptions = {
    enabled: true,
    maxColors: 5,
    minRegionAreaMm2: 2,
    mergeTinyRegions: true,
    smoothRegions: true,
  };

  it('reduces color groups and promotes large closed regions to fill candidates', () => {
    const objects = [
      makeObject({ id: 'a', color: { hex: '#113355' } }),
      makeObject({ id: 'b', color: { hex: '#224466' } }),
      makeObject({ id: 'c', color: { hex: '#335577' } }),
      makeObject({ id: 'd', color: { hex: '#446688' } }),
      makeObject({ id: 'e', color: { hex: '#557799' } }),
      makeObject({ id: 'f', color: { hex: '#6688aa' } }),
      makeObject({ id: 'g', color: { hex: '#7799bb' } }),
      makeObject({ id: 'open', geometry: { pathData: 'M 0 0 L 6 0 L 6 4', bounds: { x: 0, y: 0, width: 6, height: 4 }, areaMm2: 24, minWidthMm: 3, maxWidthMm: 6 }, warnings: ['Open illustration path requires manual review.'] }),
    ];

    const result = simplifyPatchColors(objects, enabled);
    const outputColors = new Set(result.objects.map((object) => object.color.hex.toLowerCase()));

    expect(outputColors.size).toBeLessThanOrEqual(5);
    expect(result.summary.simplifiedColorCount).toBeLessThanOrEqual(5);
    expect(result.summary.candidateFillCount).toBeGreaterThan(0);
    expect(result.summary.reviewCount).toBeGreaterThanOrEqual(1);
    const openObject = result.objects.find((object) => object.id === 'open');
    expect(openObject?.role).toBe('review');
  });

  it('removes tiny highlight fragments when merging is enabled', () => {
    const objects = [
      makeObject({ id: 'large', role: 'review' }),
      makeObject({
        id: 'tiny',
        role: 'review',
        geometry: {
          pathData: 'M 1 1 L 2 1 L 2 2 z',
          bounds: { x: 1, y: 1, width: 1, height: 1 },
          areaMm2: 1,
          minWidthMm: 1,
          maxWidthMm: 1,
        },
      }),
    ];

    const result = simplifyPatchColors(objects, enabled);

    expect(result.summary.removedTinyRegionCount).toBe(1);
    expect(result.summary.outputObjectCount).toBe(1);
    expect(result.objects.some((object) => object.id === 'tiny')).toBe(false);
  });

  it('returns passthrough when disabled', () => {
    const objects = [makeObject({ id: 'base' })];
    const result = simplifyPatchColors(objects, { enabled: false });

    expect(result.objects).toHaveLength(1);
    expect(result.summary.inputObjectCount).toBe(1);
    expect(result.summary.outputObjectCount).toBe(1);
    expect(result.warnings).toContain('Patch simplification disabled.');
  });
});
