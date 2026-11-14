import { addNarrowLineZigzag, connectShortLineArtJumps, insetStitchPlan } from '@/lib/embroidery/narrow-line-zigzag';
import { JUMP, STITCH, TRIM, type StitchPlan } from '@/lib/processing/stitch';

it('widens routed line stitches without adding jumps or trims', () => {
  const source: StitchPlan = {
    width: 20,
    height: 10,
    stitchCount: 4,
    colorChanges: 0,
    blocks: [{ color: '#ffdd00', stitches: [
      { x: 1, y: 5, cmd: STITCH },
      { x: 6, y: 5, cmd: STITCH },
      { x: 6, y: 5, cmd: TRIM },
      { x: 10, y: 5, cmd: JUMP },
      { x: 10, y: 5, cmd: STITCH },
      { x: 15, y: 5, cmd: STITCH },
    ] }],
  };

  const result = addNarrowLineZigzag(source);
  const commands = result.blocks[0].stitches;

  expect(result.stitchCount).toBeGreaterThan(source.stitchCount);
  expect(commands.filter(command => command.cmd === JUMP)).toHaveLength(1);
  expect(commands.filter(command => command.cmd === TRIM)).toHaveLength(1);
  expect(commands.some(command => command.cmd === STITCH && command.y !== 5)).toBe(true);
  expect(commands.every(command => command.x >= 0 && command.x <= 20 && command.y >= 0 && command.y <= 10)).toBe(true);
  expect(source.blocks[0].stitches[1]).toEqual({ x: 6, y: 5, cmd: STITCH });
});

it('preserves stitches positioned below the design-size origin', () => {
  const plan: StitchPlan = {
    width: 10,
    height: 5,
    stitchCount: 2,
    colorChanges: 0,
    blocks: [{ color: '#ffdd00', stitches: [
      { x: 5, y: 30, cmd: STITCH },
      { x: 15, y: 30, cmd: STITCH },
    ] }],
  };

  const result = addNarrowLineZigzag(plan);
  expect(result.blocks[0].stitches.every(stitch => stitch.y > 29 && stitch.y < 31)).toBe(true);
  expect(result.blocks[0].stitches.at(-1)?.x).toBe(15);
});

it('insets design coordinates without shifting jumps or changing stitch totals', () => {
  const plan: StitchPlan = {
    width: 100,
    height: 50,
    stitchCount: 2,
    colorChanges: 0,
    blocks: [{ color: '#b00020', stitches: [
      { x: 0, y: 25, cmd: STITCH },
      { x: 100, y: 75, cmd: STITCH },
      { x: 100, y: 75, cmd: JUMP },
    ] }],
  };

  const result = insetStitchPlan(plan);
  expect(result.width).toBeCloseTo(94);
  expect(result.height).toBeCloseTo(47);
  expect(result.stitchCount).toBe(2);
  expect(result.blocks[0].stitches[0]).toEqual({ x: 3, y: 26.5, cmd: STITCH });
  expect(result.blocks[0].stitches[1]).toEqual({ x: 97, y: 73.5, cmd: STITCH });
  expect(result.blocks[0].stitches[2]).toEqual({ x: 97, y: 73.5, cmd: JUMP });
});

it('replaces only short same-color jumps with a running connector', () => {
  const plan: StitchPlan = {
    width: 20,
    height: 10,
    stitchCount: 5,
    colorChanges: 0,
    blocks: [{ color: '#b00020', stitches: [
      { x: 1, y: 5, cmd: STITCH },
      { x: 2, y: 5, cmd: STITCH },
      { x: 4, y: 5, cmd: TRIM },
      { x: 4, y: 5, cmd: JUMP },
      { x: 4, y: 5, cmd: STITCH },
      { x: 8, y: 5, cmd: TRIM },
      { x: 8, y: 5, cmd: JUMP },
      { x: 8, y: 5, cmd: STITCH },
      { x: 12, y: 5, cmd: TRIM },
      { x: 20, y: 5, cmd: JUMP },
      { x: 20, y: 5, cmd: STITCH },
    ] }],
  };

  const result = connectShortLineArtJumps(plan);
  expect(result.blocks[0].stitches.map(stitch => stitch.cmd)).toEqual([
    STITCH, STITCH, STITCH, STITCH, TRIM, JUMP, STITCH,
  ]);
  expect(result.stitchCount).toBe(5);
  expect(plan.blocks[0].stitches).toHaveLength(11);
});
