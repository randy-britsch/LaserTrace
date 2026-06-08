import sharp from 'sharp';
import { UnknownBuilder } from '@/lib/perception/builders/unknown-builder';
import type { FeatureRecord, InterpretationResult } from '@/lib/perception';

function emptyRecord(W = 64, H = 64): FeatureRecord {
  return {
    schemaVersion: 1,
    category: 'unknown',
    imageMeta: { widthPx: W, heightPx: H },
    features: [],
    provenance: { detectorId: 'noop', cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0, warnings: ['classifier returned unknown'] },
  };
}

const fakeInterp: InterpretationResult = {
  accepted: true,
  semanticCategory: 'unknown',
  featureLabels: [],
  confidence: 0.5,
  rationale: 'fallback',
  interpreterId: 'stub@v0',
};

async function makePng(W: number, H: number, fill: (x: number, y: number) => [number, number, number, number]): Promise<Buffer> {
  const raw = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [r, g, b, a] = fill(x, y);
      const i = (y * W + x) * 4;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
      raw[i + 3] = a;
    }
  }
  return sharp(raw, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
}

describe('UnknownBuilder', () => {
  const builder = new UnknownBuilder();

  it('returns a valid LayeredSVG with no layers when the image is blank', async () => {
    const png = await makePng(32, 32, () => [255, 255, 255, 255]);
    const out = await builder.build({
      record: emptyRecord(32, 32),
      interpretation: fakeInterp,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(out.svgXml).toContain('<svg');
    expect(out.category).toBe('unknown');
    expect(Object.keys(out.metadata).length).toBe(0);
  });

  it('emits at least one stroke layer when the image has foreground content', async () => {
    // 40x40 black square centred in a 64x64 white canvas.
    const png = await makePng(64, 64, (x, y) => {
      const inside = x >= 12 && x < 52 && y >= 12 && y < 52;
      return inside ? [0, 0, 0, 255] : [255, 255, 255, 255];
    });
    const out = await builder.build({
      record: emptyRecord(64, 64),
      interpretation: fakeInterp,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    const layerIds = Object.keys(out.metadata);
    expect(layerIds.length).toBeGreaterThanOrEqual(1);
    expect(out.svgXml).toContain('stroke="#000000"');
    expect(out.svgXml).toContain('fill="none"');
  });

  it('honours hoopMm in the SVG width/height attributes', async () => {
    const png = await makePng(32, 32, () => [255, 255, 255, 255]);
    const out = await builder.build({
      record: emptyRecord(32, 32),
      interpretation: fakeInterp,
      originalImagePng: png,
      hoopMm: { widthMm: 75, heightMm: 50 },
    });
    expect(out.svgXml).toContain('width="75mm"');
    expect(out.svgXml).toContain('height="50mm"');
  });
});
