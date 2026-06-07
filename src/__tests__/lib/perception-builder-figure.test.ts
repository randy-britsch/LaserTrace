import sharp from 'sharp';
import { FigureBuilder } from '@/lib/perception/builders/figure-builder';
import type { FeatureRecord, InterpretationResult } from '@/lib/perception';

async function goldFigureImage(): Promise<Buffer> {
  const w = 200, h = 300;
  const buf = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    buf[i * 3] = 218; buf[i * 3 + 1] = 165; buf[i * 3 + 2] = 32;
  }
  return sharp(Buffer.from(buf), { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

function figureRecord(): FeatureRecord {
  return {
    schemaVersion: 1,
    category: 'figure',
    imageMeta: { widthPx: 200, heightPx: 300 },
    features: [
      { kind: 'silhouette', polygon: { outer: [{ x: 80, y: 50 }, { x: 120, y: 50 }, { x: 120, y: 250 }, { x: 80, y: 250 }], holes: [] } } as never,
      { kind: 'skeleton', polylines: [[{ x: 100, y: 60 }, { x: 100, y: 240 }]] } as never,
      { kind: 'sub-feature', name: 'left-extreme', geom: { kind: 'point', point: { x: 80, y: 100 } } } as never,
      { kind: 'sub-feature', name: 'right-extreme', geom: { kind: 'point', point: { x: 120, y: 100 } } } as never,
    ],
    provenance: { detectorId: 'figure@x', cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.8, warnings: [] },
  };
}

const fakeInterpNoLabels: InterpretationResult = {
  accepted: true, semanticCategory: 'figure', featureLabels: [],
  confidence: 0.9, rationale: 'ok', interpreterId: 'stub@v0',
};

const fakeInterpWithLabels: InterpretationResult = {
  accepted: true, semanticCategory: 'figure',
  featureLabels: [
    { featureId: 'sub-feature-0', label: 'trumpet', confidence: 0.85 },
    { featureId: 'sub-feature-1', label: 'raised-arm', confidence: 0.40 },
  ],
  confidence: 0.9, rationale: 'ok', interpreterId: 'stub@v0',
};

describe('FigureBuilder', () => {
  const builder = new FigureBuilder();

  it('emits body_outline + fill_axis + detail layers', async () => {
    const png = await goldFigureImage();
    const out = await builder.build({
      record: figureRecord(),
      interpretation: fakeInterpNoLabels,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 150 },
    });
    expect(out.metadata.body_outline).toBeDefined();
    expect(out.metadata.fill_axis).toBeDefined();
    expect(out.metadata['detail_left-extreme']).toBeDefined();
    expect(out.metadata['detail_right-extreme']).toBeDefined();
  });

  it('without labels, uses SubFeature.name verbatim (left-extreme, right-extreme)', async () => {
    const png = await goldFigureImage();
    const out = await builder.build({
      record: figureRecord(),
      interpretation: fakeInterpNoLabels,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 150 },
    });
    expect(out.metadata['detail_left-extreme']).toBeDefined();
    expect(out.metadata.detail_trumpet).toBeUndefined();
  });

  it('with high-confidence LLM label, substitutes into SubFeature name', async () => {
    const png = await goldFigureImage();
    const out = await builder.build({
      record: figureRecord(),
      interpretation: fakeInterpWithLabels,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 150 },
    });
    expect(out.metadata.detail_trumpet).toBeDefined();
    expect(out.metadata['detail_right-extreme']).toBeDefined();
    expect(out.metadata['detail_raised-arm']).toBeUndefined();
  });

  it('thread color comes from centroid sampling of the silhouette', async () => {
    const png = await goldFigureImage();
    const out = await builder.build({
      record: figureRecord(),
      interpretation: fakeInterpNoLabels,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 150 },
    });
    expect(out.metadata.body_outline.threadColor).toBe('#daa520');
  });
});
