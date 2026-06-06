/**
 * Auto-classifier tests — M-perc-7.
 *
 * Two scopes:
 *   1. Unit tests on `classifyImage` with hand-crafted Detectors that
 *      return canned FeatureRecords (no ingestion / no CV). Verifies
 *      scoring math, validation gating, category bonuses, override
 *      handling, and the `'unknown'` fallback.
 *   2. Integration tests via `runPerception` with synthetic PNGs
 *      crafted to make each built-in detector win. Verifies the
 *      classifier's output against real CV pipelines end-to-end.
 *
 * These tests are deterministic — no network, no real-image fixtures.
 * The real-world C:\\tmp triage exercises the same path with curated
 * imagery (`scripts/perception-triage.mts`).
 */

import sharp from 'sharp';
import {
  EMPTY_PROFILE,
  _resetBuiltInDetectorsForTests,
  classifyImage,
  clearRegistry,
  installBuiltInDetectors,
  registerDetector,
  registerRule,
  installBuiltInRules,
  runPerception,
  type Detector,
  type FeatureRecord,
  type NormalizedImage,
  type ValidationRule,
} from '@/lib/perception';
import { clearRules } from '@/lib/perception';

// ─── Fake detector helpers ──────────────────────────────────────────────────

function fakeDetector(opts: {
  category: string;
  id?: string;
  confidence: number;
  features?: FeatureRecord['features'];
}): Detector {
  return {
    category: opts.category,
    id: opts.id ?? `${opts.category}@fake-v1`,
    cvTechniques: ['fake'],
    defaultThresholds: {},
    async detect(image: NormalizedImage): Promise<FeatureRecord> {
      return {
        schemaVersion: 1,
        category: opts.category,
        imageMeta: { widthPx: image.widthPx, heightPx: image.heightPx },
        features: opts.features ?? [],
        provenance: { detectorId: opts.id ?? `${opts.category}@fake-v1`, cvTechniques: ['fake'], thresholds: {} },
        diagnostics: { confidence: opts.confidence, warnings: [] },
      };
    },
  };
}

function passRule(category: string): ValidationRule {
  return {
    category,
    id: `${category}.fake@v1`,
    validate: (record) => ({ category, ok: true, issues: [], ruleId: `${category}.fake@v1`, record }),
  };
}

function failRule(category: string): ValidationRule {
  return {
    category,
    id: `${category}.fake@v1`,
    validate: (record) => ({
      category,
      ok: false,
      issues: [{ code: `${category}.test-fail`, severity: 'error', message: 'forced fail' }],
      ruleId: `${category}.fake@v1`,
      record,
    }),
  };
}

const dummyImage: NormalizedImage = { rgba: Buffer.alloc(4 * 4 * 4, 255), widthPx: 4, heightPx: 4 };

// ─── Unit tests ─────────────────────────────────────────────────────────────

describe('classifyImage (M-perc-7 unit)', () => {
  beforeEach(() => {
    clearRegistry();
    _resetBuiltInDetectorsForTests();
    clearRules();
  });

  it('throws when registry is empty', async () => {
    await expect(classifyImage(dummyImage, { kind: 'auto' })).rejects.toThrow(/registry has no detectors/);
  });

  it('penalises the permissive figure detector via specificity (×0.5)', async () => {
    registerDetector(fakeDetector({ category: 'cartoon', confidence: 0.6 }));
    registerDetector(fakeDetector({ category: 'figure', confidence: 0.9 }));
    registerRule(passRule('cartoon'));
    registerRule(passRule('figure'));

    const out = await classifyImage(dummyImage, { kind: 'auto' });
    // cartoon: 0.6 * 1.0 * 1.0 + 0.02 = 0.62
    // figure:  0.9 * 1.0 * 0.5 + 0    = 0.45
    // Cartoon wins — specificity prevents the figure detector from
    // dominating just because it's permissive.
    expect(out.category).toBe('cartoon');
    expect(out.candidates[0].score).toBeCloseTo(0.62, 5);
  });

  it('applies the category bonus to break near-ties', async () => {
    registerDetector(fakeDetector({ category: 'logo', confidence: 0.5 }));
    registerDetector(fakeDetector({ category: 'botanical', confidence: 0.5 }));
    registerRule(passRule('logo'));
    registerRule(passRule('botanical'));

    const out = await classifyImage(dummyImage, { kind: 'auto' });
    // botanical (0.5 + 0.03) > logo (0.5 + 0.01).
    expect(out.category).toBe('botanical');
  });

  it('penalises detectors that fail validation (multiplier 0.4)', async () => {
    registerDetector(fakeDetector({ category: 'cartoon', confidence: 0.95 }));
    registerDetector(fakeDetector({ category: 'logo', confidence: 0.5 }));
    registerRule(failRule('cartoon'));
    registerRule(passRule('logo'));

    const out = await classifyImage(dummyImage, { kind: 'auto' });
    // cartoon: 0.95 * 0.4 * 1.0 + 0.02 = 0.40
    // logo:    0.50 * 1.0 * 1.0 + 0.01 = 0.51  → wins.
    expect(out.category).toBe('logo');
    const cartoonCand = out.candidates.find((c) => c.category === 'cartoon');
    expect(cartoonCand!.score).toBeCloseTo(0.4, 5);
  });

  it('returns unknown when no detector validates ok', async () => {
    registerDetector(fakeDetector({ category: 'cartoon', confidence: 0.95 }));
    registerDetector(fakeDetector({ category: 'figure', confidence: 0.95 }));
    registerRule(failRule('cartoon'));
    registerRule(failRule('figure'));

    const out = await classifyImage(dummyImage, { kind: 'auto' });
    // Every detector failed validation → 'unknown', even if raw scores
    // would otherwise clear the threshold. This is the "no detector
    // believes its own output" guard.
    expect(out.category).toBe('unknown');
    expect(out.candidates.length).toBe(2);
  });

  it('honours unknownThreshold via options', async () => {
    registerDetector(fakeDetector({ category: 'logo', confidence: 0.6 }));
    registerRule(passRule('logo'));

    const lax = await classifyImage(dummyImage, { kind: 'auto' });
    expect(lax.category).toBe('logo');

    const strict = await classifyImage(dummyImage, { kind: 'auto' }, { unknownThreshold: 0.99 });
    expect(strict.category).toBe('unknown');
  });

  it('reject override flips the winner to unknown when matched', async () => {
    registerDetector(fakeDetector({ category: 'cartoon', confidence: 0.9 }));
    registerDetector(fakeDetector({ category: 'logo', confidence: 0.4 }));
    registerRule(passRule('cartoon'));
    registerRule(passRule('logo'));

    const out = await classifyImage(dummyImage, { kind: 'reject', categories: ['cartoon'] });
    expect(out.category).toBe('unknown');
    // Winner candidate is still surfaced.
    expect(out.candidates[0].category).toBe('cartoon');
  });

  it('force override skips scoring and runs only the named detector', async () => {
    const cartoonDet = fakeDetector({ category: 'cartoon', confidence: 0.3 });
    const logoDet = fakeDetector({ category: 'logo', confidence: 0.9 });
    registerDetector(cartoonDet);
    registerDetector(logoDet);
    registerRule(passRule('cartoon'));
    registerRule(passRule('logo'));

    const out = await classifyImage(dummyImage, { kind: 'force', category: 'cartoon' });
    expect(out.category).toBe('cartoon');
    expect(out.candidates).toHaveLength(1);
    expect(out.candidates[0].detectorId).toBe('cartoon@fake-v1');
  });

  it('force override with an unregistered category throws', async () => {
    registerDetector(fakeDetector({ category: 'cartoon', confidence: 0.9 }));
    registerRule(passRule('cartoon'));

    await expect(
      classifyImage(dummyImage, { kind: 'force', category: 'nonexistent' }),
    ).rejects.toThrow(/no registered detector/);
  });

  it('ranks candidates deterministically: score desc → featureCount desc → category asc', async () => {
    registerDetector(fakeDetector({ category: 'cartoon', confidence: 0.5 }));
    registerDetector(
      fakeDetector({
        category: 'logo',
        confidence: 0.5 - 0.06, // exact tie after bonus: cartoon 0.52 vs logo 0.50
        features: [
          { kind: 'logo-mark', bbox: { x: 0, y: 0, width: 1, height: 1 }, polygon: { outer: [], holes: [] }, rgb: [0, 0, 0], areaPx: 1 },
        ],
      }),
    );
    registerRule(passRule('cartoon'));
    registerRule(passRule('logo'));

    const out = await classifyImage(dummyImage, { kind: 'auto' });
    expect(out.candidates.map((c) => c.category)).toEqual(['cartoon', 'logo']);
  });
});

// ─── Integration tests via runPerception ────────────────────────────────────

const W = 96;
const H = 96;

function blank(): Buffer {
  const b = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    b[i * 4] = 255; b[i * 4 + 1] = 255; b[i * 4 + 2] = 255; b[i * 4 + 3] = 255;
  }
  return b;
}

function fillRect(buf: Buffer, x0: number, y0: number, x1: number, y1: number, c: [number, number, number]) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (x < 0 || x >= W || y < 0 || y >= H) continue;
    const i = (y * W + x) * 4;
    buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = 255;
  }
}

async function rawToPng(buf: Buffer): Promise<Buffer> {
  return sharp(buf, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
}

describe('runPerception integration with auto-classifier (M-perc-7 e2e)', () => {
  beforeEach(() => {
    clearRegistry();
    _resetBuiltInDetectorsForTests();
    clearRules();
  });

  it('classifies a flat-color logo as logo (not cartoon/figure)', async () => {
    installBuiltInDetectors();
    installBuiltInRules();
    const buf = blank();
    // 3 black "glyphs" + green dot — same shape as the logo detector
    // synthetic test fixture.
    fillRect(buf, 10, 24, 18, 44, [10, 10, 10]);
    fillRect(buf, 24, 24, 32, 44, [10, 10, 10]);
    fillRect(buf, 38, 24, 46, 44, [10, 10, 10]);
    fillRect(buf, 60, 28, 78, 40, [40, 200, 80]);

    const result = await runPerception({ imageBytes: await rawToPng(buf) });
    expect(result.featureRecord.category).toBe('logo');
    expect(result.candidates[0].category).toBe('logo');
  });

  it('classifies a flower as botanical (not cartoon)', async () => {
    installBuiltInDetectors();
    installBuiltInRules();
    const buf = blank();
    // Yellow center disc + 5 magenta "petals" + 1 green leaf — copied
    // from the botanical detector synthetic fixture.
    const cx = 48, cy = 48;
    fillRect(buf, cx - 6, cy - 6, cx + 6, cy + 6, [240, 220, 60]); // yellow center
    fillRect(buf, cx - 3, cy - 22, cx + 3, cy - 12, [220, 50, 120]); // top petal
    fillRect(buf, cx + 12, cy - 12, cx + 22, cy - 2, [220, 50, 120]); // upper-right
    fillRect(buf, cx + 12, cy + 2, cx + 22, cy + 12, [220, 50, 120]); // lower-right
    fillRect(buf, cx - 22, cy + 2, cx - 12, cy + 12, [220, 50, 120]); // lower-left
    fillRect(buf, cx - 22, cy - 12, cx - 12, cy - 2, [220, 50, 120]); // upper-left
    fillRect(buf, cx - 6, cy + 18, cx + 6, cy + 28, [60, 180, 80]); // green leaf below

    const result = await runPerception({ imageBytes: await rawToPng(buf) });
    expect(result.featureRecord.category).toBe('botanical');
  });

  it('returns unknown for a fully-blank image', async () => {
    installBuiltInDetectors();
    installBuiltInRules();
    const result = await runPerception({ imageBytes: await rawToPng(blank()) });
    expect(result.featureRecord.category).toBe('unknown');
    expect(result.candidates.length).toBeGreaterThanOrEqual(2);
  });

  it('respects override.force for a smiley (still routes to cartoon)', async () => {
    installBuiltInDetectors();
    installBuiltInRules();
    const buf = blank();
    // outline rect
    for (let x = 10; x <= 86; x++) { fillRect(buf, x, 10, x, 10, [0, 0, 0]); fillRect(buf, x, 86, x, 86, [0, 0, 0]); }
    for (let y = 10; y <= 86; y++) { fillRect(buf, 10, y, 10, y, [0, 0, 0]); fillRect(buf, 86, y, 86, y, [0, 0, 0]); }
    fillRect(buf, 28, 32, 34, 38, [0, 0, 0]);
    fillRect(buf, 62, 32, 68, 38, [0, 0, 0]);
    fillRect(buf, 32, 62, 64, 64, [0, 0, 0]);

    const result = await runPerception({
      imageBytes: await rawToPng(buf),
      override: { kind: 'force', category: 'cartoon' },
    });
    expect(result.featureRecord.category).toBe('cartoon');
    // Forced path returns exactly one candidate.
    expect(result.candidates).toHaveLength(1);
  });

  it('passes physicalMm + maxDimension through to ingestion regardless of classifier', async () => {
    installBuiltInDetectors();
    installBuiltInRules();
    const buf = blank();
    fillRect(buf, 20, 20, 76, 76, [10, 10, 10]); // a single dark blob

    const result = await runPerception({
      imageBytes: await rawToPng(buf),
      physicalMm: { w: 50, h: 50 },
      maxDimension: 32,
    });
    expect(result.featureRecord.imageMeta.physicalMm).toEqual({ w: 50, h: 50 });
    expect(result.featureRecord.imageMeta.widthPx).toBeLessThanOrEqual(32);
  });
});

// EMPTY_PROFILE is unused but imported — keep the symbol referenced so
// the perception barrel test surface stays exercised.
void EMPTY_PROFILE;
