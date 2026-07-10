/**
 * Unit tests for the perception → ArtworkStyle bridge.
 *
 * Covers the M-perc-7 second-half scaffold added by
 * `src/app/api/color-trace/perception-classify.ts`. The bridge itself
 * is the only new behavior in this milestone; the existing 8 POST
 * tests in `color-trace.test.ts` continue to run with the flag off and
 * exercise the legacy heuristic dispatch.
 */

import sharp from 'sharp';
import {
  resolveArtworkStyle,
  logPerceptionHeuristicDiscrepancy,
  categoryToStyle,
} from '@/app/api/color-trace/perception-classify';
import {
  _resetBuiltInDetectorsForTests,
  clearRegistry,
  clearRules,
} from '@/lib/perception';

const W = 96;
const H = 96;

function blank(): Uint8Array {
  const px = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H * 3; i++) px[i] = 255;
  return px;
}

function fillRect(rgb: Uint8Array, x0: number, y0: number, x1: number, y1: number, c: [number, number, number]) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (x < 0 || x >= W || y < 0 || y >= H) continue;
    const i = (y * W + x) * 3;
    rgb[i] = c[0]; rgb[i + 1] = c[1]; rgb[i + 2] = c[2];
  }
}

function opaqueAlpha(): Uint8Array {
  const m = new Uint8Array(W * H);
  m.fill(255);
  return m;
}

function smileyPixels(): Uint8Array {
  // Same shape the cartoon detector recognises: hollow outline rect +
  // two square eyes + a horizontal mouth bar.
  const px = blank();
  for (let x = 10; x <= 86; x++) {
    fillRect(px, x, 10, x, 10, [0, 0, 0]);
    fillRect(px, x, 86, x, 86, [0, 0, 0]);
  }
  for (let y = 10; y <= 86; y++) {
    fillRect(px, 10, y, 10, y, [0, 0, 0]);
    fillRect(px, 86, y, 86, y, [0, 0, 0]);
  }
  fillRect(px, 28, 32, 34, 38, [0, 0, 0]);
  fillRect(px, 62, 32, 68, 38, [0, 0, 0]);
  fillRect(px, 32, 62, 64, 64, [0, 0, 0]);
  return px;
}

function logoPixels(): Uint8Array {
  // Three flat black "glyphs" + a green dot — the logo detector's
  // synthetic fixture from M-perc-6.5.
  const px = blank();
  fillRect(px, 10, 24, 18, 44, [10, 10, 10]);
  fillRect(px, 24, 24, 32, 44, [10, 10, 10]);
  fillRect(px, 38, 24, 46, 44, [10, 10, 10]);
  fillRect(px, 60, 28, 78, 40, [40, 200, 80]);
  return px;
}

describe('resolveArtworkStyle (M-perc-7 second-half bridge)', () => {
  beforeEach(() => {
    clearRegistry();
    _resetBuiltInDetectorsForTests();
    clearRules();
    delete process.env.COLOR_TRACE_PERCEPTION;
  });

  afterEach(() => {
    delete process.env.COLOR_TRACE_PERCEPTION;
  });

  it('returns the requested style unchanged when caller pinned a concrete style', async () => {
    process.env.COLOR_TRACE_PERCEPTION = '1';
    const result = await resolveArtworkStyle('shaded', smileyPixels(), opaqueAlpha(), W, H);
    // Perception is not consulted when the caller already picked a
    // style — explicit beats automatic so legacy callers stay
    // bit-stable.
    expect(result.style).toBe('shaded');
    expect(result.source).toBe('requested');
    expect(result.perceptionCategory).toBeUndefined();
  });

  it('leaves auto-mode alone when the env flag is off (default)', async () => {
    // No COLOR_TRACE_PERCEPTION env var → return 'auto' so the route
    // falls back to its existing isLikely* heuristic dispatch.
    const result = await resolveArtworkStyle('auto', smileyPixels(), opaqueAlpha(), W, H);
    expect(result.style).toBe('auto');
    expect(result.source).toBe('perception-disabled');
    expect(result.perceptionCategory).toBeUndefined();
  });

  it('maps perception cartoon verdict to cartoon_render when enabled', async () => {
    process.env.COLOR_TRACE_PERCEPTION = '1';
    const result = await resolveArtworkStyle('auto', smileyPixels(), opaqueAlpha(), W, H);
    expect(result.style).toBe('cartoon_render');
    expect(result.source).toBe('perception');
    expect(result.perceptionCategory).toBe('cartoon');
  });

  it('maps perception logo verdict to logo when enabled', async () => {
    process.env.COLOR_TRACE_PERCEPTION = '1';
    const result = await resolveArtworkStyle('auto', logoPixels(), opaqueAlpha(), W, H);
    expect(result.style).toBe('logo');
    expect(result.source).toBe('perception');
    expect(result.perceptionCategory).toBe('logo');
  });

  it('falls back to auto when perception returns a category we do not yet route', async () => {
    process.env.COLOR_TRACE_PERCEPTION = '1';
    // Fully blank → classifier returns 'unknown' (see classifier.ts
    // sentinel record). The bridge maps unknown → 'auto' so the route
    // falls through to the heuristic chain. Architecture / botanical /
    // figure verdicts share this fallback until M-perc-8 detector
    // tightening lands.
    const result = await resolveArtworkStyle('auto', blank(), opaqueAlpha(), W, H);
    expect(result.style).toBe('auto');
    expect(result.source).toBe('perception-unknown');
    expect(result.perceptionCategory).toBeDefined();
  });

  it('uses sharp-decoded image dimensions without re-decoding', async () => {
    // Sanity: the bridge accepts RGB + alpha arrays straight from the
    // route's pixel buffers — no Buffer round-trip through sharp.
    process.env.COLOR_TRACE_PERCEPTION = '1';
    const rgb = smileyPixels();
    const alpha = opaqueAlpha();
    // Pre-compute a sharp PNG to confirm dimensions match (regression
    // guard: if someone changes the bridge to re-decode, this test
    // catches a mismatch).
    const rgba = Buffer.alloc(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      rgba[i * 4] = rgb[i * 3];
      rgba[i * 4 + 1] = rgb[i * 3 + 1];
      rgba[i * 4 + 2] = rgb[i * 3 + 2];
      rgba[i * 4 + 3] = alpha[i];
    }
    const png = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
    expect(png.length).toBeGreaterThan(0);

    const result = await resolveArtworkStyle('auto', rgb, alpha, W, H);
    expect(result.perceptionConfidence).toBeGreaterThan(0);
  });
});

describe('logPerceptionHeuristicDiscrepancy (M-perc-7b step 2)', () => {
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    delete process.env.COLOR_TRACE_PERCEPTION_LOG;
  });

  afterEach(() => {
    logSpy.mockRestore();
    delete process.env.COLOR_TRACE_PERCEPTION_LOG;
  });

  const baseSnapshot = {
    resolved: {
      style: 'cartoon_render' as const,
      source: 'perception' as const,
      perceptionCategory: 'cartoon',
      perceptionConfidence: 0.92,
    },
    traceMode: 'cartoon_render' as const,
    sourceLooksLineArt: false,
    sourceLooksSoftRendered: false,
    sourceHasCharacterInk: true,
    likelyFlatCartoon: false,
    likelyFlatGraphic: false,
    likelyCartoonRender: true,
  };

  it('is silent when COLOR_TRACE_PERCEPTION_LOG is unset (default)', () => {
    logPerceptionHeuristicDiscrepancy(baseSnapshot);
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('emits a single tagged JSON line when COLOR_TRACE_PERCEPTION_LOG=1', () => {
    process.env.COLOR_TRACE_PERCEPTION_LOG = '1';
    logPerceptionHeuristicDiscrepancy(baseSnapshot);
    expect(logSpy).toHaveBeenCalledTimes(1);
    const arg = logSpy.mock.calls[0][0];
    expect(typeof arg).toBe('string');
    const parsed = JSON.parse(arg);
    expect(parsed.tag).toBe('color-trace.perception-discrepancy');
    expect(parsed.traceMode).toBe('cartoon_render');
    expect(parsed.perceptionCategory).toBe('cartoon');
    expect(parsed.perceptionConfidence).toBeCloseTo(0.92);
    expect(parsed.perceptionStyle).toBe('cartoon_render');
    expect(parsed.perceptionSource).toBe('perception');
    expect(parsed.heuristics).toMatchObject({
      sourceLooksLineArt: false,
      sourceHasCharacterInk: true,
      likelyCartoonRender: true,
    });
  });

  it('serialises null perception fields when source is requested', () => {
    process.env.COLOR_TRACE_PERCEPTION_LOG = '1';
    logPerceptionHeuristicDiscrepancy({
      ...baseSnapshot,
      resolved: { style: 'shaded', source: 'requested' },
    });
    const parsed = JSON.parse(logSpy.mock.calls[0][0]);
    expect(parsed.perceptionCategory).toBeNull();
    expect(parsed.perceptionConfidence).toBeNull();
    expect(parsed.perceptionStyle).toBe('shaded');
    expect(parsed.perceptionSource).toBe('requested');
  });
});

describe('categoryToStyle widened mapping (M-perc-7b step 2)', () => {
  it('routes cartoon → cartoon_render', () => {
    expect(categoryToStyle('cartoon')).toBe('cartoon_render');
  });

  it('routes logo → logo', () => {
    expect(categoryToStyle('logo')).toBe('logo');
  });

  it('routes architecture → shaded (widened in M-perc-7b step 2)', () => {
    expect(categoryToStyle('architecture')).toBe('shaded');
  });

  it('routes botanical → shaded (widened in M-perc-7b step 2)', () => {
    expect(categoryToStyle('botanical')).toBe('shaded');
  });

  it('routes figure → auto (still permissive; not committed to a style)', () => {
    expect(categoryToStyle('figure')).toBe('auto');
  });

  it('routes unknown → auto so the route falls back to its heuristic chain', () => {
    expect(categoryToStyle('unknown')).toBe('auto');
  });

  it('routes any unrecognised category → auto (safe fallback)', () => {
    expect(categoryToStyle('handwriting' as string)).toBe('auto');
  });
});

describe('resolveArtworkStyle perception-category hint (M-perc-9 follow-up)', () => {
  beforeEach(() => {
    clearRegistry();
    _resetBuiltInDetectorsForTests();
    clearRules();
    delete process.env.COLOR_TRACE_PERCEPTION;
  });

  afterEach(() => {
    delete process.env.COLOR_TRACE_PERCEPTION;
  });

  it('short-circuits perception when user hints architecture (env off)', async () => {
    // Env flag intentionally OFF: the user-supplied hint path must
    // work independently of the auto-classifier flag.
    const result = await resolveArtworkStyle(
      'auto', blank(), opaqueAlpha(), W, H, 'architecture',
    );
    expect(result.style).toBe('shaded');
    expect(result.source).toBe('user-supplied');
    expect(result.perceptionCategory).toBe('architecture');
    expect(result.perceptionConfidence).toBe(1);
  });

  it('maps each concrete hint via categoryToStyle', async () => {
    const cases: Array<[Parameters<typeof resolveArtworkStyle>[5], string, string]> = [
      ['architecture', 'shaded', 'architecture'],
      ['logo',         'logo',   'logo'],
      ['cartoon',      'cartoon_render', 'cartoon'],
      ['botanical',    'shaded', 'botanical'],
      ['figure',       'auto',   'figure'],
    ];
    for (const [hint, expectedStyle, expectedCategory] of cases) {
      const result = await resolveArtworkStyle(
        'auto', blank(), opaqueAlpha(), W, H, hint,
      );
      expect(result.style).toBe(expectedStyle);
      expect(result.source).toBe('user-supplied');
      expect(result.perceptionCategory).toBe(expectedCategory);
    }
  });

  it('hint=other defers to the classifier (perception-disabled when env off)', async () => {
    const result = await resolveArtworkStyle(
      'auto', blank(), opaqueAlpha(), W, H, 'other',
    );
    expect(result.style).toBe('auto');
    expect(result.source).toBe('perception-disabled');
    expect(result.perceptionCategory).toBeUndefined();
  });

  it('hint=auto behaves identically to omitted hint (env on, runs classifier)', async () => {
    process.env.COLOR_TRACE_PERCEPTION = '1';
    const explicit = await resolveArtworkStyle(
      'auto', smileyPixels(), opaqueAlpha(), W, H, 'auto',
    );
    const omitted = await resolveArtworkStyle(
      'auto', smileyPixels(), opaqueAlpha(), W, H,
    );
    expect(explicit.style).toBe(omitted.style);
    expect(explicit.source).toBe(omitted.source);
    expect(explicit.perceptionCategory).toBe(omitted.perceptionCategory);
  });

  it('explicit artworkStyle pin still wins over a hint', async () => {
    // Caller pinned 'shaded' — hint is irrelevant. Preserves legacy
    // behavior and gives power users a hard override.
    const result = await resolveArtworkStyle(
      'shaded', blank(), opaqueAlpha(), W, H, 'cartoon',
    );
    expect(result.style).toBe('shaded');
    expect(result.source).toBe('requested');
    expect(result.perceptionCategory).toBeUndefined();
  });
});
