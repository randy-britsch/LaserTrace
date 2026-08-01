import {
  computeBoundingBox,
  fitToHoop,
} from '@/lib/processing/stitch-pipeline/hoop-fitter';
import type { StitchBlock } from '@/lib/processing/stitch-pipeline/types';

const STITCH_CMD = 0;

function makeBlock(color: string, stitches: { x: number; y: number }[]): StitchBlock {
  return {
    color,
    stitches: stitches.map(s => ({ x: s.x, y: s.y, cmd: STITCH_CMD })),
  };
}

describe('hoop-fitter', () => {
  describe('computeBoundingBox', () => {
    it('computes correct bounding box for normal blocks', () => {
      const blocks = [
        makeBlock('#ff0000', [
          { x: 10, y: 20 },
          { x: 30, y: 40 },
        ]),
        makeBlock('#0000ff', [
          { x: 5, y: 15 },
          { x: 25, y: 50 },
        ]),
      ];
      const bbox = computeBoundingBox(blocks);
      expect(bbox).not.toBeNull();
      expect(bbox!.minX).toBe(5);
      expect(bbox!.minY).toBe(15);
      expect(bbox!.maxX).toBe(30);
      expect(bbox!.maxY).toBe(50);
    });

    it('skips NaN coordinates', () => {
      const blocks = [
        makeBlock('#ff0000', [
          { x: 10, y: 20 },
          { x: NaN, y: 40 },
          { x: 30, y: NaN },
        ]),
      ];
      const bbox = computeBoundingBox(blocks);
      expect(bbox).not.toBeNull();
      expect(bbox!.minX).toBe(10);
      expect(bbox!.minY).toBe(20);
      expect(bbox!.maxX).toBe(10);
      expect(bbox!.maxY).toBe(20);
    });

    it('returns null for empty blocks', () => {
      expect(computeBoundingBox([])).toBeNull();
    });

    it('returns null when all coordinates are NaN', () => {
      const blocks = [
        makeBlock('#ff0000', [
          { x: NaN, y: NaN },
          { x: Infinity, y: -Infinity },
        ]),
      ];
      expect(computeBoundingBox(blocks)).toBeNull();
    });

    it('handles a single stitch correctly', () => {
      const blocks = [makeBlock('#000', [{ x: 42, y: 73 }])];
      const bbox = computeBoundingBox(blocks);
      expect(bbox).not.toBeNull();
      expect(bbox!.minX).toBe(42);
      expect(bbox!.minY).toBe(73);
      expect(bbox!.maxX).toBe(42);
      expect(bbox!.maxY).toBe(73);
    });
  });

  describe('fitToHoop', () => {
    it('returns empty result for empty blocks', () => {
      const result = fitToHoop([], 100, 100);
      expect(result.blocks).toEqual([]);
      expect(result.width).toBe(0);
      expect(result.height).toBe(0);
    });

    it('does not scale when design fits within hoop', () => {
      // Design: 20mm x 20mm, Hoop: 100mm x 100mm
      // scale = min(100/20, 100/20, 1) = 1 (clamped to 1)
      const blocks = [
        makeBlock('#ff0000', [
          { x: 0, y: 0 },
          { x: 20, y: 20 },
        ]),
      ];
      const result = fitToHoop(blocks, 100, 100);

      expect(result.width).toBeCloseTo(20, 6);
      expect(result.height).toBeCloseTo(20, 6);
      expect(result.blocks).toHaveLength(1);

      // Design is centered: offset = (100 - 20) / 2 = 40
      const stitches = result.blocks[0].stitches;
      expect(stitches[0].x).toBeCloseTo(40, 6);
      expect(stitches[0].y).toBeCloseTo(40, 6);
      expect(stitches[1].x).toBeCloseTo(60, 6);
      expect(stitches[1].y).toBeCloseTo(60, 6);
    });

    it('scales down when design is larger than hoop', () => {
      // Design: 200mm x 100mm, Hoop: 100mm x 100mm
      // scale = min(100/200, 100/100, 1) = 0.5
      const blocks = [
        makeBlock('#ff0000', [
          { x: 0, y: 0 },
          { x: 200, y: 100 },
        ]),
      ];
      const result = fitToHoop(blocks, 100, 100);

      expect(result.width).toBeCloseTo(100, 6);
      expect(result.height).toBeCloseTo(50, 6);

      // scale=0.5: finalW=100, finalH=50
      // offsetX = (100-100)/2 - 0*0.5 = 0
      // offsetY = (100-50)/2 - 0*0.5 = 25
      const stitches = result.blocks[0].stitches;
      expect(stitches[0].x).toBeCloseTo(0, 6);
      expect(stitches[0].y).toBeCloseTo(25, 6);
      expect(stitches[1].x).toBeCloseTo(100, 6);
      expect(stitches[1].y).toBeCloseTo(75, 6);
    });

    it('keeps a requested safety margin inside the hoop', () => {
      const blocks = [
        makeBlock('#000000', [
          { x: 0, y: 0 },
          { x: 100, y: 100 },
        ]),
      ];
      const result = fitToHoop(blocks, 100, 100, 3);
      const stitches = result.blocks[0].stitches;

      expect(result.width).toBeCloseTo(94, 6);
      expect(result.height).toBeCloseTo(94, 6);
      expect(stitches[0].x).toBeCloseTo(3, 6);
      expect(stitches[0].y).toBeCloseTo(3, 6);
      expect(stitches[1].x).toBeCloseTo(97, 6);
      expect(stitches[1].y).toBeCloseTo(97, 6);
    });

    it('filters out blocks with NaN coordinates and warns', () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

      const blocks = [
        makeBlock('#ff0000', [
          { x: NaN, y: 10 },
          { x: 20, y: 30 },
        ]),
        makeBlock('#0000ff', [
          { x: 5, y: 5 },
          { x: 15, y: 15 },
        ]),
      ];

      const result = fitToHoop(blocks, 100, 100);
      // First block filtered out (contains NaN)
      expect(result.blocks).toHaveLength(1);
      expect(result.blocks[0].color).toBe('#0000ff');
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('filtered block with color #ff0000')
      );

      warnSpy.mockRestore();
    });

    it('returns empty result when all blocks have NaN coordinates', () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

      const blocks = [
        makeBlock('#ff0000', [{ x: NaN, y: NaN }]),
      ];
      const result = fitToHoop(blocks, 100, 100);
      expect(result.blocks).toEqual([]);
      expect(result.width).toBe(0);
      expect(result.height).toBe(0);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('no valid blocks remain')
      );

      warnSpy.mockRestore();
    });

    it('handles a single stitch (point design)', () => {
      // Single point: designW = 0 || 1 = 1, designH = 0 || 1 = 1
      const blocks = [makeBlock('#ff0000', [{ x: 50, y: 50 }])];
      const result = fitToHoop(blocks, 100, 100);

      expect(result.blocks).toHaveLength(1);
      // scale = min(100/1, 100/1, 1) = 1
      // finalW=1, finalH=1
      // offsetX = (100-1)/2 - 50*1 = 49.5 - 50 = -0.5
      // offsetY = same = -0.5
      // stitch: 50*1 + (-0.5) = 49.5
      expect(result.blocks[0].stitches[0].x).toBeCloseTo(49.5, 6);
      expect(result.blocks[0].stitches[0].y).toBeCloseTo(49.5, 6);
    });

    it('centers design correctly in hoop', () => {
      // Design at (10,10)-(30,30), 20x20mm in 100x100mm hoop
      // scale = 1
      // offsetX = (100-20)/2 - 10*1 = 40 - 10 = 30
      // offsetY = same = 30
      const blocks = [
        makeBlock('#ff0000', [
          { x: 10, y: 10 },
          { x: 30, y: 30 },
        ]),
      ];
      const result = fitToHoop(blocks, 100, 100);

      const stitches = result.blocks[0].stitches;
      // Center of design should be at center of hoop (50, 50)
      const centerX = (stitches[0].x + stitches[1].x) / 2;
      const centerY = (stitches[0].y + stitches[1].y) / 2;
      expect(centerX).toBeCloseTo(50, 6);
      expect(centerY).toBeCloseTo(50, 6);
    });

    it('clamps hoop dimensions to 10mm minimum', () => {
      // Tiny hoop: 2mm x 3mm => clamped to 10mm x 10mm
      // Design: 5x5, scale = min(10/5, 10/5, 1) = 1
      const blocks = [
        makeBlock('#ff0000', [
          { x: 0, y: 0 },
          { x: 5, y: 5 },
        ]),
      ];
      const result = fitToHoop(blocks, 2, 3);

      // safeHoopW = 10, safeHoopH = 10
      // scale = min(10/5, 10/5, 1) = 1
      // offsetX = (10-5)/2 = 2.5
      // offsetY = (10-5)/2 = 2.5
      expect(result.blocks[0].stitches[0].x).toBeCloseTo(2.5, 6);
      expect(result.blocks[0].stitches[0].y).toBeCloseTo(2.5, 6);
      expect(result.blocks[0].stitches[1].x).toBeCloseTo(7.5, 6);
      expect(result.blocks[0].stitches[1].y).toBeCloseTo(7.5, 6);
    });

    it('preserves stitch command values', () => {
      const blocks: StitchBlock[] = [{
        color: '#ff0000',
        stitches: [
          { x: 0, y: 0, cmd: 0 },
          { x: 10, y: 10, cmd: 1 },
          { x: 20, y: 20, cmd: 2 },
        ],
      }];
      const result = fitToHoop(blocks, 100, 100);
      expect(result.blocks[0].stitches[0].cmd).toBe(0);
      expect(result.blocks[0].stitches[1].cmd).toBe(1);
      expect(result.blocks[0].stitches[2].cmd).toBe(2);
    });

    it('preserves block color', () => {
      const blocks = [makeBlock('#abcdef', [{ x: 0, y: 0 }, { x: 10, y: 10 }])];
      const result = fitToHoop(blocks, 100, 100);
      expect(result.blocks[0].color).toBe('#abcdef');
    });
  });
});
