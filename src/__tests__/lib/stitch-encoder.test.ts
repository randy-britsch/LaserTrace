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

function positiveDistances(stitches: { x: number; y: number }[]): number[] {
  const distances: number[] = [];
  for (let i = 1; i < stitches.length; i++) {
    const dx = stitches[i].x - stitches[i - 1].x;
    const dy = stitches[i].y - stitches[i - 1].y;
    const distance = Math.hypot(dx, dy);
    if (distance > 0) distances.push(distance);
  }
  return distances;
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

  it('forwards JUMP commands inside a block to the encoded stream', () => {
    // Exercises the `s.cmd === JUMP` branch in the main encoding loop.
    const plan = makePlan([{
      stitches: [
        { x: 0, y: 0, cmd: STITCH },
        { x: 5, y: 0, cmd: STITCH },
        { x: 30, y: 0, cmd: JUMP },
        { x: 35, y: 0, cmd: STITCH },
      ],
      color: '#ff0000',
    }]);
    const encoded = encode(plan, { tieOn: false, tieOff: false });
    const jumps = encoded.stitches.filter((s) => s.cmd === JUMP);
    expect(jumps.length).toBeGreaterThanOrEqual(1);
  });

  it('trims long internal jumps before moving to a disconnected fill region', () => {
    const plan = makePlan([{
      stitches: [
        { x: 0, y: 0, cmd: STITCH },
        { x: 1, y: 0, cmd: STITCH },
        { x: 9, y: 0, cmd: JUMP },
        { x: 10, y: 0, cmd: STITCH },
      ],
      color: '#ff0000',
    }]);

    const encoded = encode(plan, { tieOn: false, tieOff: false });
    const trimIndex = encoded.stitches.findIndex(stitch => stitch.cmd === TRIM);
    const jumpIndex = encoded.stitches.findIndex(stitch => stitch.cmd === JUMP && stitch.x === 9);

    expect(trimIndex).toBeGreaterThanOrEqual(0);
    expect(trimIndex).toBeLessThan(jumpIndex);
  });

  it('keeps short internal jumps untrimmed', () => {
    const plan = makePlan([{
      stitches: [
        { x: 0, y: 0, cmd: STITCH },
        { x: 1, y: 0, cmd: STITCH },
        { x: 2.5, y: 0, cmd: JUMP },
        { x: 3, y: 0, cmd: STITCH },
      ],
      color: '#ff0000',
    }]);

    const encoded = encode(plan, { tieOn: false, tieOff: false });
    expect(encoded.stitches.some(stitch => stitch.cmd === TRIM)).toBe(false);
  });

  it('forwards TRIM commands inside a block to the encoded stream', () => {
    // Exercises the `s.cmd === TRIM` branch in the main encoding loop.
    const plan = makePlan([{
      stitches: [
        { x: 0, y: 0, cmd: STITCH },
        { x: 5, y: 0, cmd: STITCH },
        { x: 5, y: 0, cmd: TRIM },
        { x: 10, y: 0, cmd: STITCH },
      ],
      color: '#ff0000',
    }]);
    const encoded = encode(plan, { tieOn: false, tieOff: false });
    const trims = encoded.stitches.filter((s) => s.cmd === TRIM);
    expect(trims.length).toBeGreaterThanOrEqual(1);
  });

  it('splits a long JUMP into multiple JUMP segments when over maxJumpLength', () => {
    // 50mm JUMP with default 12.1mm max → 5 segments. Exercises the
    // insertJumps split branch.
    const plan = makePlan([
      { stitches: [{ x: 0, y: 0, cmd: STITCH }, { x: 1, y: 0, cmd: STITCH }], color: '#ff0000' },
      { stitches: [{ x: 50, y: 0, cmd: STITCH }, { x: 51, y: 0, cmd: STITCH }], color: '#00ff00' },
    ]);
    const encoded = encode(plan, { tieOn: false, tieOff: false, maxJumpLength: DEFAULT_ENCODER_SETTINGS.maxJumpLength });
    // The 50mm gap between blocks generates one or more JUMP segments. With
    // max 12.1mm, the 49mm cross is split into at least 4 segments.
    const jumps = encoded.stitches.filter((s) => s.cmd === JUMP);
    expect(jumps.length).toBeGreaterThanOrEqual(4);
  });

  it('splits a long STITCH into multiple segments when over maxStitchLength', () => {
    // Two STITCHes 30mm apart — split into ~3 segments at 12.1mm.
    const plan = makePlan([{
      stitches: [
        { x: 0, y: 0, cmd: STITCH },
        { x: 30, y: 0, cmd: STITCH },
      ],
      color: '#ff0000',
    }]);
    const encoded = encode(plan, { tieOn: false, tieOff: false });
    const stitches = encoded.stitches.filter((s) => s.cmd === STITCH);
    expect(stitches.length).toBeGreaterThanOrEqual(3);
  });

  it('keeps default encoded stitch and jump moves below common analyzer long-stitch thresholds', () => {
    const plan = makePlan([
      { stitches: [{ x: 0, y: 0, cmd: STITCH }, { x: 30, y: 0, cmd: STITCH }], color: '#ff0000' },
      { stitches: [{ x: 60, y: 0, cmd: STITCH }, { x: 90, y: 0, cmd: STITCH }], color: '#00ff00' },
    ]);

    const encoded = encode(plan, { tieOn: false, tieOff: false });
    const maxMove = Math.max(...positiveDistances(encoded.stitches.filter((s) => s.cmd === STITCH || s.cmd === JUMP)));
    expect(maxMove).toBeLessThan(7.5);
  });

  it('uses lock stitches large enough to avoid micro-stitch classification', () => {
    const plan = makePlan([{
      stitches: [
        { x: 0, y: 0, cmd: STITCH },
        { x: 10, y: 0, cmd: STITCH },
        { x: 20, y: 0, cmd: STITCH },
      ],
      color: '#ff0000',
    }]);

    const encoded = encode(plan, { tieOn: true, tieOff: true, maxStitchLength: 20 });
    const distances = positiveDistances(encoded.stitches.filter((s) => s.cmd === STITCH));
    expect(Math.min(...distances)).toBeGreaterThanOrEqual(0.5);
  });

  it('keeps lock stitches recognizable when the adjacent source stitch is short', () => {
    const plan = makePlan([{
      stitches: [
        { x: 0, y: 0, cmd: STITCH },
        { x: 0.6, y: 0, cmd: STITCH },
        { x: 2, y: 0, cmd: STITCH },
      ],
      color: '#ff0000',
    }]);

    const encoded = encode(plan, { tieOn: true, tieOff: true, maxStitchLength: 20 });
    const distances = positiveDistances(encoded.stitches.filter((s) => s.cmd === STITCH));
    expect(Math.min(...distances)).toBeGreaterThanOrEqual(0.5);
  });
});
