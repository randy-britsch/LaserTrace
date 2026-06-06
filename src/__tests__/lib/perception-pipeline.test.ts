/**
 * Perception pipeline end-to-end test — M-perc-2.
 *
 * Generates a real PNG buffer (sharp raw→PNG), feeds it through
 * `runPerception`, and verifies that ingestion → cartoon detection →
 * validation all chain together and surface a clean FeatureRecord.
 */

import sharp from 'sharp';
import {
  _resetBuiltInDetectorsForTests,
  clearRegistry,
  installBuiltInDetectors,
  runPerception,
} from '@/lib/perception';

const W = 64;
const H = 64;
const WHITE = [255, 255, 255, 255];
const BLACK = [0, 0, 0, 255];

function setPx(buf: Buffer, x: number, y: number, c: number[]) {
  const i = (y * W + x) * 4;
  buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = c[3];
}
function fillRect(buf: Buffer, x0: number, y0: number, x1: number, y1: number, c: number[]) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) setPx(buf, x, y, c);
}
function hollowRect(buf: Buffer, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x <= x1; x++) { setPx(buf, x, y0, BLACK); setPx(buf, x, y1, BLACK); }
  for (let y = y0; y <= y1; y++) { setPx(buf, x0, y, BLACK); setPx(buf, x1, y, BLACK); }
}

async function buildSmileyPng(): Promise<Buffer> {
  const raw = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    raw[i * 4] = WHITE[0]; raw[i * 4 + 1] = WHITE[1]; raw[i * 4 + 2] = WHITE[2]; raw[i * 4 + 3] = WHITE[3];
  }
  hollowRect(raw, 5, 5, 58, 58);
  fillRect(raw, 18, 20, 22, 24, BLACK);
  fillRect(raw, 41, 20, 45, 24, BLACK);
  fillRect(raw, 22, 42, 41, 44, BLACK);
  return sharp(raw, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
}

describe('runPerception (M-perc-2 e2e)', () => {
  beforeEach(() => {
    // Each test starts with a clean registry so we can verify both the
    // "no detector" failure mode and the happy path independently. The
    // installer's idempotency flag must be reset alongside the registry,
    // otherwise the first installBuiltInDetectors() call wins for the
    // process and later tests see an empty registry.
    clearRegistry();
    _resetBuiltInDetectorsForTests();
  });

  it('decodes a PNG and the classifier picks cartoon for a smiley', async () => {
    installBuiltInDetectors();
    const png = await buildSmileyPng();
    const result = await runPerception({ imageBytes: png });

    expect(result.featureRecord.category).toBe('cartoon');
    expect(result.featureRecord.imageMeta.widthPx).toBe(W);
    expect(result.featureRecord.imageMeta.heightPx).toBe(H);

    const kinds = result.featureRecord.features.map((f) => f.kind).sort();
    expect(kinds).toEqual(['eye', 'eye', 'face', 'mouth', 'outline']);

    expect(result.validation.ok).toBe(true);
    expect(result.validation.ruleId).toBe('cartoon.face@v1');
    expect(result.validation.issues.filter((i) => i.severity === 'error')).toEqual([]);

    // M-perc-7: full classifier ranking is exposed.
    expect(result.candidates.length).toBeGreaterThanOrEqual(2);
    expect(result.candidates[0].category).toBe('cartoon');
    // Score ordering: cartoon ≫ figure (figure is the permissive fallback).
    expect(result.candidates[0].score).toBeGreaterThanOrEqual(result.candidates[1].score);
  });

  it('throws PerceptionNoDetectorError when forced to an unregistered category', async () => {
    // The pipeline auto-installs all built-in detectors. The Category
    // type is an open union so callers may force an arbitrary string;
    // nothing is registered for that string, so the classifier (force
    // path) throws.
    const png = await buildSmileyPng();
    await expect(
      runPerception({ imageBytes: png, override: { kind: 'force', category: 'unregistered-test-category' } }),
    ).rejects.toThrow(/no registered detector|no detector registered/);
  });

  it('honours override.force to route to a specific detector', async () => {
    installBuiltInDetectors();
    const png = await buildSmileyPng();
    const result = await runPerception({
      imageBytes: png,
      override: { kind: 'force', category: 'cartoon' },
    });
    expect(result.featureRecord.category).toBe('cartoon');
  });

  it('returns a clean record without throwing on a blank image', async () => {
    installBuiltInDetectors();
    const blank = Buffer.alloc(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      blank[i * 4] = 255; blank[i * 4 + 1] = 255; blank[i * 4 + 2] = 255; blank[i * 4 + 3] = 255;
    }
    const png = await sharp(blank, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
    const result = await runPerception({ imageBytes: png });
    // M-perc-7: blank image → every detector fails closed; classifier
    // returns 'unknown' (winning score below the unknownThreshold).
    expect(result.featureRecord.category).toBe('unknown');
  });

  it('passes physicalMm and maxDimension through to ingestion', async () => {
    installBuiltInDetectors();
    const png = await buildSmileyPng();
    const result = await runPerception({
      imageBytes: png,
      physicalMm: { w: 50, h: 50 },
      maxDimension: 32, // shrink — should still detect features but at lower res
    });
    expect(result.featureRecord.imageMeta.physicalMm).toEqual({ w: 50, h: 50 });
    expect(result.featureRecord.imageMeta.widthPx).toBeLessThanOrEqual(32);
    expect(result.featureRecord.imageMeta.heightPx).toBeLessThanOrEqual(32);
  });
});
