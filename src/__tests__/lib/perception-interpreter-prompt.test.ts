import { buildResponseSchema, buildPromptText } from '@/lib/perception/interpreter/prompt';
import {
  installBuiltInDetectors,
  _resetBuiltInDetectorsForTests,
  clearRegistry,
  registerDetector,
  type FeatureRecord,
} from '@/lib/perception';

function fakeRecord(category: string): FeatureRecord {
  return {
    schemaVersion: 1,
    category,
    imageMeta: { widthPx: 100, heightPx: 100 },
    features: [
      { kind: 'eye', side: 'left', bbox: { x: 10, y: 20, width: 8, height: 8 } } as never,
      { kind: 'mouth', polyline: [{ x: 0, y: 0 }, { x: 5, y: 5 }] } as never,
    ],
    provenance: { detectorId: 'fake@v0', cvTechniques: ['none'], thresholds: {} },
    diagnostics: { confidence: 0.7, warnings: [] },
  };
}

describe('interpreter/prompt', () => {
  beforeEach(() => {
    clearRegistry();
    _resetBuiltInDetectorsForTests();
  });

  it('schema enum is derived from listCategories()', () => {
    installBuiltInDetectors();
    const schema = buildResponseSchema();
    const cats = schema.properties.semanticCategory.enum as string[];
    expect(cats).toEqual(expect.arrayContaining(['cartoon', 'botanical', 'architecture', 'figure', 'logo']));
  });

  it("schema excludes 'unknown' from suggestedRedirect targets", () => {
    installBuiltInDetectors();
    const schema = buildResponseSchema();
    const redirects = schema.properties.suggestedRedirect.enum as string[];
    expect(redirects).not.toContain('unknown');
  });

  it('schema picks up newly-registered categories at runtime', () => {
    clearRegistry();
    registerDetector({
      category: 'wreath',
      id: 'wreath@test',
      cvTechniques: [],
      defaultThresholds: {},
      detect: async () => fakeRecord('wreath'),
    });
    const schema = buildResponseSchema();
    const cats = schema.properties.semanticCategory.enum as string[];
    expect(cats).toContain('wreath');
  });

  it('buildPromptText includes proposedCategory, confidence, and feature list', () => {
    const rec = fakeRecord('cartoon');
    const text = buildPromptText({ record: rec, proposedCategory: 'cartoon', detectorConfidence: 0.71 });
    expect(text).toContain('cartoon');
    expect(text).toContain('0.71');
    expect(text).toContain('eye-0');
    expect(text).toContain('mouth-0');
  });
});
