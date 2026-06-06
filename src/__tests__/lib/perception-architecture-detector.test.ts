/**
 * Architecture detector tests — M-perc-5.
 *
 * Synthetic temple:
 *   - White background.
 *   - One filled triangle on top (the spire) — tall + tapered.
 *   - Two narrow filled rectangles flanking the spire (the columns) —
 *     tall + parallel sides.
 *   - One wide thin rectangle below the spire (the roofline /
 *     entablature) — wide + short.
 *
 * Verifies the detector picks at least one spire (passing the
 * validation rule's hard requirement), distinguishes columns from
 * spires, identifies a roofline from a wide CC, and finds a
 * symmetry axis near the image center via Hough.
 */

import sharp from 'sharp';
import {
  ArchitectureDetector,
  EMPTY_PROFILE,
  _resetBuiltInDetectorsForTests,
  clearRegistry,
  installBuiltInDetectors,
  runPerception,
  validate,
  type ColumnFeature,
  type NormalizedImage,
  type RooflineFeature,
  type SpireFeature,
  type SymmetryAxisFeature,
} from '@/lib/perception';

const W = 96;
const H = 96;

const BLACK: [number, number, number] = [0, 0, 0];

function blank(): Buffer {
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

function fillRect(buf: Buffer, x0: number, y0: number, x1: number, y1: number, c: [number, number, number]) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) setPx(buf, x, y, c);
}

function fillTriangle(buf: Buffer, apexX: number, apexY: number, halfBase: number, baseY: number, c: [number, number, number]) {
  const dy = baseY - apexY;
  for (let y = apexY; y <= baseY; y++) {
    const ratio = (y - apexY) / dy;
    const w = Math.round(halfBase * ratio);
    for (let x = apexX - w; x <= apexX + w; x++) setPx(buf, x, y, c);
  }
}

function buildTempleRgba(): Buffer {
  const buf = blank();
  // Spire: tall narrow tapered triangle. Apex at (48, 4), base y=42,
  // half-base 7 → height 38, base 14, aspect 2.7 (well above
  // tallAspect=1.8 default). Top-25% rows are nearly empty (1px wide),
  // bottom-25% rows are ~14px wide → top/bottom ≈ 0.07 ≤ 0.55 → SPIRE.
  fillTriangle(buf, 48, 4, 7, 42, BLACK);
  // Roofline: wide thin band (1px gap below spire base at y=43).
  fillRect(buf, 28, 44, 68, 48, BLACK);
  // Two columns (left, right). Tall narrow rectangles, 7×38, aspect 5.4.
  fillRect(buf, 18, 51, 24, 88, BLACK);
  fillRect(buf, 72, 51, 78, 88, BLACK);
  // Central support pillar — gives an explicit vertical line at x≈48
  // for the symmetry-axis Hough search. Tall narrow rect (3×38).
  fillRect(buf, 47, 51, 49, 88, BLACK);
  return buf;
}

function templeImage(): NormalizedImage {
  return { rgba: buildTempleRgba(), widthPx: W, heightPx: H };
}

describe('ArchitectureDetector (M-perc-5)', () => {
  const detector = new ArchitectureDetector();

  it('detects at least one spire on the synthetic temple', async () => {
    const record = await detector.detect(templeImage(), EMPTY_PROFILE);
    const spires = record.features.filter((f): f is SpireFeature => f.kind === 'spire');
    expect(spires.length).toBeGreaterThanOrEqual(1);
    // Apex should be above baseline (lower y is higher on screen).
    const sp = spires[0];
    expect(sp.apex.y).toBeLessThan(sp.baseline.y);
  });

  it('classifies the side rectangles as columns, not spires', async () => {
    const record = await detector.detect(templeImage(), EMPTY_PROFILE);
    const columns = record.features.filter((f): f is ColumnFeature => f.kind === 'column');
    expect(columns.length).toBeGreaterThanOrEqual(2);
    // Verticality is in [0, 1].
    for (const c of columns) {
      expect(c.verticality).toBeGreaterThanOrEqual(0);
      expect(c.verticality).toBeLessThanOrEqual(1);
    }
  });

  it('detects the wide thin band as a roofline', async () => {
    const record = await detector.detect(templeImage(), EMPTY_PROFILE);
    const rooflines = record.features.filter((f): f is RooflineFeature => f.kind === 'roofline');
    expect(rooflines.length).toBeGreaterThanOrEqual(1);
    expect(rooflines[0].polyline.length).toBe(2);
  });

  it('finds a symmetry axis near the image center', async () => {
    const record = await detector.detect(templeImage(), EMPTY_PROFILE);
    const sym = record.features.find((f): f is SymmetryAxisFeature => f.kind === 'symmetry-axis');
    expect(sym).toBeDefined();
    if (sym) {
      // Image center is x=48; allow ±10 px from temple symmetry.
      expect(Math.abs(sym.line.a.x - 48)).toBeLessThan(10);
      expect(sym.line.a.x).toBe(sym.line.b.x); // truly vertical
    }
  });

  it('passes the architecture validation rule', async () => {
    const record = await detector.detect(templeImage(), EMPTY_PROFILE);
    const result = validate(record);
    expect(result.ruleId).toBe('architecture.temple@v1');
    expect(result.ok).toBe(true);
    expect(result.issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('records provenance with all five technique tags', async () => {
    const record = await detector.detect(templeImage(), { tallAspect: 2 });
    expect(record.provenance.detectorId).toBe('architecture@pure-js-v1');
    expect(record.provenance.cvTechniques).toEqual(
      expect.arrayContaining(['grayscale', 'otsu', 'connected-components', 'sobel', 'hough-lines']),
    );
    expect(record.provenance.thresholds.tallAspect).toBe(2);
  });

  it('fails closed on a blank image', async () => {
    const blankImg: NormalizedImage = { rgba: blank(), widthPx: W, heightPx: H };
    const record = await detector.detect(blankImg, EMPTY_PROFILE);
    expect(record.features).toEqual([]);
    const result = validate(record);
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain('architecture.missing-spires');
  });
});

describe('runPerception with override.force = architecture (M-perc-5 e2e)', () => {
  beforeEach(() => {
    clearRegistry();
    _resetBuiltInDetectorsForTests();
  });

  it('decodes a PNG and produces a valid architecture FeatureRecord', async () => {
    installBuiltInDetectors();
    const png = await sharp(buildTempleRgba(), { raw: { width: W, height: H, channels: 4 } })
      .png()
      .toBuffer();
    const result = await runPerception({
      imageBytes: png,
      override: { kind: 'force', category: 'architecture' },
    });

    expect(result.featureRecord.category).toBe('architecture');
    expect(result.validation.ok).toBe(true);
    expect(result.validation.ruleId).toBe('architecture.temple@v1');

    const kinds = result.featureRecord.features.map((f) => f.kind);
    expect(kinds).toContain('spire');
  });
});
