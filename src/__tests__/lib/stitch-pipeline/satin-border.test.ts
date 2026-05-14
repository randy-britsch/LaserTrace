import { generateSatinBorder } from '@/lib/processing/stitch-pipeline/satin-border';
import { STITCH, JUMP } from '@/lib/processing/stitch-pipeline/types';
import type { StitchBlock } from '@/lib/processing/stitch-pipeline/types';

const sampleBlocks: StitchBlock[] = [
  {
    color: '#ff0000',
    stitches: [
      { x: 10, y: 10, cmd: STITCH },
      { x: 50, y: 10, cmd: STITCH },
      { x: 50, y: 50, cmd: STITCH },
      { x: 10, y: 50, cmd: STITCH },
    ],
  },
];

describe('generateSatinBorder', () => {
  it('returns a StitchBlock with the specified color', () => {
    const border = generateSatinBorder(sampleBlocks, '#000000');
    expect(border).not.toBeNull();
    expect(border!.color).toBe('#000000');
  });

  it('produces stitches that form a rectangle around the design', () => {
    const border = generateSatinBorder(sampleBlocks, '#111111');
    expect(border).not.toBeNull();

    const stitches = border!.stitches.filter(s => s.cmd === STITCH);
    expect(stitches.length).toBeGreaterThan(20);

    const xs = stitches.map(s => s.x);
    const ys = stitches.map(s => s.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    // Border should extend beyond the design bounds
    expect(minX).toBeLessThan(10);
    expect(maxX).toBeGreaterThan(50);
    expect(minY).toBeLessThan(10);
    expect(maxY).toBeGreaterThan(50);
  });

  it('returns null for empty blocks', () => {
    const border = generateSatinBorder([], '#000000');
    expect(border).toBeNull();
  });

  it('includes JUMP commands between sides', () => {
    const border = generateSatinBorder(sampleBlocks, '#000000');
    expect(border).not.toBeNull();
    const jumps = border!.stitches.filter(s => s.cmd === JUMP);
    expect(jumps.length).toBeGreaterThanOrEqual(3);
  });

  it('all coordinates are finite', () => {
    const border = generateSatinBorder(sampleBlocks, '#000000');
    expect(border).not.toBeNull();
    for (const s of border!.stitches) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
    }
  });

  it('respects custom column width', () => {
    const narrow = generateSatinBorder(sampleBlocks, '#000000', 1.0);
    const wide = generateSatinBorder(sampleBlocks, '#000000', 4.0);
    expect(narrow).not.toBeNull();
    expect(wide).not.toBeNull();

    const narrowXs = narrow!.stitches.filter(s => s.cmd === STITCH).map(s => s.x);
    const wideXs = wide!.stitches.filter(s => s.cmd === STITCH).map(s => s.x);
    const narrowSpread = Math.max(...narrowXs) - Math.min(...narrowXs);
    const wideSpread = Math.max(...wideXs) - Math.min(...wideXs);

    expect(wideSpread).toBeGreaterThan(narrowSpread);
  });
});
