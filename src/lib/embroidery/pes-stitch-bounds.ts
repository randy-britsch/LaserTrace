import type { StitchPlan } from '@/lib/processing/stitch';
import { STITCH } from '@/lib/processing/stitch';
import { encode } from '@/lib/processing/stitch-encoder';
import { readPes } from '@/lib/processing/embroidery-reader';
import { writePesV6 } from '@/lib/processing/pes-writer';

export interface PesStitchBoundsOptions {
  hoopWidthMm: number;
  hoopHeightMm: number;
  lockTrimmedRuns?: boolean;
}

/** Measure the sewn bounds after the same encoding and PES quantization used for export. */
export function getPesStitchBoundsMm(
  plan: StitchPlan,
  options: PesStitchBoundsOptions,
): { widthMm: number; heightMm: number } | null {
  const encoded = encode(plan, {
    maxJumpLength: 120,
    ...(options.lockTrimmedRuns ? { lockTrimmedRuns: true } : {}),
  });
  const parsed = readPes(writePesV6(encoded, {
    hoopWidthMm: options.hoopWidthMm,
    hoopHeightMm: options.hoopHeightMm,
  }));
  const sewnPoints = parsed.blocks.flatMap(block => block.stitches)
    .filter(stitch => stitch.cmd === STITCH);
  if (sewnPoints.length === 0) return null;
  const xs = sewnPoints.map(stitch => stitch.x);
  const ys = sewnPoints.map(stitch => stitch.y);
  const roundTenth = (value: number) => Math.round(value * 10) / 10;
  return {
    widthMm: roundTenth(Math.max(...xs) - Math.min(...xs)),
    heightMm: roundTenth(Math.max(...ys) - Math.min(...ys)),
  };
}
