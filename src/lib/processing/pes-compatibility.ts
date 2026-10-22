import { readPes } from './embroidery-reader';
import { COLOR_CHANGE, END, STITCH } from './stitch';
import type { EncodedPattern } from './stitch-encoder';
import { centerPesPatternInHoop, writePesV1Full } from './pes-writer';

/** Rewrap the existing stitch plan for a Brother PE770's portrait 5 × 7 in field. */
export function repackagePesForPe770(data: Uint8Array): Uint8Array {
  const plan = readPes(data);
  const pattern: EncodedPattern = {
    stitches: [],
    colors: [],
    width: plan.width,
    height: plan.height,
  };

  for (const block of plan.blocks) {
    if (!block.stitches.some(stitch => stitch.cmd === STITCH)) continue;
    const previous = pattern.stitches.at(-1);
    if (previous) {
      pattern.stitches.push({ x: previous.x, y: previous.y, cmd: COLOR_CHANGE });
    }
    pattern.colors.push(block.color);
    pattern.stitches.push(...block.stitches);
  }

  if (pattern.stitches.length === 0) throw new Error('The PES file contains no stitches.');
  const last = pattern.stitches[pattern.stitches.length - 1];
  pattern.stitches.push({ x: last.x, y: last.y, cmd: END });
  return writePesV1Full(centerPesPatternInHoop(pattern, 130, 180));
}
