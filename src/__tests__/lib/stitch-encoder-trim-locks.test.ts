import { encode } from '@/lib/processing/stitch-encoder';
import { COLOR_CHANGE, END, JUMP, STITCH, TRIM, type Stitch, type StitchPlan } from '@/lib/processing/stitch';
import { readPes } from '@/lib/processing/embroidery-reader';
import { writePesV6 } from '@/lib/processing/pes-writer';

function plan(stitches: Stitch[]): StitchPlan {
  return {
    blocks: [{ color: '#b00020', stitches }],
    width: 30,
    height: 10,
    stitchCount: stitches.filter(stitch => stitch.cmd === STITCH).length,
    colorChanges: 0,
  };
}

describe('experimental lock stitches around trims', () => {
  const design = plan([
    { x: 0, y: 0, cmd: STITCH },
    { x: 4, y: 0, cmd: STITCH },
    { x: 4, y: 0, cmd: TRIM },
    { x: 10, y: 0, cmd: JUMP },
    { x: 10, y: 0, cmd: STITCH },
    { x: 14, y: 0, cmd: STITCH },
  ]);

  it('locks the first run, both sides of a trim, and the final run', () => {
    const encoded = encode(design, { lockTrimmedRuns: true, maxJumpLength: 120 });
    const trimIndex = encoded.stitches.findIndex(stitch => stitch.cmd === TRIM);
    expect(encoded.stitches.slice(1, 5).map(stitch => stitch.x)).toEqual([0, 0.6, 0, 0.6]);
    expect(encoded.stitches.slice(trimIndex - 3, trimIndex).map(stitch => stitch.x)).toEqual([3.4, 4, 3.4]);
    expect(encoded.stitches[trimIndex].x).toBe(3.4);
    expect(encoded.stitches.slice(trimIndex + 2, trimIndex + 6).map(stitch => stitch.x)).toEqual([10, 10.6, 10, 10.6]);
    expect(encoded.stitches.slice(-4, -1).map(stitch => stitch.x)).toEqual([13.4, 14, 13.4]);
    expect(encoded.stitches.at(-1)).toEqual({ x: 13.4, y: 0, cmd: END });
  });

  it('inserts locks around automatically generated trims and preserves them in PES', () => {
    const input = plan(design.blocks[0].stitches.filter(stitch => stitch.cmd !== TRIM));
    const encoded = encode(input, { lockTrimmedRuns: true, maxJumpLength: 120 });
    const decoded = readPes(writePesV6(encoded));
    const trimIndex = decoded.blocks[0].stitches.findIndex(stitch => stitch.cmd === TRIM);
    expect(trimIndex).toBeGreaterThan(0);
    expect(decoded.blocks[0].stitches.slice(trimIndex - 3, trimIndex).map(stitch => stitch.x)).toEqual([3.4, 4, 3.4]);
    expect(decoded.blocks[0].stitches.slice(trimIndex + 2, trimIndex + 6).map(stitch => stitch.x)).toEqual([10, 10.6, 10, 10.6]);
  });

  it('does not insert extra locks at an untrimmed internal jump', () => {
    const input = plan([
      { x: 0, y: 0, cmd: STITCH },
      { x: 4, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: JUMP },
      { x: 5, y: 0, cmd: STITCH },
      { x: 9, y: 0, cmd: STITCH },
    ]);
    const encoded = encode(input, { lockTrimmedRuns: true, trimJumpDistance: 3 });
    expect(encoded.stitches.filter(stitch => stitch.cmd === TRIM)).toHaveLength(0);
    expect(encoded.stitches.filter(stitch => stitch.cmd === STITCH)).toHaveLength(11);
  });

  it('keeps split jumps within the configured maximum after adding tie-offs', () => {
    const encoded = encode(design, { lockTrimmedRuns: true, maxJumpLength: 3 });
    for (let index = 1; index < encoded.stitches.length; index++) {
      const current = encoded.stitches[index];
      if (current.cmd !== JUMP) continue;
      const previous = encoded.stitches[index - 1];
      expect(Math.hypot(current.x - previous.x, current.y - previous.y)).toBeLessThanOrEqual(3 + 1e-8);
    }
  });

  it('rejects a run too short to orient a lock rather than inventing geometry', () => {
    const input = plan([{ x: 1, y: 0, cmd: STITCH }, { x: 1.2, y: 0, cmd: STITCH }]);
    expect(() => encode(input, { lockTrimmedRuns: true })).toThrow(/cannot place.*lock/i);
  });

  it('preserves a short trimmed run when opportunistic locks accompany strict lettering locks', () => {
    const input = plan([
      { x: 0, y: 0, cmd: STITCH }, { x: 3, y: 0, cmd: STITCH },
      { x: 3, y: 0, cmd: TRIM }, { x: 8, y: 0, cmd: JUMP },
      { x: 8, y: 0, cmd: STITCH }, { x: 8.2, y: 0, cmd: STITCH },
    ]);

    const encoded = encode(input, {
      lockTrimmedRuns: true,
      lockTrimmedRunsWhenPossible: true,
      maxJumpLength: 120,
    });

    expect(encoded.stitches.filter(stitch => stitch.cmd === STITCH))
      .toContainEqual({ x: 8.2, y: 0, cmd: STITCH });
    expect(readPes(writePesV6(encoded)).stitchCount).toBeGreaterThan(0);
  });

  it('locks long satin runs while keeping tiny traced details sewable', () => {
    const input = plan([
      { x: 0, y: 0, cmd: STITCH }, { x: 3, y: 0, cmd: STITCH },
      { x: 3, y: 0, cmd: TRIM }, { x: 8, y: 0, cmd: JUMP },
      { x: 8, y: 0, cmd: STITCH }, { x: 8.2, y: 0, cmd: STITCH },
    ]);
    const encoded = encode(input, { lockTrimmedRunsWhenPossible: true, maxJumpLength: 120 });
    const trimIndex = encoded.stitches.findIndex(stitch => stitch.cmd === TRIM);
    expect(encoded.stitches.slice(trimIndex - 3, trimIndex).map(stitch => stitch.x)).toEqual([2.4, 3, 2.4]);
    expect(encoded.stitches.slice(trimIndex + 2).filter(stitch => stitch.cmd === STITCH).map(stitch => stitch.x))
      .toEqual([8, 8.2]);
    expect(readPes(writePesV6(encoded)).stitchCount).toBeGreaterThan(8);
  });

  it('uses an existing longer span when the boundary stitch is short', () => {
    const input = plan([
      { x: 0, y: 0, cmd: STITCH },
      { x: 0.2, y: 0, cmd: STITCH },
      { x: 1, y: 0, cmd: STITCH },
      { x: 4, y: 0, cmd: STITCH },
      { x: 4.3, y: 0, cmd: STITCH },
      { x: 4.5, y: 0, cmd: STITCH },
    ]);
    const encoded = encode(input, { lockTrimmedRuns: true });
    expect(encoded.stitches.slice(1, 5).map(stitch => stitch.x)).toEqual([0, 0.6, 0, 0.6]);
    expect(encoded.stitches.slice(-4, -1).map(stitch => stitch.x)).toEqual([4, 4.5, 4]);
    expect(encoded.stitches.at(-1)).toEqual({ x: 4, y: 0, cmd: END });
  });

  it('leaves a bent, sub-0.5 mm run boundary free of repeated lock penetrations', () => {
    const input = plan([
      { x: 0, y: 0, cmd: STITCH }, { x: 0.2, y: 0, cmd: STITCH },
      { x: 0.2, y: 1, cmd: STITCH }, { x: 1, y: 1, cmd: STITCH },
      { x: 1, y: 1.2, cmd: STITCH },
    ]);
    const encoded = encode(input, { lockTrimmedRunsWhenPossible: true, followTrimLockPath: true });
    const decoded = readPes(writePesV6(encoded));
    const sewn = decoded.blocks[0].stitches.filter(stitch => stitch.cmd === STITCH);
    for (const [index, stitch] of sewn.entries()) {
      expect(stitch.x === 0.2 || stitch.y === 0 || stitch.y === 1 || stitch.x === 1).toBe(true);
      if (index > 0) {
        expect(stitch.x === sewn[index - 1].x || stitch.y === sewn[index - 1].y).toBe(true);
      }
    }
    expect(encoded.stitches.filter(stitch => stitch.cmd === STITCH)).toHaveLength(5);
    expect(sewn.length).toBeLessThanOrEqual(5);
  });

  it('anchors a trimmed run on its first secure segment after a short prefix', () => {
    const input = plan([
      { x: 0, y: 0, cmd: STITCH }, { x: 3, y: 0, cmd: STITCH },
      { x: 3, y: 0, cmd: TRIM }, { x: 10, y: 0, cmd: JUMP },
      { x: 10, y: 0, cmd: STITCH }, { x: 10.3, y: 0, cmd: STITCH },
      { x: 10.6, y: 0, cmd: STITCH }, { x: 11.6, y: 0, cmd: STITCH },
    ]);
    const encoded = encode(input, {
      lockTrimmedRunsWhenPossible: true, followTrimLockPath: true,
    });
    const trim = encoded.stitches.findIndex(stitch => stitch.cmd === TRIM);
    const nextRun = encoded.stitches.slice(trim + 2).filter(stitch => stitch.cmd === STITCH);

    expect(nextRun.slice(0, 7).map(stitch => [stitch.x, stitch.y]))
      .toEqual([[10, 0], [10.3, 0], [10.6, 0], [11.2, 0],
        [10.6, 0], [11.2, 0], [10.6, 0]]);
    expect(nextRun).toContainEqual(expect.objectContaining({ x: 11.6, y: 0 }));
    expect(readPes(writePesV6(encoded)).blocks[0].stitches
      .filter(stitch => stitch.cmd === TRIM)).toHaveLength(1);
  });

  it('locks an eligible lettering boundary along its first and last sewn segments', () => {
    const input = plan([
      { x: 0, y: 0, cmd: STITCH }, { x: 1, y: 0, cmd: STITCH },
      { x: 1, y: 1, cmd: STITCH }, { x: 2, y: 1, cmd: STITCH },
    ]);
    const stitches = encode(input, { lockTrimmedRunsWhenPossible: true, followTrimLockPath: true }).stitches;
    expect(stitches.slice(1, 5).map(stitch => [stitch.x, stitch.y]))
      .toEqual([[0, 0], [0.6, 0], [0, 0], [0.6, 0]]);
    expect(stitches.slice(-4, -1).map(stitch => [stitch.x, stitch.y]))
      .toEqual([[1.4, 1], [2, 1], [1.4, 1]]);
  });

  it('rejects unoriented locks independently when only tie-on or tie-off is enabled', () => {
    const input = plan([
      { x: 0, y: 0, cmd: STITCH },
      { x: 4, y: 0, cmd: STITCH },
      { x: 4, y: 0, cmd: TRIM },
      { x: 10, y: 0, cmd: JUMP },
      { x: 10, y: 0, cmd: STITCH },
    ]);
    expect(() => encode(input, { lockTrimmedRuns: true, tieOff: false })).toThrow(/tie-on/i);
    expect(() => encode(input, { lockTrimmedRuns: true, tieOn: false })).toThrow(/tie-off/i);
  });

  it('constrains lock length to a short segment and the stitch limit', () => {
    const input = plan([{ x: 0, y: 0, cmd: STITCH }, { x: 0.5, y: 0, cmd: STITCH }]);
    const encoded = encode(input, { lockTrimmedRuns: true, maxStitchLength: 0.5 });
    expect(encoded.stitches.every(stitch => stitch.x >= 0 && stitch.x <= 0.5)).toBe(true);
    for (let index = 1; index < encoded.stitches.length; index++) {
      if (encoded.stitches[index].cmd === STITCH) {
        expect(Math.hypot(
          encoded.stitches[index].x - encoded.stitches[index - 1].x,
          encoded.stitches[index].y - encoded.stitches[index - 1].y,
        )).toBeLessThanOrEqual(0.5 + 1e-8);
      }
    }
  });

  it('accepts a quantized 0.3-by-0.4 mm segment without relaxing the lock threshold', () => {
    const input = plan([{ x: 57.5, y: 45, cmd: STITCH }, { x: 57.2, y: 44.6, cmd: STITCH }]);
    const decoded = readPes(writePesV6(encode(input, { tieOn: false, tieOff: false, maxJumpLength: 120 })));
    expect(() => encode(decoded, { lockTrimmedRuns: true, maxJumpLength: 120 })).not.toThrow();
    const tooShort = plan([{ x: 0, y: 0, cmd: STITCH }, { x: 0.499999, y: 0, cmd: STITCH }]);
    expect(() => encode(tooShort, { lockTrimmedRuns: true })).toThrow(/at least 0\.5 mm/);
  });

  it('rejects invalid limits before attempting to split travel', () => {
    expect(() => encode(design, { lockTrimmedRuns: true, maxJumpLength: 0 })).toThrow(/jump limit/i);
    expect(() => encode(design, { lockTrimmedRuns: true, maxStitchLength: NaN })).toThrow(/stitch limit/i);
  });

  it('honors disabled locking and preserves normal behavior by default', () => {
    const plain = encode(design, { tieOn: false, tieOff: false });
    expect(encode(design, { tieOn: false, tieOff: false, lockTrimmedRuns: true })).toEqual(plain);
    expect(encode(design)).toEqual(encode(design, { lockTrimmedRuns: false }));
  });

  it('does not duplicate tie-offs across repeated trims and color changes', () => {
    const input = plan([
      { x: 0, y: 0, cmd: STITCH },
      { x: 4, y: 0, cmd: STITCH },
      { x: 4, y: 0, cmd: TRIM },
      { x: 4, y: 0, cmd: TRIM },
    ]);
    input.blocks.push({
      color: '#0000ff',
      stitches: [{ x: 10, y: 0, cmd: STITCH }, { x: 14, y: 0, cmd: STITCH }],
    });
    const encoded = encode(input, { lockTrimmedRuns: true, maxJumpLength: 120 });
    const colorIndex = encoded.stitches.findIndex(stitch => stitch.cmd === COLOR_CHANGE);
    const firstTrim = encoded.stitches.findIndex(stitch => stitch.cmd === TRIM);
    expect(encoded.stitches.slice(firstTrim - 3, firstTrim).map(stitch => stitch.x)).toEqual([3.4, 4, 3.4]);
    expect(encoded.stitches.slice(firstTrim, colorIndex).every(stitch => stitch.cmd === TRIM)).toBe(true);
  });

  it('ties off before a trailing jump instead of sewing a lock after travel', () => {
    const input = plan([
      { x: 0, y: 0, cmd: STITCH },
      { x: 4, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: JUMP },
    ]);
    const encoded = encode(input, { lockTrimmedRuns: true, trimJumpDistance: 3 });
    const jumpIndex = encoded.stitches.findIndex((stitch, index) => index > 0 && stitch.cmd === JUMP);
    expect(encoded.stitches.slice(jumpIndex - 3, jumpIndex).map(stitch => stitch.x)).toEqual([3.4, 4, 3.4]);
    expect(encoded.stitches.slice(jumpIndex + 1).some(stitch => stitch.cmd === STITCH)).toBe(false);
  });
});
