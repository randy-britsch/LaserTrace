/**
 * Perception layer — M-perc-0 contract smoke tests.
 *
 * Verifies the scaffold compiles, the registry behaves, the threshold
 * profile merges correctly, and the pipeline raises the expected error
 * before any detector lands.
 */

import {
  EMPTY_PROFILE,
  PerceptionNotImplementedError,
  clearRegistry,
  getDetector,
  installBuiltInDetectors,
  listCategories,
  listDetectors,
  loadEnvProfile,
  mergeProfiles,
  registerDetector,
  runPerception,
  type Detector,
  type FeatureRecord,
  type NormalizedImage,
  type ThresholdProfile,
} from '@/lib/perception';

function makeFakeDetector(category: string, id = `${category}@test`): Detector {
  return {
    category,
    id,
    cvTechniques: ['stub'],
    defaultThresholds: { foo: 1 },
    async detect(image: NormalizedImage, thresholds: ThresholdProfile): Promise<FeatureRecord> {
      return {
        schemaVersion: 1,
        category,
        imageMeta: { widthPx: image.widthPx, heightPx: image.heightPx },
        features: [],
        provenance: { detectorId: id, cvTechniques: ['stub'], thresholds: { ...thresholds } },
        diagnostics: { confidence: 0, warnings: [] },
      };
    },
  };
}

describe('perception M-perc-0 scaffold', () => {
  beforeEach(() => clearRegistry());

  describe('threshold profiles', () => {
    it('EMPTY_PROFILE is frozen and has no keys', () => {
      expect(Object.keys(EMPTY_PROFILE)).toHaveLength(0);
      expect(Object.isFrozen(EMPTY_PROFILE)).toBe(true);
    });

    it('mergeProfiles applies later sources over earlier ones', () => {
      const merged = mergeProfiles({ a: 1, b: 2 }, { b: 99, c: 3 }, { a: 0 });
      expect(merged).toEqual({ a: 0, b: 99, c: 3 });
      expect(Object.isFrozen(merged)).toBe(true);
    });

    it('mergeProfiles ignores undefined sources', () => {
      const merged = mergeProfiles(undefined, { x: 10 }, undefined);
      expect(merged).toEqual({ x: 10 });
    });

    it('loadEnvProfile parses PERCEPTION_THRESHOLDS JSON', () => {
      expect(loadEnvProfile({ PERCEPTION_THRESHOLDS: '{"foo":42,"bar":"baz"}' })).toEqual({
        foo: 42,
        bar: 'baz',
      });
    });

    it('loadEnvProfile returns empty profile on invalid JSON', () => {
      expect(loadEnvProfile({ PERCEPTION_THRESHOLDS: 'not-json' })).toEqual({});
    });

    it('loadEnvProfile returns empty profile when var is unset', () => {
      expect(loadEnvProfile({})).toEqual({});
    });
  });

  describe('registry', () => {
    it('registers, looks up, and lists detectors', () => {
      const cartoon = makeFakeDetector('cartoon');
      const botanical = makeFakeDetector('botanical');
      registerDetector(cartoon);
      registerDetector(botanical);

      expect(getDetector('cartoon')).toBe(cartoon);
      expect(getDetector('botanical')).toBe(botanical);
      expect(getDetector('architecture')).toBeUndefined();
      expect(listCategories()).toEqual(['cartoon', 'botanical']);
      expect(listDetectors()).toEqual([cartoon, botanical]);
    });

    it('rejects duplicate registration for the same category', () => {
      registerDetector(makeFakeDetector('cartoon', 'cartoon@a'));
      expect(() => registerDetector(makeFakeDetector('cartoon', 'cartoon@b'))).toThrow(
        /already registered for category 'cartoon'/,
      );
    });

    it('clearRegistry empties the registry', () => {
      registerDetector(makeFakeDetector('cartoon'));
      expect(listCategories()).toHaveLength(1);
      clearRegistry();
      expect(listCategories()).toHaveLength(0);
    });

    it('installBuiltInDetectors is idempotent and registers the built-in detectors', () => {
      installBuiltInDetectors();
      installBuiltInDetectors();
      expect([...listCategories()].sort()).toEqual(['architecture', 'botanical', 'cartoon', 'figure', 'logo']);
      expect(getDetector('cartoon')?.id).toBe('cartoon@pure-js-v1');
      expect(getDetector('botanical')?.id).toBe('botanical@pure-js-v1');
      expect(getDetector('architecture')?.id).toBe('architecture@pure-js-v1');
      expect(getDetector('figure')?.id).toBe('figure@pure-js-v1');
      expect(getDetector('logo')?.id).toBe('logo@pure-js-v1');
    });
  });

  describe('pipeline', () => {
    it('exposes PerceptionNotImplementedError as a stable symbol for future stages', () => {
      // Class still exists for the next set of "not yet wired" milestones
      // (annotation, classifier upgrades) even though M-perc-2 wired the
      // detection path.
      const err = new PerceptionNotImplementedError('M-perc-3', 'annotation');
      expect(err.message).toContain('M-perc-3');
    });
  });
});
