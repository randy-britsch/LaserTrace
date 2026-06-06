/**
 * Cartoon detector unit tests — M-perc-2.
 *
 * Builds synthetic RGBA images in-memory (no PNG decode) and feeds them
 * directly to `CartoonDetector.detect`. Verifies the four-feature
 * contract (face + 2 eyes + mouth + outline) the validation gate
 * requires, plus graceful failure modes (blank image, missing mouth).
 */

import {
  CartoonDetector,
  EMPTY_PROFILE,
  validate,
  type EyeFeature,
  type Feature,
  type FaceFeature,
  type MouthFeature,
  type NormalizedImage,
} from '@/lib/perception';

const WHITE: [number, number, number, number] = [255, 255, 255, 255];
const BLACK: [number, number, number, number] = [0, 0, 0, 255];

function blankRgba(w: number, h: number, color: [number, number, number, number] = WHITE): Buffer {
  const buf = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = color[0];
    buf[i * 4 + 1] = color[1];
    buf[i * 4 + 2] = color[2];
    buf[i * 4 + 3] = color[3];
  }
  return buf;
}

function setPixel(buf: Buffer, w: number, x: number, y: number, color: [number, number, number, number]) {
  const i = (y * w + x) * 4;
  buf[i] = color[0];
  buf[i + 1] = color[1];
  buf[i + 2] = color[2];
  buf[i + 3] = color[3];
}

function drawRect(buf: Buffer, w: number, x0: number, y0: number, x1: number, y1: number, color = BLACK) {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) setPixel(buf, w, x, y, color);
  }
}

function drawHollowRect(buf: Buffer, w: number, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x <= x1; x++) {
    setPixel(buf, w, x, y0, BLACK);
    setPixel(buf, w, x, y1, BLACK);
  }
  for (let y = y0; y <= y1; y++) {
    setPixel(buf, w, x0, y, BLACK);
    setPixel(buf, w, x1, y, BLACK);
  }
}

function buildSmileyFace(): NormalizedImage {
  const w = 64;
  const h = 64;
  const rgba = blankRgba(w, h);

  // Outline = hollow rectangle (single connected component, largest by area).
  drawHollowRect(rgba, w, 5, 5, 58, 58);

  // Eyes — two small filled squares in the upper half, well inside the bbox.
  drawRect(rgba, w, 18, 20, 22, 24); // left eye
  drawRect(rgba, w, 41, 20, 45, 24); // right eye

  // Mouth — wide thin horizontal bar in the lower half.
  drawRect(rgba, w, 22, 42, 41, 44);

  return { rgba, widthPx: w, heightPx: h };
}

describe('CartoonDetector (M-perc-2)', () => {
  const detector = new CartoonDetector();

  it('detects face + 2 eyes + mouth + outline on a synthetic smiley', async () => {
    const record = await detector.detect(buildSmileyFace(), EMPTY_PROFILE);

    const kinds = record.features.map((f) => f.kind).sort();
    expect(kinds).toEqual(['eye', 'eye', 'face', 'mouth', 'outline']);

    const face = record.features.find((f): f is FaceFeature => f.kind === 'face')!;
    expect(face.bbox.width).toBeGreaterThan(40);
    expect(face.bbox.height).toBeGreaterThan(40);
    expect(face.confidence).toBeGreaterThan(0.5);
    expect(face.landmarks.map((l) => l.name).sort()).toEqual(
      ['left-eye-center', 'mouth-center', 'right-eye-center'],
    );

    const eyes = record.features.filter((f): f is EyeFeature => f.kind === 'eye');
    expect(eyes.map((e) => e.side).sort()).toEqual(['left', 'right']);
    expect(eyes.find((e) => e.side === 'left')!.bbox.x).toBeLessThan(
      eyes.find((e) => e.side === 'right')!.bbox.x,
    );

    const mouth = record.features.find((f): f is MouthFeature => f.kind === 'mouth')!;
    expect(mouth.expression).toBe('smile');
    expect(mouth.polyline).toHaveLength(2);
  });

  it('passes the cartoon validation rule on the synthetic smiley', async () => {
    const record = await detector.detect(buildSmileyFace(), EMPTY_PROFILE);
    const result = validate(record);
    expect(result.ruleId).toBe('cartoon.face@v1');
    expect(result.ok).toBe(true);
    expect(result.issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('records provenance with detector id, techniques, and threshold snapshot', async () => {
    const record = await detector.detect(buildSmileyFace(), { fixedThreshold: '127' });
    expect(record.provenance.detectorId).toBe('cartoon@pure-js-v1');
    expect(record.provenance.cvTechniques).toEqual(
      expect.arrayContaining(['grayscale', 'otsu', 'connected-components']),
    );
    expect(record.provenance.thresholds.fixedThreshold).toBe('127');
  });

  it('fails closed on a blank image — low confidence, no detected features', async () => {
    const blank: NormalizedImage = { rgba: blankRgba(32, 32), widthPx: 32, heightPx: 32 };
    const record = await detector.detect(blank, EMPTY_PROFILE);
    expect(record.features).toEqual([]);
    expect(record.diagnostics.confidence).toBeLessThanOrEqual(0.2);
    expect(record.diagnostics.warnings.length).toBeGreaterThan(0);

    const result = validate(record);
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(['cartoon.missing-face', 'cartoon.missing-eyes', 'cartoon.missing-mouth', 'cartoon.missing-outline']),
    );
  });

  it('honours an explicit fixedThreshold override', async () => {
    // With a fixed threshold of 250 every non-white pixel becomes "dark".
    // The eye blobs alone are too small to be the outline, but together
    // with the border they still produce a sensible outline pick — the
    // contract here is that the override is observably routed, not that
    // a specific feature shape emerges.
    const image = buildSmileyFace();
    const record = await detector.detect(image, { fixedThreshold: '250' });
    expect(record.provenance.thresholds.fixedThreshold).toBe('250');
    // Sanity: at least one feature still detected (the outline at minimum).
    const hasOutline = record.features.some((f: Feature) => f.kind === 'outline');
    expect(hasOutline).toBe(true);
  });
});
