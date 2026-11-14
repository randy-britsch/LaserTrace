import { encode } from '../stitch-encoder';
import type { EmbroiderySettings } from '../../types';
import { digitize, type DigitizeOptions } from './index';
import { JUMP, STITCH, type StitchPlan } from './types';
import type { ExperimentalSatinFragment, ExperimentalSatinPathOutcome } from './experimental-satin-fallback';
import { writePesV6 } from '../pes-writer';
import { readPes } from '../embroidery-reader';
import { analyzePesStitches, type PesStitchDiagnostics } from '../../embroidery/pes-stitch-diagnostics';
import { validateFittedRailSatin, type ExperimentalRailReplacement, type ProtectedOpening } from './experimental-rail-satin';

export interface ExperimentalSatinTrial {
  /** Research candidate only; it is not approved for export or sewing. */
  plan: StitchPlan;
  fragments: ExperimentalSatinFragment[];
  trimLock: { accepted: true } | { accepted: false; reason: string };
  analysisOnly: true;
}

/**
 * Run the opt-in fragment experiment and report unresolved paths and strict
 * trim-lock compatibility. Passing either check does not establish sewability.
 */
export function digitizeExperimentalSatinTrial(
  svg: string,
  settings: EmbroiderySettings,
  options: Pick<DigitizeOptions, 'fitToHoop'> = {},
): ExperimentalSatinTrial {
  let fragments: ExperimentalSatinFragment[] | undefined;
  const plan = digitize(svg, settings, {
    ...options,
    experimentalSatinFallback: result => { fragments = result; },
  });
  if (!fragments) throw new Error('Experimental satin fragment report was not produced.');
  let trimLock: ExperimentalSatinTrial['trimLock'];
  if (plan.stitchCount === 0) {
    trimLock = { accepted: false, reason: 'The candidate contains no stitches.' };
  } else {
    try {
      encode(plan, { maxJumpLength: 120, lockTrimmedRuns: true });
      trimLock = { accepted: true };
    } catch (error) {
      if (!(error instanceof Error)
        || !/^Cannot place a tie-(on|off) lock on a sewing run without a stitch of at least 0\.5 mm\.$/.test(error.message)) {
        throw error;
      }
      trimLock = { accepted: false, reason: error.message };
    }
  }
  return { plan, fragments, trimLock, analysisOnly: true };
}

export interface ExperimentalRailTrial {
  plan: StitchPlan;
  pes: Uint8Array;
  decoded: StitchPlan;
  pesDiagnostics: PesStitchDiagnostics;
  fragments: ExperimentalSatinFragment[];
  pathOutcomes: ExperimentalSatinPathOutcome[];
  fittedOpenings: ProtectedOpening[];
  fittedRailTransform: { scale: number; offsetX: number; offsetY: number };
  strictTrimLock: { accepted: true } | { accepted: false; reason: string };
  strictPes?: Uint8Array;
  strictPesDiagnostics?: PesStitchDiagnostics;
  analysisOnly: true;
}

/** Build and read back a research PES with complete path replacement by authored rails. */
export function digitizeExperimentalRailTrial(
  svg: string,
  settings: EmbroiderySettings,
  replacements: ExperimentalRailReplacement[],
  options: Pick<DigitizeOptions, 'fitToHoop' | 'experimentalRailReverseRouting'>
    & { experimentalElideZeroDistanceJumps?: boolean } = {},
): ExperimentalRailTrial {
  const { experimentalElideZeroDistanceJumps = false, ...digitizeOptions } = options;
  let fragments: ExperimentalSatinFragment[] = [];
  let pathOutcomes: ExperimentalSatinPathOutcome[] = [];
  let openings: ProtectedOpening[] = [];
  let fittedRailTransform: ExperimentalRailTrial['fittedRailTransform'] | undefined;
  const originalPlan = digitize(svg, settings, {
    ...digitizeOptions,
    experimentalRailReplacements: replacements,
    experimentalSatinFallback: result => { fragments = result; },
    experimentalSatinAudit: result => { pathOutcomes = result; },
    experimentalFittedOpenings: result => { openings = result; },
    experimentalFittedRailTransform: result => { fittedRailTransform = result; },
  });
  // Only a research trial may merge two sewing runs that already meet at the
  // exact same 0.1 mm PES coordinate. A trim or a real travel move stays intact.
  const plan = experimentalElideZeroDistanceJumps ? { ...originalPlan,
    blocks: originalPlan.blocks.map(block => ({ ...block,
      stitches: block.stitches.filter((stitch, index, stitches) => {
        const previous = stitches[index - 1];
        const next = stitches[index + 1];
        return !(stitch.cmd === JUMP && previous?.cmd === STITCH && next?.cmd === STITCH
          && Math.round(stitch.x * 10) === Math.round(previous.x * 10)
          && Math.round(stitch.y * 10) === Math.round(previous.y * 10));
      }),
    })),
  } : originalPlan;
  if (!fittedRailTransform) throw new Error('Experimental fitted rail transform was not produced.');
  let strictTrimLock: ExperimentalRailTrial['strictTrimLock'];
  let strictPes: Uint8Array | undefined;
  let strictPesDiagnostics: PesStitchDiagnostics | undefined;
  const encoderSettings = {
    maxJumpLength: 120,
    ...(settings.trimJumpDistanceMm === undefined ? {} : { trimJumpDistance: settings.trimJumpDistanceMm }),
  };
  try {
    const strictPattern = encode(plan, { ...encoderSettings, lockTrimmedRuns: true });
    strictPes = writePesV6(strictPattern, {
      designName: 'LaserTrace rail satin locked research',
      hoopWidthMm: settings.hoopWidth,
      hoopHeightMm: settings.hoopHeight,
    });
    const strictDecoded = readPes(strictPes);
    for (const opening of openings) {
      if (strictDecoded.blocks.some(block => !validateFittedRailSatin(
        block.stitches, opening, point => point,
      ))) throw new Error(`Locked research PES closes protected opening ${opening.id} after decoding.`);
    }
    strictPesDiagnostics = analyzePesStitches(strictDecoded);
    strictTrimLock = { accepted: true };
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    strictPes = undefined;
    strictPesDiagnostics = undefined;
    strictTrimLock = { accepted: false, reason: error.message };
  }
  const pes = writePesV6(encode(plan, { ...encoderSettings, lockTrimmedRuns: false }), {
    designName: 'LaserTrace rail satin research',
    hoopWidthMm: settings.hoopWidth,
    hoopHeightMm: settings.hoopHeight,
  });
  const decoded = readPes(pes);
  for (const opening of openings) {
    if (decoded.blocks.some(block => !validateFittedRailSatin(
      block.stitches, opening, point => point,
    ))) {
      throw new Error(`Research PES closes protected opening ${opening.id} after decoding.`);
    }
  }
  return {
    plan, pes, decoded, pesDiagnostics: analyzePesStitches(decoded), fragments, pathOutcomes,
    fittedOpenings: openings, fittedRailTransform,
    strictTrimLock, strictPes, strictPesDiagnostics, analysisOnly: true,
  };
}
