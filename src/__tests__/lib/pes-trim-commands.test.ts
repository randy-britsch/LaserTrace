import { readPes } from '@/lib/processing/embroidery-reader';
import { writePes, writePesV6 } from '@/lib/processing/pes-writer';
import { COLOR_CHANGE, END, JUMP, STITCH, TRIM, type StitchPlan } from '@/lib/processing/stitch';
import { encode, type EncodedPattern, type EncodedStitch } from '@/lib/processing/stitch-encoder';

const writers = [
  ['PES v1', writePes],
  ['PES v6', writePesV6],
] as const;

describe.each(writers)('%s trim commands', (_name, writer) => {
  function commands(stitches: EncodedStitch[], colors = ['#ff0000']): number[][] {
    const pattern: EncodedPattern = { stitches, colors, width: 30, height: 30 };
    return readPes(writer(pattern)).blocks.map(block => block.stitches.map(stitch => stitch.cmd));
  }

  it('carries a trim on the following jump without an extra movement', () => {
    expect(commands([
      { x: 10, y: 0, cmd: STITCH },
      { x: 10, y: 0, cmd: TRIM },
      { x: 20, y: 0, cmd: JUMP },
      { x: 21, y: 0, cmd: STITCH },
      { x: 21, y: 0, cmd: END },
    ])).toEqual([[STITCH, TRIM, JUMP, STITCH]]);
  });

  it('preserves a trim before a color change', () => {
    expect(commands([
      { x: 10, y: 0, cmd: STITCH },
      { x: 10, y: 0, cmd: TRIM },
      { x: 10, y: 0, cmd: COLOR_CHANGE },
      { x: 20, y: 0, cmd: JUMP },
      { x: 21, y: 0, cmd: STITCH },
      { x: 21, y: 0, cmd: END },
    ], ['#ff0000', '#0000ff'])).toEqual([
      [STITCH, TRIM, JUMP],
      [JUMP, STITCH],
    ]);
  });

  it('preserves the encoder trim before the next color block', () => {
    const plan: StitchPlan = {
      blocks: [
        { color: '#ff0000', stitches: [{ x: 10, y: 0, cmd: STITCH }, { x: 11, y: 0, cmd: STITCH }] },
        { color: '#0000ff', stitches: [{ x: 20, y: 0, cmd: STITCH }, { x: 21, y: 0, cmd: STITCH }] },
      ],
      width: 21,
      height: 0,
      stitchCount: 4,
      colorChanges: 1,
    };
    const decoded = readPes(writer(encode(plan, { tieOn: false, tieOff: false })));
    expect(decoded.blocks[0].stitches.slice(-2).map(stitch => stitch.cmd)).toEqual([TRIM, JUMP]);
    expect(decoded.blocks[1].stitches[0].cmd).toBe(JUMP);
  });

  it('preserves a trim before another stitch', () => {
    expect(commands([
      { x: 10, y: 0, cmd: STITCH },
      { x: 10, y: 0, cmd: TRIM },
      { x: 11, y: 0, cmd: STITCH },
      { x: 11, y: 0, cmd: END },
    ])).toEqual([[STITCH, TRIM, JUMP, STITCH]]);
  });

  it('preserves a trim at the end and coalesces repeated trims', () => {
    expect(commands([
      { x: 10, y: 0, cmd: STITCH },
      { x: 10, y: 0, cmd: TRIM },
      { x: 10, y: 0, cmd: TRIM },
      { x: 10, y: 0, cmd: END },
    ])).toEqual([[STITCH, TRIM, JUMP]]);
  });
});
