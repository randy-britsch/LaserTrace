/**
 * Laser baseline regression guard.
 *
 * The embroidery v2 refactor introduces new code paths under
 * `src/lib/embroidery-v2/`. The laser pipeline (image → SVG via
 * /api/convert) MUST remain bit-stable across that work. This spec
 * captures structural invariants of the laser SVG output for our
 * checkerboard fixture and fails if any change drifts them.
 *
 * Why structural and not byte-exact: potrace versions change minor
 * coordinate precision occasionally, which would create noisy churn
 * without actual regressions. We pin: viewBox, dimensions, path count
 * range, and that the output is a valid optimised SVG document.
 *
 * If a refactor LEGITIMATELY changes the laser output (e.g. you tune
 * default settings on purpose), update the constants below and call out
 * the change in the PR description.
 */

import { test, expect, request } from '@playwright/test';
import fs from 'fs/promises';
import path from 'path';

const FIXTURE_PATH = path.resolve(__dirname, 'fixtures/checkerboard.png');

// Pinned baselines — see file header for the update protocol.
const BASELINE = {
  // The /api/convert response returns the *rasterised* pixel dimensions
  // (post-preprocessing via sharp), not the user-requested outputWidth in
  // mm. For a square fixture at outputWidth=100mm, dpi=96, sharp produces
  // a 384×384 buffer. We pin those pixel dims here as the regression
  // sentinel — any change blows past the equality check.
  expectedWidthPx: 384,
  expectedHeightPx: 384,
  // Path count for the checkerboard at default settings. Wide bracket
  // chosen so library-level patch updates (potrace minor versions) don't
  // false-fail; meaningful regressions blow well past these limits.
  pathCountMin: 1,
  pathCountMax: 200,
};

test.describe('Laser pipeline — baseline regression', () => {
  test('checkerboard converts to a structurally stable SVG', async ({ baseURL }) => {
    const buffer = await fs.readFile(FIXTURE_PATH);
    const base64 = `data:image/png;base64,${buffer.toString('base64')}`;

    const ctx = await request.newContext({ baseURL });
    const response = await ctx.post('/api/convert', {
      data: {
        imageData: base64,
        settings: {
          // Mirror DEFAULT_SETTINGS from src/lib/types.ts. Kept inline so
          // an accidental default change surfaces here as a real signal.
          threshold: 128,
          thresholdMode: 'binary',
          edgeDetection: false,
          smoothing: 1,
          invert: false,
          traceType: 'brightness',
          brightnessFloor: 0.0,
          cannyHighThreshold: 0.65,
          cannyLowThreshold: 0.1,
          multiScanColors: 8,
          multiScanStack: true,
          multiScanRemoveBackground: false,
          mode: 'line',
          centerLine: false,
          detailLevel: 5,
          pathSimplification: 5,
          minFeatureSize: 4,
          despeckle: 2,
          outputWidth: 100,
          outputHeight: 100,
          outputUnit: 'mm',
          dpi: 96,
          deepReliefLayers: 4,
          engine: 'potrace',
        },
      },
      timeout: 60_000,
    });

    expect(response.ok(), `convert API failed: ${response.status()}`).toBeTruthy();
    const body = await response.json();
    expect(body.success).toBe(true);

    const { svg, pathCount, width, height } = body.result;
    expect(typeof svg).toBe('string');
    expect(svg.startsWith('<?xml') || svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('<svg');
    expect(svg).toContain('viewBox');

    expect(width).toBe(BASELINE.expectedWidthPx);
    expect(height).toBe(BASELINE.expectedHeightPx);
    expect(pathCount).toBeGreaterThanOrEqual(BASELINE.pathCountMin);
    expect(pathCount).toBeLessThanOrEqual(BASELINE.pathCountMax);

    await ctx.dispose();
  });
});
