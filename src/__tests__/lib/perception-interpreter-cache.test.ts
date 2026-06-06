import { computeCacheKey, makeVerdictCache } from '@/lib/perception/interpreter/cache';
import type { FeatureRecord } from '@/lib/perception';
import type { InterpretationResult } from '@/lib/perception/interpreter/types';

function fakeRecord(category: string): FeatureRecord {
  return {
    schemaVersion: 1,
    category,
    imageMeta: { widthPx: 100, heightPx: 100 },
    features: [],
    provenance: { detectorId: 'x', cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.5, warnings: [] },
  };
}

function fakeVerdict(): InterpretationResult {
  return {
    accepted: true,
    semanticCategory: 'botanical',
    featureLabels: [],
    confidence: 0.8,
    rationale: 'unit test',
    interpreterId: 'test@v0',
  };
}

describe('interpreter/cache', () => {
  it('computeCacheKey is stable for the same inputs', () => {
    const r = fakeRecord('botanical');
    const img = Buffer.from('image-bytes');
    expect(computeCacheKey(r, 'botanical', img)).toEqual(computeCacheKey(r, 'botanical', img));
  });

  it('computeCacheKey differs when category differs', () => {
    const r = fakeRecord('botanical');
    const img = Buffer.from('image-bytes');
    expect(computeCacheKey(r, 'botanical', img)).not.toEqual(computeCacheKey(r, 'cartoon', img));
  });

  it('computeCacheKey differs when image bytes differ', () => {
    const r = fakeRecord('botanical');
    expect(
      computeCacheKey(r, 'botanical', Buffer.from('a')),
    ).not.toEqual(computeCacheKey(r, 'botanical', Buffer.from('b')));
  });

  it('cache stores and returns the verdict', () => {
    const cache = makeVerdictCache({ max: 4, ttlMs: 60_000 });
    const k = 'k1';
    expect(cache.get(k)).toBeUndefined();
    cache.set(k, fakeVerdict());
    expect(cache.get(k)?.accepted).toBe(true);
  });

  it('cache evicts oldest beyond capacity', () => {
    const cache = makeVerdictCache({ max: 2, ttlMs: 60_000 });
    cache.set('a', fakeVerdict());
    cache.set('b', fakeVerdict());
    cache.set('c', fakeVerdict());
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')?.accepted).toBe(true);
    expect(cache.get('c')?.accepted).toBe(true);
  });
});
