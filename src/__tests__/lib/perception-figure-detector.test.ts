/**
 * Figure / statue detector tests — M-perc-6.
 *
 * Synthetic statue:
 *   - Black silhouette on a white background.
 *   - Body: vertical rectangle (16 px wide, 60 px tall).
 *   - Head: smaller rectangle on top.
 *   - Raised arm: horizontal rectangle extending right of the body.
 *
 * Verifies silhouette polygon emission, head + base sub-features, the
 * raised-arm extreme detection, the midpoint skeleton spine, validation
 * pass/fail behaviour, and inverted polarity (white statue on black).
 */

import sharp from 'sharp';
import {
  EMPTY_PROFILE,
  FigureDetector,
  _resetBuiltInDetectorsForTests,
  clearRegistry,
  installBuiltInDetectors,
  runPerception,
  validate,
  type NormalizedImage,
  type SilhouetteFeature,
  type SkeletonFeature,
  type SubFeature,
} from '@/lib/perception';

const W = 96;
const H = 96;

function blank(bg: [number, number, number] = [255, 255, 255]): Buffer {
  const buf = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    buf[i * 4] = bg[0]; buf[i * 4 + 1] = bg[1]; buf[i * 4 + 2] = bg[2]; buf[i * 4 + 3] = 255;
  }
  return buf;
}

function fillRect(buf: Buffer, x0: number, y0: number, x1: number, y1: number, c: [number, number, number]) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (x < 0 || x >= W || y < 0 || y >= H) continue;
    const i = (y * W + x) * 4;
    buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = 255;
  }
}

function buildStatueRgba(opts: { invert?: boolean } = {}): Buffer {
  const bg: [number, number, number] = opts.invert ? [0, 0, 0] : [255, 255, 255];
  const fg: [number, number, number] = opts.invert ? [255, 255, 255] : [0, 0, 0];
  const buf = blank(bg);
  // Head: 8×10 cap centered on x≈48.
  fillRect(buf, 44, 10, 51, 19, fg);
  // Body: 16×40 trunk.
  fillRect(buf, 40, 20, 55, 60, fg);
  // Raised arm: long horizontal rectangle extending to the right at
  // shoulder height (rows 30..36, total 7 rows ≥ minArmRows=5).
  fillRect(buf, 56, 30, 80, 36, fg);
  // Base: short flare at the bottom (rows 61..70).
  fillRect(buf, 36, 61, 59, 70, fg);
  return buf;
}

function statueImage(opts: { invert?: boolean } = {}): NormalizedImage {
  return { rgba: buildStatueRgba(opts), widthPx: W, heightPx: H };
}

describe('FigureDetector (M-perc-6)', () => {
  const detector = new FigureDetector();

  it('emits one silhouette with a closed scanline polygon', async () => {
    const record = await detector.detect(statueImage(), EMPTY_PROFILE);
    const silhouettes = record.features.filter((f): f is SilhouetteFeature => f.kind === 'silhouette');
    expect(silhouettes.length).toBe(1);
    expect(silhouettes[0].polygon.outer.length).toBeGreaterThan(8);
    expect(silhouettes[0].polygon.holes).toEqual([]);
  });

  it('emits a head and base sub-feature', async () => {
    const record = await detector.detect(statueImage(), EMPTY_PROFILE);
    const subs = record.features.filter((f): f is SubFeature => f.kind === 'sub-feature');
    const names = subs.map((s) => s.name);
    expect(names).toContain('head');
    expect(names).toContain('base');
  });

  it('detects the raised-arm extension as left/right extremes', async () => {
    const record = await detector.detect(statueImage(), EMPTY_PROFILE);
    const subs = record.features.filter((f): f is SubFeature => f.kind === 'sub-feature');
    const arms = subs.filter((s) => s.name.startsWith('left-extreme') || s.name.startsWith('right-extreme'));
    expect(arms.length).toBeGreaterThanOrEqual(2);
    // The right-extreme should be at x ≥ 70 (arm reaches x=80).
    const right = subs.find((s) => s.name.startsWith('right-extreme'));
    expect(right).toBeDefined();
    if (right && right.geom.kind === 'point') {
      expect(right.geom.point.x).toBeGreaterThanOrEqual(70);
    }
  });

  it('emits a midpoint-spine skeleton with multiple points', async () => {
    const record = await detector.detect(statueImage(), EMPTY_PROFILE);
    const skeletons = record.features.filter((f): f is SkeletonFeature => f.kind === 'skeleton');
    expect(skeletons.length).toBe(1);
    expect(skeletons[0].polylines.length).toBe(1);
    expect(skeletons[0].polylines[0].length).toBeGreaterThanOrEqual(4);
  });

  it('passes the figure validation rule', async () => {
    const record = await detector.detect(statueImage(), EMPTY_PROFILE);
    const result = validate(record);
    expect(result.ruleId).toBe('figure.statue@v1');
    expect(result.ok).toBe(true);
  });

  it('handles inverted polarity (light figure on dark background)', async () => {
    const record = await detector.detect(statueImage({ invert: true }), EMPTY_PROFILE);
    const silhouettes = record.features.filter((f) => f.kind === 'silhouette');
    expect(silhouettes.length).toBe(1);
    const result = validate(record);
    expect(result.ok).toBe(true);
  });

  it('records provenance with the new technique tags', async () => {
    const record = await detector.detect(statueImage(), { skeletonStride: 8 });
    expect(record.provenance.detectorId).toBe('figure@pure-js-v1');
    expect(record.provenance.cvTechniques).toEqual(
      expect.arrayContaining(['grayscale', 'otsu', 'connected-components', 'scanline-polygon', 'midpoint-spine']),
    );
    expect(record.provenance.thresholds.skeletonStride).toBe(8);
  });

  it('fails closed on a blank image', async () => {
    const blankImg: NormalizedImage = { rgba: blank(), widthPx: W, heightPx: H };
    const record = await detector.detect(blankImg, EMPTY_PROFILE);
    expect(record.features).toEqual([]);
    const result = validate(record);
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain('figure.missing-silhouette');
  });
});

describe('runPerception with override.force = figure (M-perc-6 e2e)', () => {
  beforeEach(() => {
    clearRegistry();
    _resetBuiltInDetectorsForTests();
  });

  it('decodes a PNG and produces a valid figure FeatureRecord', async () => {
    installBuiltInDetectors();
    const png = await sharp(buildStatueRgba(), { raw: { width: W, height: H, channels: 4 } })
      .png()
      .toBuffer();
    const result = await runPerception({
      imageBytes: png,
      override: { kind: 'force', category: 'figure' },
    });

    expect(result.featureRecord.category).toBe('figure');
    expect(result.validation.ok).toBe(true);
    expect(result.validation.ruleId).toBe('figure.statue@v1');

    const kinds = result.featureRecord.features.map((f) => f.kind);
    expect(kinds).toContain('silhouette');
    expect(kinds).toContain('sub-feature');
    expect(kinds).toContain('skeleton');
  });
});
