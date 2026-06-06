/**
 * Botanical detector tests — M-perc-4.
 *
 * Synthesizes a flower image in-memory:
 *   - White background.
 *   - Yellow filled disc at the center → flower-center.
 *   - Five magenta filled discs arranged around the center → petals.
 *   - One green leaf-shaped blob off to the side → leaf.
 *
 * Verifies the detector finds the four-feature contract the validation
 * rule requires, and that the e2e pipeline routes correctly when forced
 * to the 'botanical' category.
 */

import sharp from 'sharp';
import {
  BotanicalDetector,
  EMPTY_PROFILE,
  _resetBuiltInDetectorsForTests,
  clearRegistry,
  installBuiltInDetectors,
  runPerception,
  validate,
  type FeatureRecord,
  type LeafFeature,
  type NormalizedImage,
  type PetalFeature,
} from '@/lib/perception';

const W = 96;
const H = 96;

function blankRgba(): Buffer {
  const buf = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    buf[i * 4] = 255; buf[i * 4 + 1] = 255; buf[i * 4 + 2] = 255; buf[i * 4 + 3] = 255;
  }
  return buf;
}

function setPx(buf: Buffer, x: number, y: number, c: [number, number, number]) {
  if (x < 0 || x >= W || y < 0 || y >= H) return;
  const i = (y * W + x) * 4;
  buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = 255;
}

function fillDisc(buf: Buffer, cx: number, cy: number, r: number, c: [number, number, number]) {
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r * r) setPx(buf, x, y, c);
    }
  }
}

function fillRect(buf: Buffer, x0: number, y0: number, x1: number, y1: number, c: [number, number, number]) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) setPx(buf, x, y, c);
}

const YELLOW: [number, number, number] = [255, 220, 0];
const MAGENTA: [number, number, number] = [220, 0, 200];
const GREEN: [number, number, number] = [30, 180, 30];

function buildFlowerRgba(): Buffer {
  const buf = blankRgba();
  // Yellow center disc.
  fillDisc(buf, 48, 48, 7, YELLOW);
  // Five magenta petals around the center, well-separated.
  const petalR = 6;
  const petalDist = 18;
  const petalAngles = [-Math.PI / 2, -Math.PI / 2 + (2 * Math.PI) / 5, -Math.PI / 2 + (4 * Math.PI) / 5,
                       -Math.PI / 2 + (6 * Math.PI) / 5, -Math.PI / 2 + (8 * Math.PI) / 5];
  for (const a of petalAngles) {
    fillDisc(buf, Math.round(48 + petalDist * Math.cos(a)), Math.round(48 + petalDist * Math.sin(a)), petalR, MAGENTA);
  }
  // Green leaf in the far corner — outside any petal proximity gate.
  fillRect(buf, 4, 80, 16, 92, GREEN);
  return buf;
}

function buildFlowerImage(): NormalizedImage {
  return { rgba: buildFlowerRgba(), widthPx: W, heightPx: H };
}

describe('BotanicalDetector (M-perc-4)', () => {
  const detector = new BotanicalDetector();

  it('detects a flower-center, ≥3 petals, and a leaf on the synthetic flower', async () => {
    const record = await detector.detect(buildFlowerImage(), EMPTY_PROFILE);

    const centers = record.features.filter((f) => f.kind === 'flower-center');
    expect(centers).toHaveLength(1);

    const petals = record.features.filter((f): f is PetalFeature => f.kind === 'petal');
    expect(petals.length).toBeGreaterThanOrEqual(3);

    const leaves = record.features.filter((f): f is LeafFeature => f.kind === 'leaf');
    expect(leaves.length).toBeGreaterThanOrEqual(1);

    expect(record.diagnostics.confidence).toBeGreaterThan(0.5);
  });

  it('passes the botanical validation rule on the synthetic flower', async () => {
    const record = await detector.detect(buildFlowerImage(), EMPTY_PROFILE);
    const result = validate(record);
    expect(result.ruleId).toBe('botanical.flower@v1');
    expect(result.ok).toBe(true);
    expect(result.issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('records provenance with detector id, hue-based techniques, and threshold snapshot', async () => {
    const record = await detector.detect(buildFlowerImage(), { minSaturation: 0.3 });
    expect(record.provenance.detectorId).toBe('botanical@pure-js-v1');
    expect(record.provenance.cvTechniques).toEqual(
      expect.arrayContaining(['hsv', 'hue-range-mask', 'connected-components']),
    );
    expect(record.provenance.thresholds.minSaturation).toBe(0.3);
  });

  it('fails closed on a blank image', async () => {
    const blank: NormalizedImage = { rgba: blankRgba(), widthPx: W, heightPx: H };
    const record = await detector.detect(blank, EMPTY_PROFILE);
    expect(record.features).toEqual([]);
    expect(record.diagnostics.confidence).toBeLessThanOrEqual(0.2);

    const result = validate(record);
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(['botanical.insufficient-petals', 'botanical.missing-center']),
    );
  });
});

describe('runPerception with override.force = botanical (M-perc-4 e2e)', () => {
  beforeEach(() => {
    clearRegistry();
    _resetBuiltInDetectorsForTests();
  });

  it('decodes a PNG and produces a valid botanical FeatureRecord', async () => {
    installBuiltInDetectors();
    const png = await sharp(buildFlowerRgba(), { raw: { width: W, height: H, channels: 4 } })
      .png()
      .toBuffer();
    const result = await runPerception({
      imageBytes: png,
      override: { kind: 'force', category: 'botanical' },
    });

    expect(result.featureRecord.category).toBe('botanical');
    expect(result.validation.ok).toBe(true);
    expect(result.validation.ruleId).toBe('botanical.flower@v1');

    const record: FeatureRecord = result.featureRecord;
    expect(record.features.some((f) => f.kind === 'flower-center')).toBe(true);
    expect(record.features.filter((f) => f.kind === 'petal').length).toBeGreaterThanOrEqual(3);
  });

  it('auto-classifier picks botanical for a flower image (M-perc-7)', async () => {
    installBuiltInDetectors();
    // Auto-classifier runs every registered detector and picks the
    // best-scoring + validated record. A flower fixture should score
    // higher under botanical than under cartoon/architecture/figure/logo.
    const png = await sharp(buildFlowerRgba(), { raw: { width: W, height: H, channels: 4 } })
      .png()
      .toBuffer();
    const result = await runPerception({ imageBytes: png });
    expect(result.featureRecord.category).toBe('botanical');
    expect(result.validation.ok).toBe(true);
  });

  it('rejects forced unregistered categories with a clear error', async () => {
    installBuiltInDetectors();
    const png = await sharp(buildFlowerRgba(), { raw: { width: W, height: H, channels: 4 } })
      .png()
      .toBuffer();
    // All built-in categories are now registered (M-perc-6.5); use an
    // arbitrary string from the open `Category` union for the
    // unregistered-detector path.
    await expect(
      runPerception({ imageBytes: png, override: { kind: 'force', category: 'unregistered-test' } }),
    ).rejects.toThrow(/no registered detector|no detector registered/);
  });
});
