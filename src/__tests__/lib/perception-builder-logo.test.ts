import { LogoBuilder } from '@/lib/perception/builders/logo-builder';
import type { FeatureRecord, InterpretationResult, LogoMarkFeature } from '@/lib/perception';

function logoRecord(): FeatureRecord {
  const marks: LogoMarkFeature[] = [
    {
      kind: 'logo-mark',
      bbox: { x: 0, y: 0, width: 50, height: 50 },
      polygon: { outer: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }], holes: [] },
      rgb: [200, 50, 79],
      areaPx: 1875,
    },
    {
      kind: 'logo-mark',
      bbox: { x: 60, y: 0, width: 30, height: 30 },
      polygon: { outer: [{ x: 60, y: 0 }, { x: 90, y: 0 }, { x: 90, y: 30 }], holes: [] },
      rgb: [0, 0, 0],
      areaPx: 450,
    },
  ];
  return {
    schemaVersion: 1,
    category: 'logo',
    imageMeta: { widthPx: 200, heightPx: 200 },
    features: marks,
    provenance: { detectorId: 'logo@x', cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.6, warnings: [] },
  };
}

const fakeInterp: InterpretationResult = {
  accepted: true,
  semanticCategory: 'logo',
  featureLabels: [],
  confidence: 0.95,
  rationale: 'ok',
  interpreterId: 'stub@v0',
};

describe('LogoBuilder', () => {
  const builder = new LogoBuilder();

  it('emits one <g id="logo_mark_N"> per LogoMarkFeature', async () => {
    const out = await builder.build({
      record: logoRecord(),
      interpretation: fakeInterp,
      originalImagePng: Buffer.from(''),
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(out.svgXml).toContain('id="logo_mark_0"');
    expect(out.svgXml).toContain('id="logo_mark_1"');
  });

  it('uses LogoMarkFeature.rgb as the thread color', async () => {
    const out = await builder.build({
      record: logoRecord(),
      interpretation: fakeInterp,
      originalImagePng: Buffer.from(''),
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(out.metadata.logo_mark_0.threadColor).toBe('#c8324f');
    expect(out.metadata.logo_mark_1.threadColor).toBe('#000000');
  });

  it('skips non-logo-mark features without throwing', async () => {
    const record = logoRecord();
    record.features.push({ kind: 'eye', side: 'left', bbox: { x: 0, y: 0, width: 1, height: 1 } } as never);
    const out = await builder.build({
      record,
      interpretation: fakeInterp,
      originalImagePng: Buffer.from(''),
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(Object.keys(out.metadata)).toEqual(['logo_mark_0', 'logo_mark_1']);
  });

  it('emits stitchOrder ascending by feature order', async () => {
    const out = await builder.build({
      record: logoRecord(),
      interpretation: fakeInterp,
      originalImagePng: Buffer.from(''),
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(out.metadata.logo_mark_0.stitchOrder).toBeLessThan(out.metadata.logo_mark_1.stitchOrder);
  });
});
