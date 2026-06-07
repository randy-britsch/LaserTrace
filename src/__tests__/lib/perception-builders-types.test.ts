import type {
  LayerMetadata,
  LayeredSVG,
  SemanticSVGBuilder,
  SemanticSVGBuilderInput,
} from '@/lib/perception/builders/types';
import type { FeatureRecord, InterpretationResult } from '@/lib/perception';

describe('builders/types', () => {
  it('compiles a minimal LayeredSVG', () => {
    const v: LayeredSVG = {
      svgXml: '<svg/>',
      metadata: {},
      category: 'botanical',
    };
    expect(v.category).toBe('botanical');
  });

  it('compiles a LayerMetadata', () => {
    const m: LayerMetadata = {
      id: 'petals_outer',
      threadColor: '#c8324f',
      stitchOrder: 10,
      sourceFeatureIds: ['petal-0', 'petal-1'],
    };
    expect(m.stitchOrder).toBe(10);
  });

  it('SemanticSVGBuilder contract has category + id + build', () => {
    const record = {} as FeatureRecord;
    const interp = {} as InterpretationResult;
    const stub: SemanticSVGBuilder = {
      category: 'logo',
      id: 'logo@v0',
      build: async (_input: SemanticSVGBuilderInput) => ({
        svgXml: '<svg/>',
        metadata: {},
        category: 'logo',
      }),
    };
    expect(stub.category).toBe('logo');
    const input: SemanticSVGBuilderInput = {
      record,
      interpretation: interp,
      originalImagePng: Buffer.from(''),
      hoopMm: { widthMm: 100, heightMm: 100 },
    };
    expect(input.hoopMm.widthMm).toBe(100);
  });
});
