import { buildLayeredSvg } from '@/lib/perception/bridge';
import {
  clearBuilders,
  installBuiltInBuilders,
  _resetBuiltInBuildersForTests,
  registerBuilder,
  type FeatureRecord,
  type ValidationResult,
  type ClassificationCandidate,
  type InterpretationResult,
  type SemanticSVGBuilder,
} from '@/lib/perception';

function makeRecord(category: string): FeatureRecord {
  return {
    schemaVersion: 1,
    category,
    imageMeta: { widthPx: 100, heightPx: 100 },
    features: [],
    provenance: { detectorId: `${category}@x`, cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.6, warnings: [] },
  };
}

function makeValidation(category: string): ValidationResult {
  return { category, ok: true, ruleId: `${category}.x`, issues: [] };
}

function makeInterp(semanticCategory: string): InterpretationResult {
  return {
    accepted: true,
    semanticCategory,
    featureLabels: [],
    confidence: 0.9,
    rationale: 'stub',
    interpreterId: 'stub@v0',
  };
}

function fakeBuilder(category: string): SemanticSVGBuilder {
  return {
    category,
    id: `${category}@fake`,
    build: async () => ({
      svgXml: `<svg><g id="${category}_layer" fill="#000"><path d="M" fill="#000"/></g></svg>`,
      metadata: {
        [`${category}_layer`]: {
          id: `${category}_layer`,
          threadColor: '#000',
          stitchOrder: 10,
          sourceFeatureIds: [],
        },
      },
      category,
    }),
  };
}

describe('bridge.buildLayeredSvg', () => {
  beforeEach(() => {
    clearBuilders();
    _resetBuiltInBuildersForTests();
  });

  it('routes on interpretation.semanticCategory (not featureRecord.category)', async () => {
    clearBuilders();
    registerBuilder(fakeBuilder('cartoon'));
    registerBuilder(fakeBuilder('botanical'));

    const result = {
      featureRecord: makeRecord('botanical'),
      validation: makeValidation('botanical'),
      interpretation: makeInterp('botanical'),
      candidates: [] as ClassificationCandidate[],
    };
    const out = await buildLayeredSvg(result, { widthMm: 100, heightMm: 100 }, Buffer.from(''));
    expect(out.category).toBe('botanical');
    expect(out.svgXml).toContain('id="botanical_layer"');
  });

  it('falls back to featureRecord.category when semanticCategory has no builder (registry drift)', async () => {
    clearBuilders();
    registerBuilder(fakeBuilder('cartoon'));
    const result = {
      featureRecord: makeRecord('cartoon'),
      validation: makeValidation('cartoon'),
      interpretation: makeInterp('wreath'),
      candidates: [],
    };
    const out = await buildLayeredSvg(result, { widthMm: 100, heightMm: 100 }, Buffer.from(''));
    expect(out.category).toBe('cartoon');
  });

  it('throws when neither routed nor detector category has a builder', async () => {
    clearBuilders();
    const result = {
      featureRecord: makeRecord('wreath'),
      validation: makeValidation('wreath'),
      interpretation: makeInterp('wreath'),
      candidates: [],
    };
    await expect(
      buildLayeredSvg(result, { widthMm: 100, heightMm: 100 }, Buffer.from('')),
    ).rejects.toThrow(/builder.*drift/i);
  });

  it('logs bridge.unroutable-verdict when falling back', async () => {
    const spy = jest.spyOn(console, 'log').mockImplementation(() => {});
    clearBuilders();
    registerBuilder(fakeBuilder('cartoon'));
    const result = {
      featureRecord: makeRecord('cartoon'),
      validation: makeValidation('cartoon'),
      interpretation: makeInterp('wreath'),
      candidates: [],
    };
    await buildLayeredSvg(result, { widthMm: 100, heightMm: 100 }, Buffer.from(''));
    const logged = (spy.mock.calls as unknown as string[][]).map((c) => c[0]).join('\n');
    expect(logged).toContain('bridge.unroutable-verdict');
    spy.mockRestore();
  });

  it('installBuiltInBuilders + buildLayeredSvg integration: logo round-trip', async () => {
    installBuiltInBuilders();
    const result = {
      featureRecord: {
        ...makeRecord('logo'),
        features: [
          {
            kind: 'logo-mark',
            bbox: { x: 0, y: 0, width: 20, height: 20 },
            polygon: { outer: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }], holes: [] },
            rgb: [128, 64, 200],
            areaPx: 200,
          } as never,
        ],
      },
      validation: makeValidation('logo'),
      interpretation: makeInterp('logo'),
      candidates: [],
    };
    const out = await buildLayeredSvg(result, { widthMm: 100, heightMm: 100 }, Buffer.from(''));
    expect(out.category).toBe('logo');
    expect(out.svgXml).toContain('id="logo_mark_0"');
    expect(out.metadata.logo_mark_0.threadColor).toBe('#8040c8');
  });
});
