import { removeCoveredTinyRuns } from '@/lib/embroidery/covered-tiny-runs';
import { JUMP, STITCH, TRIM, type Stitch, type StitchPlan } from '@/lib/processing/stitch';

const sewn = (x: number, y = 0): Stitch => ({ x, y, cmd: STITCH });
const jump = (x: number, y = 0): Stitch => ({ x, y, cmd: JUMP });
const plan = (first: Stitch[], second: Stitch[]): StitchPlan => ({
  width: 20, height: 10, stitchCount: first.filter(s => s.cmd === STITCH).length
    + second.filter(s => s.cmd === STITCH).length,
  colorChanges: 1,
  blocks: [{ color: '#aa0000', stitches: first }, { color: '#00aa00', stitches: second }],
});

describe('covered tiny sewing runs', () => {
  it('removes only a compact run fully hidden by a later color', () => {
    const input = plan(
      [sewn(0), sewn(0.2), jump(3), sewn(3), sewn(3.1), jump(8), sewn(8), sewn(8.2)],
      [sewn(3), sewn(3.1), sewn(3.2), sewn(3.3)],
    );
    const output = removeCoveredTinyRuns(input, 3);
    expect(output.blocks[0].stitches.filter(s => s.cmd === STITCH))
      .toEqual([sewn(0), sewn(0.2), sewn(8), sewn(8.2)]);
    expect(output.blocks[0].stitches.some(s => s.cmd === TRIM)).toBe(true);
    expect(output.stitchCount).toBe(input.stitchCount - 2);
  });

  it('keeps visible dots, counter edges, and longer covered runs', () => {
    const input = plan(
      [sewn(0), sewn(0.2), jump(2), sewn(2), sewn(2.3), jump(4),
        ...Array.from({ length: 21 }, (_, i) => sewn(4 + i * 0.05))],
      [sewn(0), sewn(0.2), sewn(2), sewn(4), ...Array.from({ length: 21 }, (_, i) => sewn(4 + i * 0.05))],
    );
    const output = removeCoveredTinyRuns(input);
    expect(output.blocks[0].stitches.some(s => s.cmd === STITCH && s.x === 2.3)).toBe(true);
    expect(output.blocks[0].stitches.filter(s => s.cmd === STITCH).length).toBe(23);
  });

  it('does not remove same-color detail or alter an unchanged plan', () => {
    const input = plan([sewn(1), sewn(1.1)], [sewn(1), sewn(1.1)]);
    input.blocks[1].color = input.blocks[0].color;
    expect(removeCoveredTinyRuns(input)).toBe(input);
  });
});
