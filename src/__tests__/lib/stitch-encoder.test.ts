import { encode, DEFAULT_ENCODER_SETTINGS } from '@/lib/processing/stitch-encoder';
import { STITCH, JUMP, TRIM, COLOR_CHANGE, END } from '@/lib/processing/stitch';
import type { StitchPlan } from '@/lib/processing/stitch';

function makePlan(blocks: { stitches: { x: number; y: number; cmd: number }[]; color: string }[]): StitchPlan {
  return {
    blocks,
    width: 50,
    height: 50,
    stitchCount: blocks.reduce((n, b) => n + b.stitches.length, 0),
    colorChanges: Math.max(0, blocks.length - 1),
  };
}

describe('encode', () => {
  it('produces END command at the end', () => {
    const plan = makePlan([{
      stitches: [
        { x: 0, y: 0, cmd: STITCH },
        { x: 5, y: 0, cmd: STITCH },
      ],
      color: '#ff0000',
    }]);

    const encoded = encode(plan);
    const last = encoded.stitches[encoded.stitches.length - 1];
    expect(last.cmd).toBe(END);
  });

  it('inserts COLOR_CHANGE between blocks', () => {
    const plan = makePlan([
      { stitches: [{ x: 0, y: 0, cmd: STITCH }, { x: 5, y: 0, cmd: STITCH }], color: '#ff0000' },
      { stitches: [{ x: 10, y: 0, cmd: STITCH }, { x: 15, y: 0, cmd: STITCH }], color: '#00ff00' },
    ]);

    const encoded = encode(plan);
    const colorChanges = encoded.stitches.filter((s) => s.cmd === COLOR_CHANGE);
    expect(colorChanges).toHaveLength(1);
    expect(encoded.colors).toEqual(['#ff0000', '#00ff00']);
  });

  it('splits long stitches', () => {
    const plan = makePlan([{
      stitches: [
        { x: 0, y: 0, cmd: STITCH },
        { x: 50, y: 0, cmd: STITCH }, // 50mm > maxStitchLength
      ],
      color: '#ff0000',
    }]);

    const encoded = encode(plan, { maxStitchLength: 12 });
    const mainStitches = encoded.stitches.filter((s) => s.cmd === STITCH);
    expect(mainStitches.length).toBeGreaterThan(4); // 50/12 ≈ 5 segments
  });

  it('generates tie-on stitches when enabled', () => {
    const plan = makePlan([{
      stitches: [
        { x: 0, y: 0, cmd: STITCH },
        { x: 10, y: 0, cmd: STITCH },
        { x: 20, y: 0, cmd: STITCH },
      ],
      color: '#ff0000',
    }]);

    const withTie = encode(plan, { tieOn: true, tieOff: false });
    const withoutTie = encode(plan, { tieOn: false, tieOff: false });
    // Tie-on adds 4 extra stitches
    expect(withTie.stitches.length).toBeGreaterThan(withoutTie.stitches.length);
  });

  it('generates tie-off stitches when enabled', () => {
    const plan = makePlan([{
      stitches: [
        { x: 0, y: 0, cmd: STITCH },
        { x: 10, y: 0, cmd: STITCH },
        { x: 20, y: 0, cmd: STITCH },
      ],
      color: '#ff0000',
    }]);

    const withTie = encode(plan, { tieOn: false, tieOff: true });
    const withoutTie = encode(plan, { tieOn: false, tieOff: false });
    expect(withTie.stitches.length).toBeGreaterThan(withoutTie.stitches.length);
  });

  it('handles empty plan', () => {
    const plan = makePlan([]);
    const encoded = encode(plan);
    expect(encoded.stitches).toHaveLength(1); // Just END
    expect(encoded.stitches[0].cmd).toBe(END);
  });
});
