import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderEmbroideryFont, measureEmbroideryText } from '@/lib/embroidery-font-renderer';
import { digitize, JUMP, STITCH, TRIM } from '@/lib/processing/stitch';
import { encode } from '@/lib/processing/stitch-encoder';
import { writePesV6 } from '@/lib/processing/pes-writer';
import { readPes } from '@/lib/processing/embroidery-reader';
import { analyzePesStitches } from '@/lib/embroidery/pes-stitch-diagnostics';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';

it('secures each internal trim in the 18 mm Allegria Randy sew-out', async () => {
  const originalFetch = global.fetch;
  const assetPath = '/fonts/embroidery/allegria-55-satin.json';
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => JSON.parse(readFileSync(join(process.cwd(), 'public', assetPath), 'utf8')),
  })) as unknown as typeof fetch;

  try {
    const bounds = await measureEmbroideryText('Randy', assetPath);
    expect(bounds).not.toBeNull();
    const width = 18 * bounds!.width / bounds!.height;
    const paths = await renderEmbroideryFont({
      text: 'Randy',
      fontId: 'allegria-55-satin',
      color: '#111827',
      bbox: { x: 50 - width / 2, y: 74.37, width, height: 18 / 0.85 },
      baseline: { x0: 0, x1: 0, y0: 0, y1: 0 },
      sizeMode: 'auto',
      fontSize: 18,
      imageWidth: 0,
      imageHeight: 0,
    }, assetPath);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="170mm" viewBox="0 0 100 170">${paths}</svg>`;
    const plan = digitize(svg, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      hoopWidth: 100,
      hoopHeight: 170,
    }, { fitToHoop: false });
    const original = encode(plan, { maxJumpLength: 120 });
    const locked = encode(plan, { maxJumpLength: 120, lockTrimmedRuns: true });
    const count = (cmd: number, stitches: typeof locked.stitches) => stitches.filter(stitch => stitch.cmd === cmd).length;

    expect([count(STITCH, original.stitches), count(JUMP, original.stitches), count(TRIM, original.stitches)])
      .toEqual([1498, 11, 8]);
    expect([count(STITCH, locked.stitches), count(JUMP, locked.stitches), count(TRIM, locked.stitches)])
      .toEqual([1554, 11, 8]);

    const decoded = readPes(writePesV6(locked, {
      hoopWidthMm: 100,
      hoopHeightMm: 170,
      designName: 'Randy lock regression',
    }));
    const audit = analyzePesStitches(decoded);
    // PES normalization removes four redundant stationary penetrations while
    // keeping the lock anchors and all 8 secured trim boundaries.
    expect(audit.commandCounts).toMatchObject({ stitches: 1550, jumps: 11, trims: 8 });
    if (!audit.sewnBounds) throw new Error('The lettering PES has no sewn bounds.');
    expect(audit.sewnBounds.maxX - audit.sewnBounds.minX).toBeCloseTo(41, 0);
    expect(audit.sewnBounds.maxY - audit.sewnBounds.minY).toBeCloseTo(17.6, 0);
    expect(audit.needlePenetrationsPerSquareMm.max).toBeLessThanOrEqual(20);
  } finally {
    global.fetch = originalFetch;
  }
});
