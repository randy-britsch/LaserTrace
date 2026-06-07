import { CartoonBuilder } from '@/lib/perception/builders/cartoon-builder';
import type { FeatureRecord, InterpretationResult } from '@/lib/perception';

function cartoonRecord(): FeatureRecord {
  return {
    schemaVersion: 1,
    category: 'cartoon',
    imageMeta: { widthPx: 200, heightPx: 200 },
    features: [
      { kind: 'outline', polygon: { outer: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 100 }], holes: [] } } as never,
      { kind: 'eye', side: 'left', bbox: { x: 30, y: 40, width: 10, height: 8 }, sclera: { outer: [{ x: 30, y: 40 }, { x: 40, y: 40 }, { x: 40, y: 48 }], holes: [] }, pupil: { cx: 35, cy: 44, r: 2 } } as never,
      { kind: 'eye', side: 'right', bbox: { x: 60, y: 40, width: 10, height: 8 }, sclera: { outer: [{ x: 60, y: 40 }, { x: 70, y: 40 }, { x: 70, y: 48 }], holes: [] }, pupil: { cx: 65, cy: 44, r: 2 } } as never,
      { kind: 'eyebrow', side: 'left', polyline: [{ x: 28, y: 35 }, { x: 42, y: 33 }] } as never,
      { kind: 'mouth', polyline: [{ x: 40, y: 70 }, { x: 60, y: 70 }], expression: 'smile' } as never,
    ],
    provenance: { detectorId: 'cartoon@x', cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.8, warnings: [] },
  };
}

const fakeInterp: InterpretationResult = {
  accepted: true, semanticCategory: 'cartoon', featureLabels: [],
  confidence: 0.9, rationale: 'ok', interpreterId: 'stub@v0',
};

describe('CartoonBuilder', () => {
  const builder = new CartoonBuilder();
  const input = {
    record: cartoonRecord(),
    interpretation: fakeInterp,
    originalImagePng: Buffer.from(''),
    hoopMm: { widthMm: 100, heightMm: 100 },
  };

  it('emits layers: face_outline, eye_whites, pupils, eyebrows, mouth', async () => {
    const out = await builder.build(input);
    expect(Object.keys(out.metadata).sort()).toEqual(
      ['eye_whites', 'eyebrows', 'face_outline', 'mouth', 'pupils'],
    );
  });

  it('face_outline uses stroke (not fill) with black thread', async () => {
    const out = await builder.build(input);
    expect(out.metadata.face_outline.threadColor).toBe('#000000');
    expect(out.svgXml).toMatch(/<g id="face_outline"[^>]*stroke="#000000"[^>]*fill="none"/);
  });

  it('pupils are emitted as filled circles via circleToD', async () => {
    const out = await builder.build(input);
    expect(out.metadata.pupils.threadColor).toBe('#000000');
    expect(out.metadata.pupils.sourceFeatureIds.length).toBe(2);
  });

  it('mouth uses dark-red stroke', async () => {
    const out = await builder.build(input);
    expect(out.metadata.mouth.threadColor).toBe('#8b1a1a');
  });

  it('skips a missing layer cleanly (e.g., no eyebrows)', async () => {
    const record = cartoonRecord();
    record.features = record.features.filter((f) => f.kind !== 'eyebrow');
    const out = await builder.build({ ...input, record });
    expect(out.metadata.eyebrows).toBeUndefined();
    expect(out.svgXml).not.toContain('id="eyebrows"');
  });

  it('emits stitchOrder ascending: fills before outlines', async () => {
    const out = await builder.build(input);
    expect(out.metadata.eye_whites.stitchOrder).toBeLessThan(out.metadata.face_outline.stitchOrder);
    expect(out.metadata.pupils.stitchOrder).toBeGreaterThan(out.metadata.eye_whites.stitchOrder);
  });
});
