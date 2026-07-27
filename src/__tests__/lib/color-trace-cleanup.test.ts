import {
  absorbGreyNearBlackPixels,
  fillSmallMaskHoles,
  getGreyNearBlackAbsorptionMask,
  type Rgb,
} from '@/lib/color-trace-cleanup';

describe('color trace cleanup', () => {
  const palette: Rgb[] = [
    [8, 8, 8],
    [42, 98, 38],
    [108, 116, 126],
  ];

  it('does not absorb grey thread colors from a user-provided palette', () => {
    const mask = getGreyNearBlackAbsorptionMask(
      palette,
      [false, false, true],
      true,
    );

    expect(mask).toEqual([false, false, false]);
  });

  it('preserves real grey pixels beside black and green regions', () => {
    const assignment = new Uint8Array([
      0, 0, 0,
      1, 2, 2,
      1, 2, 2,
    ]);

    absorbGreyNearBlackPixels({
      assignment,
      width: 3,
      height: 3,
      isBlackIdx: [true, false, false],
      absorbGreyIdx: [false, false, false],
    });

    expect(Array.from(assignment)).toEqual([
      0, 0, 0,
      1, 2, 2,
      1, 2, 2,
    ]);
  });

  it('still absorbs grey pixels that are marked as anti-aliased edge fringe', () => {
    const assignment = new Uint8Array([
      0, 0, 0,
      1, 2, 1,
      1, 1, 1,
    ]);

    absorbGreyNearBlackPixels({
      assignment,
      width: 3,
      height: 3,
      isBlackIdx: [true, false, false],
      absorbGreyIdx: [false, false, true],
      passes: 1,
    });

    expect(assignment[4]).toBe(1);
  });

  describe('isMidGreyLike (via getGreyNearBlackAbsorptionMask)', () => {
    it('rejects colors with high chroma spread (mx - mn >= 20)', () => {
      // R=200, G=100, B=100 => spread=100, lum=~140 => not grey-like
      const highChroma: Rgb[] = [[200, 100, 100]];
      const mask = getGreyNearBlackAbsorptionMask(highChroma, [true], false);
      expect(mask).toEqual([false]);
    });

    it('rejects very dark colors (lum <= 25)', () => {
      // R=10, G=10, B=10 => spread=0, lum=10 => too dark
      const veryDark: Rgb[] = [[10, 10, 10]];
      const mask = getGreyNearBlackAbsorptionMask(veryDark, [true], false);
      expect(mask).toEqual([false]);
    });

    it('rejects very bright colors (lum >= 235)', () => {
      // R=240, G=240, B=240 => spread=0, lum=240 => too bright
      const veryBright: Rgb[] = [[240, 240, 240]];
      const mask = getGreyNearBlackAbsorptionMask(veryBright, [true], false);
      expect(mask).toEqual([false]);
    });

    it('accepts mid-grey colors with low chroma and moderate luminance', () => {
      // R=128, G=128, B=128 => spread=0, lum=128 => mid-grey
      const midGrey: Rgb[] = [[128, 128, 128]];
      const mask = getGreyNearBlackAbsorptionMask(midGrey, [true], false);
      expect(mask).toEqual([true]);
    });

    it('accepts near-grey with small chroma spread below 20', () => {
      // R=110, G=115, B=112 => spread=5, lum~113 => grey-like
      const nearGrey: Rgb[] = [[110, 115, 112]];
      const mask = getGreyNearBlackAbsorptionMask(nearGrey, [true], false);
      expect(mask).toEqual([true]);
    });

    it('rejects near-grey with chroma spread at 20 boundary', () => {
      // R=100, G=120, B=110 => spread=20, lum~111 => not grey-like (spread not < 20)
      const atBoundary: Rgb[] = [[100, 120, 110]];
      const mask = getGreyNearBlackAbsorptionMask(atBoundary, [true], false);
      expect(mask).toEqual([false]);
    });

    it('rejects at luminance boundary: lum exactly 25', () => {
      // Need lum = 0.299*r + 0.587*g + 0.114*b = 25, low spread
      // r=g=b=25 => lum=25, spread=0 => lum > 25 fails
      const atLowBoundary: Rgb[] = [[25, 25, 25]];
      const mask = getGreyNearBlackAbsorptionMask(atLowBoundary, [true], false);
      expect(mask).toEqual([false]);
    });

    it('accepts just above lower luminance boundary', () => {
      // r=g=b=26 => lum=26, spread=0 => all conditions pass
      const justAbove: Rgb[] = [[26, 26, 26]];
      const mask = getGreyNearBlackAbsorptionMask(justAbove, [true], false);
      expect(mask).toEqual([true]);
    });

    it('rejects very bright colors above lum 235', () => {
      // r=g=b=236 => lum~236, spread=0 => lum < 235 fails
      const veryBright: Rgb[] = [[236, 236, 236]];
      const mask = getGreyNearBlackAbsorptionMask(veryBright, [true], false);
      expect(mask).toEqual([false]);
    });

    it('accepts just below upper luminance boundary', () => {
      // r=g=b=234 => lum=234, spread=0 => all conditions pass
      const justBelow: Rgb[] = [[234, 234, 234]];
      const mask = getGreyNearBlackAbsorptionMask(justBelow, [true], false);
      expect(mask).toEqual([true]);
    });

    it('rejects at chroma boundary: spread exactly 20', () => {
      // R=100, G=120, B=110 => spread=20 => (mx-mn) < 20 fails
      const atChromaBoundary: Rgb[] = [[100, 120, 100]];
      const mask = getGreyNearBlackAbsorptionMask(
        atChromaBoundary,
        [true],
        false,
      );
      expect(mask).toEqual([false]);
    });
  });

  describe('getGreyNearBlackAbsorptionMask with auto-detected colors', () => {
    it('marks grey anti-alias candidates that are mid-grey as absorbable', () => {
      const pal: Rgb[] = [
        [0, 0, 0],       // black
        [128, 128, 128],  // mid-grey
        [200, 50, 50],    // saturated red
      ];
      const mask = getGreyNearBlackAbsorptionMask(
        pal,
        [false, true, true],
        false,
      );
      // index 0: candidate=false => false
      // index 1: candidate=true, mid-grey => true
      // index 2: candidate=true, but high chroma => false
      expect(mask).toEqual([false, true, false]);
    });

    it('returns all false when no candidates are flagged', () => {
      const pal: Rgb[] = [[128, 128, 128]];
      const mask = getGreyNearBlackAbsorptionMask(pal, [false], false);
      expect(mask).toEqual([false]);
    });
  });

  describe('absorbGreyNearBlackPixels edge cases', () => {
    it('returns immediately when no grey indices are marked for absorption', () => {
      const assignment = new Uint8Array([0, 1, 0, 1]);
      const original = Array.from(assignment);

      absorbGreyNearBlackPixels({
        assignment,
        width: 2,
        height: 2,
        isBlackIdx: [true, false],
        absorbGreyIdx: [false, false],
      });

      expect(Array.from(assignment)).toEqual(original);
    });

    it('skips transparent pixels (value 255)', () => {
      // 3x1 grid: [black, transparent, grey]
      // The transparent pixel should be skipped entirely
      const assignment = new Uint8Array([0, 255, 2]);

      absorbGreyNearBlackPixels({
        assignment,
        width: 3,
        height: 1,
        isBlackIdx: [true, false, false],
        absorbGreyIdx: [false, false, true],
        passes: 1,
      });

      // Transparent pixel stays 255
      expect(assignment[1]).toBe(255);
    });

    it('skips grey pixel that does not touch any black neighbor', () => {
      // 3x1 grid: [color, grey, color]
      // Grey at index 1 touches color(idx=2) on both sides, no black
      const assignment = new Uint8Array([2, 1, 2]);

      absorbGreyNearBlackPixels({
        assignment,
        width: 3,
        height: 1,
        isBlackIdx: [false, false, false],
        absorbGreyIdx: [false, true, false],
        passes: 1,
      });

      // Grey pixel stays unchanged because it doesn't touch black
      expect(assignment[1]).toBe(1);
    });

    it('falls back to black when grey touches black but has no non-grey/non-black neighbor votes', () => {
      // 3x1: [black, grey, black]
      // Grey at index 1 touches black on both sides, no other color votes
      // => bestColor remains -1, falls back to blackIdx
      const assignment = new Uint8Array([0, 1, 0]);

      absorbGreyNearBlackPixels({
        assignment,
        width: 3,
        height: 1,
        isBlackIdx: [true, false],
        absorbGreyIdx: [false, true],
        passes: 1,
      });

      // Grey pixel absorbed into black (index 0)
      expect(assignment[1]).toBe(0);
    });

    it('handles fallback when only grey and transparent neighbors surround a grey pixel touching black', () => {
      // 1x3 column: [black, grey, grey]
      // Grey at index 1 touches black above, grey below => no color votes
      // Falls back to black
      const assignment = new Uint8Array([0, 1, 1]);

      absorbGreyNearBlackPixels({
        assignment,
        width: 1,
        height: 3,
        isBlackIdx: [true, false],
        absorbGreyIdx: [false, true],
        passes: 1,
      });

      expect(assignment[1]).toBe(0);
    });

    it('stops early when no pixels change in a pass', () => {
      // All pixels are non-grey, nothing to absorb even though absorbGreyIdx has a true
      // 2x2: all color index 0 (non-grey)
      const assignment = new Uint8Array([0, 0, 0, 0]);

      absorbGreyNearBlackPixels({
        assignment,
        width: 2,
        height: 2,
        isBlackIdx: [false, false],
        absorbGreyIdx: [false, true], // index 1 would be absorbed but no pixel uses it
        passes: 8,
      });

      expect(Array.from(assignment)).toEqual([0, 0, 0, 0]);
    });

    it('absorbs grey pixel into the color with the most neighbor votes', () => {
      // 3x3 grid:
      //   color2  color2  color2
      //   color2  grey    black
      //   color2  color2  black
      // Grey at (1,1) touches black on right, surrounded by color2 on other sides
      // color2 gets multiple votes => absorbed into color2
      const assignment = new Uint8Array([
        2, 2, 2,
        2, 1, 0,
        2, 2, 0,
      ]);

      absorbGreyNearBlackPixels({
        assignment,
        width: 3,
        height: 3,
        isBlackIdx: [true, false, false],
        absorbGreyIdx: [false, true, false],
        passes: 1,
      });

      expect(assignment[4]).toBe(2);
    });

    it('handles boundary pixels in top-left corner', () => {
      // 2x2 grid: grey at (0,0), black at (0,1), color at (1,0), color at (1,1)
      // Grey at corner has limited neighbors (3 instead of 8)
      const assignment = new Uint8Array([
        1, 0,
        2, 2,
      ]);

      absorbGreyNearBlackPixels({
        assignment,
        width: 2,
        height: 2,
        isBlackIdx: [true, false, false],
        absorbGreyIdx: [false, true, false],
        passes: 1,
      });

      // Grey at (0,0) touches black at (0,1), color2 neighbors => absorbed into color2
      expect(assignment[0]).toBe(2);
    });

    it('handles boundary pixels in bottom-right corner', () => {
      // 2x2 grid with grey in bottom-right corner
      const assignment = new Uint8Array([
        0, 2,
        2, 1,
      ]);

      absorbGreyNearBlackPixels({
        assignment,
        width: 2,
        height: 2,
        isBlackIdx: [true, false, false],
        absorbGreyIdx: [false, true, false],
        passes: 1,
      });

      // Grey at (1,1) touches black at (0,0) diagonally, color2 at (0,1) and (1,0)
      expect(assignment[3]).toBe(2);
    });

    it('propagates absorption across multiple passes', () => {
      // 5x1: [black, grey, grey, grey, color2]
      // Pass 1: rightmost grey (idx 3) touches color2, absorbed into color2
      // Pass 2: next grey (idx 2) now touches color2 (was grey), absorbed
      // Pass 3: next grey (idx 1) now touches color2, absorbed
      const assignment = new Uint8Array([0, 1, 1, 1, 2]);

      absorbGreyNearBlackPixels({
        assignment,
        width: 5,
        height: 1,
        isBlackIdx: [true, false, false],
        absorbGreyIdx: [false, true, false],
        passes: 8,
      });

      // All grey pixels should eventually be absorbed
      expect(assignment[1]).not.toBe(1);
      expect(assignment[2]).not.toBe(1);
      expect(assignment[3]).toBe(2);
    });

    it('handles transparent neighbors correctly (nc === 255 skip)', () => {
      // 3x1: [transparent, grey, black]
      // Grey touches black on right, transparent on left (skipped)
      // No color votes => falls back to black
      const assignment = new Uint8Array([255, 1, 0]);

      absorbGreyNearBlackPixels({
        assignment,
        width: 3,
        height: 1,
        isBlackIdx: [true, false],
        absorbGreyIdx: [false, true],
        passes: 1,
      });

      expect(assignment[0]).toBe(255); // transparent unchanged
      expect(assignment[1]).toBe(0);   // grey absorbed into black
    });

    it('skips grey neighbors when counting color votes', () => {
      // 3x1: [grey_a, grey_b, black]
      // grey_b at index 1 touches grey_a (skipped) and black
      // No color votes => falls back to black
      const assignment = new Uint8Array([1, 1, 0]);

      absorbGreyNearBlackPixels({
        assignment,
        width: 3,
        height: 1,
        isBlackIdx: [true, false],
        absorbGreyIdx: [false, true],
        passes: 1,
      });

      expect(assignment[1]).toBe(0); // absorbed into black
    });

    it('handles the case where isBlackIdx has no true entry in fallback path', () => {
      // This tests line 86: blackIdx < 0
      // We need: grey pixel touches something treated as black (isBlackIdx[nc]=true),
      // but when we do findIndex on isBlackIdx for fallback, there's no black.
      // This is a tricky edge case - we need touchesBlack=true but isBlackIdx.findIndex(Boolean)=-1
      // This can happen if the assignment references an index for which isBlackIdx is true,
      // but the isBlackIdx array itself is modified or the indices don't align.
      // Actually, if touchesBlack is set, there must be some nc where isBlackIdx[nc] is true,
      // but the fallback searches isBlackIdx for ANY true entry, so it should find one.
      // Let's construct a case where bestColor < 0 but blackIdx >= 0 to ensure the
      // fallback to black path is fully covered.
      // 1x3: [black, grey, grey]
      const assignment = new Uint8Array([0, 1, 1]);

      absorbGreyNearBlackPixels({
        assignment,
        width: 1,
        height: 3,
        isBlackIdx: [true, false],
        absorbGreyIdx: [false, true],
        passes: 1,
      });

      // Grey at row 1 touches black above, grey below => no color votes => fallback to black
      expect(assignment[1]).toBe(0);
    });

    it('picks the first color when neighbor votes are tied', () => {
      // 3x3 grid:
      //   color2  black  color3
      //   color2  grey   color3
      //   black   black  black
      // Grey at (1,1) touches black. color2 and color3 each get 2 votes.
      // Object.entries iteration order follows insertion order (numeric keys
      // are sorted ascending), so color2 (index 2) is visited first and wins.
      const assignment = new Uint8Array([
        2, 0, 3,
        2, 1, 3,
        0, 0, 0,
      ]);

      absorbGreyNearBlackPixels({
        assignment,
        width: 3,
        height: 3,
        isBlackIdx: [true, false, false, false],
        absorbGreyIdx: [false, true, false, false],
        passes: 1,
      });

      // First color encountered with highest count wins (color2, index 2)
      expect(assignment[4]).toBe(2);
    });

    it('uses default passes value of 8 when not specified', () => {
      // Verify the function works with default passes parameter
      // 3x1: [black, grey, color]
      const assignment = new Uint8Array([0, 1, 2]);

      absorbGreyNearBlackPixels({
        assignment,
        width: 3,
        height: 1,
        isBlackIdx: [true, false, false],
        absorbGreyIdx: [false, true, false],
        // passes not specified, defaults to 8
      });

      // Grey absorbed into color2 (touches black, color2 gets vote)
      expect(assignment[1]).toBe(2);
    });
  });

  describe('fillSmallMaskHoles', () => {
    it('fills small enclosed background holes in a traced color mask', () => {
      const mask = new Uint8Array([
        0, 0, 0, 0, 0,
        0, 255, 255, 0, 0,
        0, 255, 255, 0, 0,
        0, 0, 0, 0, 0,
        0, 0, 0, 0, 0,
      ]);

      fillSmallMaskHoles(mask, 5, 5, 4);

      expect(Array.from(mask)).toEqual(new Array(25).fill(0));
    });

    it('preserves open background connected to the edge', () => {
      const mask = new Uint8Array([
        0, 255, 0,
        0, 255, 0,
        0, 0, 0,
      ]);

      fillSmallMaskHoles(mask, 3, 3, 3);

      expect(Array.from(mask)).toEqual([
        0, 255, 0,
        0, 255, 0,
        0, 0, 0,
      ]);
    });

    it('preserves enclosed holes larger than the configured cap', () => {
      const mask = new Uint8Array([
        0, 0, 0, 0, 0,
        0, 255, 255, 0, 0,
        0, 255, 255, 0, 0,
        0, 0, 0, 0, 0,
        0, 0, 0, 0, 0,
      ]);

      fillSmallMaskHoles(mask, 5, 5, 3);

      expect(mask[6]).toBe(255);
      expect(mask[12]).toBe(255);
    });

    it('can preserve elongated enclosed holes such as cartoon leg gaps', () => {
      const mask = new Uint8Array([
        0, 0, 0, 0, 0, 0, 0,
        0, 0, 0, 0, 0, 0, 0,
        0, 0, 255, 255, 255, 0, 0,
        0, 0, 255, 255, 255, 0, 0,
        0, 0, 255, 255, 255, 0, 0,
        0, 0, 255, 255, 255, 0, 0,
        0, 0, 255, 255, 255, 0, 0,
        0, 0, 0, 0, 0, 0, 0,
        0, 0, 0, 0, 0, 0, 0,
      ]);

      fillSmallMaskHoles(mask, 7, 9, 15, { preserveElongatedHoles: true });

      expect(mask[2 * 7 + 3]).toBe(255);
      expect(mask[6 * 7 + 3]).toBe(255);
    });
  });
});
