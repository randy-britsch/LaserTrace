/**
 * Logo / brand-mark detector tests — M-perc-6.5.
 *
 * Synthetic logo: white canvas + black wordmark (3 black rectangles) +
 * one accent-colored dot. ~3 colors, sharp edges, multiple CCs of
 * meaningful size — the classic flat-color brand-mark shape.
 *
 * Also runs the real-world NiCE logo from C:\\tmp\\NiCE-logo.png when
 * present. The fixture is small (5 KB) and shape-stable; the
 * environment-skip falls back to synthetic when it isn't there.
 */

import { existsSync, readFileSync } from 'node:fs';
import sharp from 'sharp';
import {
  EMPTY_PROFILE,
  LogoDetector,
  _resetBuiltInDetectorsForTests,
  clearRegistry,
  edgeSharpnessScore,
  installBuiltInDetectors,
  quantizePalette,
  rgbaToGray,
  runPerception,
  validate,
  type LogoMarkFeature,
  type NormalizedImage,
} from '@/lib/perception';

const W = 96;
const H = 64;

function blank(): Buffer {
  const buf = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    buf[i * 4] = 255; buf[i * 4 + 1] = 255; buf[i * 4 + 2] = 255; buf[i * 4 + 3] = 255;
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

const BLACK: [number, number, number] = [10, 10, 10];
const GREEN: [number, number, number] = [40, 200, 80];

function buildLogoRgba(): Buffer {
  const buf = blank();
  // "Wordmark" — 3 black rectangles representing letter glyphs.
  fillRect(buf, 10, 24, 18, 44, BLACK);
  fillRect(buf, 24, 24, 32, 44, BLACK);
  fillRect(buf, 38, 24, 46, 44, BLACK);
  // Accent dot — green disc (single CC).
  fillRect(buf, 60, 28, 78, 40, GREEN);
  return buf;
}

function logoImage(): NormalizedImage {
  return { rgba: buildLogoRgba(), widthPx: W, heightPx: H };
}

describe('LogoDetector (M-perc-6.5)', () => {
  const detector = new LogoDetector();

  it('detects logo-mark CCs for each foreground color', async () => {
    const record = await detector.detect(logoImage(), EMPTY_PROFILE);
    const marks = record.features.filter((f): f is LogoMarkFeature => f.kind === 'logo-mark');
    // 3 black glyphs + 1 green dot = 4 logo marks.
    expect(marks.length).toBeGreaterThanOrEqual(3);
    // Marks include both colors.
    const blacks = marks.filter((m) => m.rgb[0] < 60 && m.rgb[1] < 60 && m.rgb[2] < 60);
    const greens = marks.filter((m) => m.rgb[1] > m.rgb[0] && m.rgb[1] > m.rgb[2]);
    expect(blacks.length).toBeGreaterThanOrEqual(2);
    expect(greens.length).toBeGreaterThanOrEqual(1);
  });

  it('emits ColorRegions for each foreground centroid', async () => {
    const record = await detector.detect(logoImage(), EMPTY_PROFILE);
    expect(record.colorRegions).toBeDefined();
    expect((record.colorRegions ?? []).length).toBeGreaterThanOrEqual(2);
    for (const r of record.colorRegions ?? []) {
      expect(r.polygon.outer.length).toBeGreaterThan(0);
      expect(r.id).toMatch(/^logo-color-/);
    }
  });

  it('passes the logo validation rule', async () => {
    const record = await detector.detect(logoImage(), EMPTY_PROFILE);
    const result = validate(record);
    expect(result.ruleId).toBe('logo.brand@v1');
    expect(result.ok).toBe(true);
  });

  it('records provenance with the new technique tags', async () => {
    const record = await detector.detect(logoImage(), { paletteSize: 4 });
    expect(record.provenance.detectorId).toBe('logo@pure-js-v1');
    expect(record.provenance.cvTechniques).toEqual(
      expect.arrayContaining(['k-means-palette', 'connected-components', 'scanline-polygon', 'sobel-edge-sharpness']),
    );
    expect(record.provenance.thresholds.paletteSize).toBe(4);
  });

  it('fails closed on a blank image', async () => {
    const blankImg: NormalizedImage = { rgba: blank(), widthPx: W, heightPx: H };
    const record = await detector.detect(blankImg, EMPTY_PROFILE);
    expect(record.features).toEqual([]);
    const result = validate(record);
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain('logo.missing-mark');
  });

  it('flags soft-rendered art via low edge-sharpness warning', async () => {
    // Generate a smooth gradient image — expected to score low on
    // sharpness and have its confidence capped at 0.6.
    const buf = Buffer.alloc(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        buf[i] = Math.round((x / W) * 255);
        buf[i + 1] = Math.round((y / H) * 255);
        buf[i + 2] = 128;
        buf[i + 3] = 255;
      }
    }
    const record = await detector.detect({ rgba: buf, widthPx: W, heightPx: H }, EMPTY_PROFILE);
    expect(record.diagnostics.warnings.some((w) => w.includes('edge sharpness'))).toBe(true);
    expect(record.diagnostics.confidence).toBeLessThanOrEqual(0.75);
  });
});

describe('runPerception with override.force = logo (M-perc-6.5 e2e)', () => {
  beforeEach(() => {
    clearRegistry();
    _resetBuiltInDetectorsForTests();
  });

  it('decodes a PNG and produces a valid logo FeatureRecord', async () => {
    installBuiltInDetectors();
    const png = await sharp(buildLogoRgba(), { raw: { width: W, height: H, channels: 4 } })
      .png()
      .toBuffer();
    const result = await runPerception({
      imageBytes: png,
      override: { kind: 'force', category: 'logo' },
    });

    expect(result.featureRecord.category).toBe('logo');
    expect(result.validation.ok).toBe(true);
    expect(result.validation.ruleId).toBe('logo.brand@v1');
    const kinds = result.featureRecord.features.map((f) => f.kind);
    expect(kinds).toContain('logo-mark');
  });
});

describe('quantizePalette + edgeSharpnessScore primitives', () => {
  it('quantizePalette finds two centroids on a 2-color image', () => {
    const buf = Buffer.alloc(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      const half = i >= (W * H) / 2;
      buf[i * 4] = half ? 0 : 255;
      buf[i * 4 + 1] = half ? 0 : 255;
      buf[i * 4 + 2] = half ? 0 : 255;
      buf[i * 4 + 3] = 255;
    }
    const palette = quantizePalette(buf, W, H, { k: 2, sampleStride: 1 });
    expect(palette.centroids.length).toBe(2);
    // The two centroids should be near-black and near-white.
    const lumas = palette.centroids.map((c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]).sort((a, b) => a - b);
    expect(lumas[0]).toBeLessThan(50);
    expect(lumas[1]).toBeGreaterThan(200);
    expect(palette.fractions.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
  });

  it('quantizePalette handles fully transparent images gracefully', () => {
    const buf = Buffer.alloc(W * H * 4); // all zeroes — alpha=0
    const palette = quantizePalette(buf, W, H, { k: 4 });
    expect(palette.totalSampled).toBe(0);
    expect(palette.centroids.length).toBe(0);
  });

  it('edgeSharpnessScore is high on flat-color step image, low on gradient', () => {
    const flat = Buffer.alloc(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        flat[y * W + x] = x < W / 2 ? 0 : 255;
      }
    }
    const grad = Buffer.alloc(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        grad[y * W + x] = Math.round((x / W) * 255);
      }
    }
    const flatScore = edgeSharpnessScore({ data: flat, width: W, height: H });
    const gradScore = edgeSharpnessScore({ data: grad, width: W, height: H });
    expect(flatScore).toBeGreaterThan(gradScore);
  });
});

describe('LogoDetector real-world smoke (NiCE logo)', () => {
  const fixture = 'C:\\tmp\\NiCE-logo.png';

  // Tagged optional — the test only runs when the fixture is present
  // on the filesystem. CI without C:\tmp will skip cleanly.
  const has = existsSync(fixture);
  const maybe = has ? it : it.skip;

  maybe('detects ≥1 logo-mark and ≥2 colors on the real NiCE logo', async () => {
    const detector = new LogoDetector();
    const png = readFileSync(fixture);
    const decoded = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const image: NormalizedImage = {
      rgba: decoded.data,
      widthPx: decoded.info.width,
      heightPx: decoded.info.height,
    };
    const record = await detector.detect(image, EMPTY_PROFILE);
    const marks = record.features.filter((f): f is LogoMarkFeature => f.kind === 'logo-mark');
    expect(marks.length).toBeGreaterThanOrEqual(1);
    expect((record.colorRegions ?? []).length).toBeGreaterThanOrEqual(2);

    // The black wordmark should produce the largest mark by area.
    const sortedMarks = [...marks].sort((a, b) => b.areaPx - a.areaPx);
    const dom = sortedMarks[0];
    const isDark = dom.rgb[0] < 80 && dom.rgb[1] < 80 && dom.rgb[2] < 80;
    expect(isDark).toBe(true);

    // Sharp edges expected for a logo file.
    const gray = rgbaToGray(image.rgba, image.widthPx, image.heightPx);
    const sharpness = edgeSharpnessScore(gray);
    expect(sharpness).toBeGreaterThan(0.3);
  });
});
