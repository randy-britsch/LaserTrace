import { ArchitectureBuilder } from '@/lib/perception/builders/architecture-builder';
import type { FeatureRecord, InterpretationResult } from '@/lib/perception';

function archRecord(): FeatureRecord {
  return {
    schemaVersion: 1,
    category: 'architecture',
    imageMeta: { widthPx: 400, heightPx: 300 },
    features: [
      { kind: 'spire', baseline: { x: 100, y: 200 }, apex: { x: 100, y: 50 } } as never,
      { kind: 'spire', baseline: { x: 300, y: 200 }, apex: { x: 300, y: 50 } } as never,
      { kind: 'column', bbox: { x: 150, y: 100, width: 10, height: 100 }, verticality: 0.95 } as never,
      { kind: 'roofline', polyline: [{ x: 50, y: 100 }, { x: 200, y: 80 }, { x: 350, y: 100 }] } as never,
    ],
    provenance: { detectorId: 'arch@x', cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.8, warnings: [] },
  };
}

const fakeInterp: InterpretationResult = {
  accepted: true, semanticCategory: 'architecture', featureLabels: [],
  confidence: 0.95, rationale: 'ok', interpreterId: 'stub@v0',
};

describe('ArchitectureBuilder', () => {
  const builder = new ArchitectureBuilder();
  const input = {
    record: archRecord(),
    interpretation: fakeInterp,
    originalImagePng: Buffer.from(''),
    hoopMm: { widthMm: 200, heightMm: 150 },
  };

  it('emits one spire layer per SpireFeature', async () => {
    const out = await builder.build(input);
    expect(out.metadata.spires_0).toBeDefined();
    expect(out.metadata.spires_1).toBeDefined();
  });

  it('emits base_outline from RooflineFeature', async () => {
    const out = await builder.build(input);
    expect(out.metadata.base_outline).toBeDefined();
    expect(out.metadata.base_outline.threadColor).toBe('#000000');
  });

  it('emits columns layer from ColumnFeature bboxes', async () => {
    const out = await builder.build(input);
    expect(out.metadata.columns).toBeDefined();
  });

  it('handles missing rooflines/columns/spires cleanly', async () => {
    const record = archRecord();
    record.features = record.features.filter((f) => f.kind === 'spire');
    const out = await builder.build({ ...input, record });
    expect(out.metadata.spires_0).toBeDefined();
    expect(out.metadata.base_outline).toBeUndefined();
    expect(out.metadata.columns).toBeUndefined();
  });

  it('all layers use stroke (architecture is monochrome line art)', async () => {
    const out = await builder.build(input);
    for (const id of Object.keys(out.metadata)) {
      expect(out.svgXml).toMatch(new RegExp(`<g id="${id}"[^>]*fill="none"`));
    }
  });
});
