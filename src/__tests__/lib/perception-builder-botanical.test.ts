import sharp from 'sharp';
import { BotanicalBuilder } from '@/lib/perception/builders/botanical-builder';
import type { FeatureRecord, InterpretationResult } from '@/lib/perception';

async function imageWithPetalsAndCenter(): Promise<Buffer> {
  const w = 200, h = 200;
  const buf = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      if (y < 80) {
        buf[i] = 200; buf[i + 1] = 80; buf[i + 2] = 130;     // pink
      } else if (y >= 80 && y < 120 && x >= 80 && x < 120) {
        buf[i] = 250; buf[i + 1] = 220; buf[i + 2] = 50;     // yellow
      } else if (y >= 120 && x >= 95 && x < 105) {
        buf[i] = 50; buf[i + 1] = 160; buf[i + 2] = 60;      // green
      } else {
        buf[i] = 250; buf[i + 1] = 250; buf[i + 2] = 250;    // white
      }
    }
  }
  return sharp(Buffer.from(buf), { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

function botRecord(): FeatureRecord {
  return {
    schemaVersion: 1,
    category: 'botanical',
    imageMeta: { widthPx: 200, heightPx: 200 },
    features: [
      { kind: 'petal', polygon: { outer: [{ x: 80, y: 20 }, { x: 120, y: 20 }, { x: 120, y: 60 }, { x: 80, y: 60 }], holes: [] } } as never,
      { kind: 'flower-center', circle: { cx: 100, cy: 100, r: 10 } } as never,
      { kind: 'stem', polyline: [{ x: 100, y: 130 }, { x: 100, y: 180 }] } as never,
    ],
    provenance: { detectorId: 'botanical@x', cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.6, warnings: [] },
  };
}

const fakeInterp: InterpretationResult = {
  accepted: true, semanticCategory: 'botanical', featureLabels: [],
  confidence: 0.9, rationale: 'ok', interpreterId: 'stub@v0',
};

describe('BotanicalBuilder', () => {
  const builder = new BotanicalBuilder();

  it('emits petals_outer, center, stem layers from features present', async () => {
    const png = await imageWithPetalsAndCenter();
    const out = await builder.build({
      record: botRecord(),
      interpretation: fakeInterp,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(out.metadata.petals_outer).toBeDefined();
    expect(out.metadata.center).toBeDefined();
    expect(out.metadata.stem).toBeDefined();
  });

  it('samples petal centroid → pink-ish thread color', async () => {
    const png = await imageWithPetalsAndCenter();
    const out = await builder.build({
      record: botRecord(),
      interpretation: fakeInterp,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(out.metadata.petals_outer.threadColor).toBe('#c85082');
  });

  it('samples flower-center → yellow thread color', async () => {
    const png = await imageWithPetalsAndCenter();
    const out = await builder.build({
      record: botRecord(),
      interpretation: fakeInterp,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(out.metadata.center.threadColor).toBe('#fadc32');
  });

  it('samples stem midpoint → green thread color', async () => {
    const png = await imageWithPetalsAndCenter();
    const out = await builder.build({
      record: botRecord(),
      interpretation: fakeInterp,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(out.metadata.stem.threadColor).toBe('#32a03c');
  });

  it('stem layer uses stroke, petals layer uses fill', async () => {
    const png = await imageWithPetalsAndCenter();
    const out = await builder.build({
      record: botRecord(),
      interpretation: fakeInterp,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(out.svgXml).toMatch(/<g id="stem"[^>]*stroke="#32a03c"[^>]*fill="none"/);
    expect(out.svgXml).toMatch(/<g id="petals_outer"[^>]*fill="#c85082"/);
  });
});
