import { getPesStitchBoundsMm } from '@/lib/embroidery/pes-stitch-bounds';
import { STITCH, type StitchPlan } from '@/lib/processing/stitch';

describe('getPesStitchBoundsMm', () => {
  it('reports sewn bounds from the round-tripped PES coordinates to 0.1 mm', () => {
    const plan: StitchPlan = {
      width: 100,
      height: 100,
      stitchCount: 2,
      colorChanges: 0,
      blocks: [{
        color: '#111827',
        stitches: [
          { x: 13.5, y: 42.9, cmd: STITCH },
          { x: 86.5, y: 57.1, cmd: STITCH },
        ],
      }],
    };

    expect(getPesStitchBoundsMm(plan, {
      hoopWidthMm: 100,
      hoopHeightMm: 100,
    })).toEqual({ widthMm: 73, heightMm: 14.2 });
  });
});
