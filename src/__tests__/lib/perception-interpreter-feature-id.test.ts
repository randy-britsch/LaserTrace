import { deriveFeatureIds } from '@/lib/perception/interpreter/feature-id';
import type { Feature } from '@/lib/perception';

describe('interpreter/feature-id', () => {
  it('produces kind-index ids per feature', () => {
    const features: Feature[] = [
      { kind: 'eye', side: 'left', bbox: { x: 0, y: 0, width: 10, height: 10 } },
      { kind: 'eye', side: 'right', bbox: { x: 0, y: 0, width: 10, height: 10 } },
      { kind: 'mouth', polyline: [] },
    ];
    const ids = deriveFeatureIds(features);
    expect(ids).toEqual(['eye-0', 'eye-1', 'mouth-0']);
  });

  it('is stable across calls with the same input', () => {
    const features: Feature[] = [
      { kind: 'petal', polygon: { outer: [], holes: [] } },
      { kind: 'petal', polygon: { outer: [], holes: [] } },
    ];
    expect(deriveFeatureIds(features)).toEqual(deriveFeatureIds(features));
  });

  it('returns an empty array for no features', () => {
    expect(deriveFeatureIds([])).toEqual([]);
  });
});
