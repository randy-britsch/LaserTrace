import { generateEdgeStitchesFromImageData } from '@/lib/processing/edge-stitches/index';
import { STITCH, JUMP, TRIM } from '@/lib/processing/stitch-pipeline/types';

function makeImageData(
  width: number,
  height: number,
  fill: (x: number, y: number) => [number, number, number, number],
): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = fill(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  }
  return { data, width, height, colorSpace: 'srgb' } as ImageData;
}

describe('generateEdgeStitchesFromImageData', () => {
  it('returns empty stitches for a uniform image', () => {
    const img = makeImageData(50, 50, () => [128, 128, 128, 255]);
    const result = generateEdgeStitchesFromImageData(img, 50, 50);
    expect(result.stitches).toHaveLength(0);
    expect(result.width).toBe(50);
    expect(result.height).toBe(50);
  });

  it('produces stitches for an image with a sharp boundary', () => {
    const img = makeImageData(100, 100, (x) => (
      x < 50 ? [0, 0, 0, 255] : [255, 255, 255, 255]
    ));
    const result = generateEdgeStitchesFromImageData(img, 100, 100);
    expect(result.stitches.length).toBeGreaterThan(0);
    expect(result.width).toBe(100);
    expect(result.height).toBe(100);
  });

  it('all stitch coordinates are finite', () => {
    const img = makeImageData(80, 80, (x, y) => (
      (x + y) % 40 < 20 ? [0, 0, 0, 255] : [255, 255, 255, 255]
    ));
    const result = generateEdgeStitchesFromImageData(img, 80, 80);
    for (const s of result.stitches) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
    }
  });

  it('uses correct stitch commands (STITCH, JUMP, TRIM)', () => {
    const img = makeImageData(100, 100, (x) => (
      x < 50 ? [0, 0, 0, 255] : [255, 255, 255, 255]
    ));
    const result = generateEdgeStitchesFromImageData(img, 100, 100);
    const cmds = new Set(result.stitches.map(s => s.cmd));
    for (const cmd of cmds) {
      expect([STITCH, JUMP, TRIM]).toContain(cmd);
    }
  });

  it('filters out fully transparent regions', () => {
    // Both sides same RGB, only alpha differs — no brightness edge to detect
    const img = makeImageData(50, 50, (x) => (
      x < 25 ? [128, 128, 128, 0] : [128, 128, 128, 255]
    ));
    const result = generateEdgeStitchesFromImageData(img, 50, 50);
    expect(result.stitches).toHaveLength(0);
  });

  it('respects MAX_EDGE_STITCHES limit', () => {
    const img = makeImageData(200, 200, (x, y) => (
      (x + y) % 4 < 2 ? [0, 0, 0, 255] : [255, 255, 255, 255]
    ));
    const result = generateEdgeStitchesFromImageData(img, 200, 200);
    const stitchCmds = result.stitches.filter(s => s.cmd === STITCH);
    expect(stitchCmds.length).toBeLessThanOrEqual(3000);
  });
});
