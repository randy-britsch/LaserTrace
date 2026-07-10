import type { EmbroideryObject } from './object-model';

/**
 * Logo-flat stage-by-stage diagnostic trace.
 *
 * Diagnostic-only: this artifact is produced solely to show where a logo-flat
 * wordmark loses fidelity across the pipeline (prepare -> stitch plan ->
 * coordinates -> preview/export). It never changes routing, prepare, coordinate,
 * writer, or default-export behavior, and it is emitted only for the logo-flat
 * (`logo-fill`) classification mode.
 */
export interface LogoStageTrace {
  family: 'logo-flat';
  wordmarkDetected: boolean;
  stages: {
    prepare: {
      inputObjectCount: number;
      survivingObjectCount: number;
      fillCount: number;
      satinCount: number;
      runningCount: number;
      reviewCount: number;
      ignoredCount: number;
      preservedWordmarkLetterCount: number;
    };
    stitchPlan: {
      fillOps: number;
      satinOps: number;
      runningOps: number;
      skippedReview: number;
      warningCount: number;
    };
    coordinates: {
      stitchCount: number;
      commandCount: number;
      threadChanges: number;
      warningCount: number;
    };
    preview: {
      exportSucceeded: boolean;
      fileBytes: number;
      hasPreviewSvg: boolean;
      warningCount: number;
    };
  };
  /** First stage where the wordmark shape appears to lose fidelity, if any. */
  fidelityLossStage: 'prepare' | 'stitch-plan' | 'coordinates' | 'preview' | 'none';
  notes: string[];
}

export interface LogoStageTraceInput {
  inputObjectCount: number;
  preparedObjects: EmbroideryObject[];
  wordmarkDetected: boolean;
  preservedWordmarkLetterCount: number;
  stitchPlan: LogoStageTrace['stages']['stitchPlan'];
  coordinates: LogoStageTrace['stages']['coordinates'];
  preview: LogoStageTrace['stages']['preview'];
}

/**
 * Assemble a compact, read-only logo-flat stage trace from values that the
 * modern pipeline already computed for the logo-flat run. Pure: it derives no
 * geometry and mutates nothing.
 */
export function buildLogoStageTrace(input: LogoStageTraceInput): LogoStageTrace {
  const roleCount = (role: EmbroideryObject['role']): number =>
    input.preparedObjects.filter((object) => object.role === role).length;

  const fillCount = roleCount('fill');
  const satinCount = roleCount('satin');
  const runningCount = roleCount('running');
  const reviewCount = roleCount('review');
  const ignoredCount = roleCount('ignore');
  const stitchableObjectCount = fillCount + satinCount + runningCount;
  const survivingObjectCount = stitchableObjectCount + reviewCount;

  const plannedOps =
    input.stitchPlan.fillOps + input.stitchPlan.satinOps + input.stitchPlan.runningOps;

  const fidelityLossStage = resolveFidelityLossStage({
    inputObjectCount: input.inputObjectCount,
    stitchableObjectCount,
    plannedOps,
    coordinateStitchCount: input.coordinates.stitchCount,
    preview: input.preview,
  });

  const notes: string[] = [];
  if (input.wordmarkDetected) {
    notes.push('Wordmark context detected during prepare.');
  }
  if (
    input.inputObjectCount > 0
    && stitchableObjectCount === 0
    && (reviewCount > 0 || ignoredCount > 0)
  ) {
    notes.push(
      `All ${input.inputObjectCount} logo object${input.inputObjectCount === 1 ? '' : 's'} collapsed to review/ignore during prepare; no fill/satin/running survived.`,
    );
  } else if (input.inputObjectCount > 0 && stitchableObjectCount < input.inputObjectCount / 2) {
    notes.push(
      `Fewer than half of the ${input.inputObjectCount} logo objects survived prepare as stitchable shapes (${stitchableObjectCount}).`,
    );
  }
  if (fidelityLossStage !== 'none') {
    notes.push(`Fidelity appears to drop at the ${fidelityLossStage} stage.`);
  }

  return {
    family: 'logo-flat',
    wordmarkDetected: input.wordmarkDetected,
    stages: {
      prepare: {
        inputObjectCount: input.inputObjectCount,
        survivingObjectCount,
        fillCount,
        satinCount,
        runningCount,
        reviewCount,
        ignoredCount,
        preservedWordmarkLetterCount: input.preservedWordmarkLetterCount,
      },
      stitchPlan: input.stitchPlan,
      coordinates: input.coordinates,
      preview: input.preview,
    },
    fidelityLossStage,
    notes,
  };
}

function resolveFidelityLossStage(args: {
  inputObjectCount: number;
  stitchableObjectCount: number;
  plannedOps: number;
  coordinateStitchCount: number;
  preview: LogoStageTrace['stages']['preview'];
}): LogoStageTrace['fidelityLossStage'] {
  if (args.inputObjectCount > 0 && args.stitchableObjectCount === 0) {
    return 'prepare';
  }
  if (args.stitchableObjectCount > 0 && args.plannedOps === 0) {
    return 'stitch-plan';
  }
  if (args.plannedOps > 0 && args.coordinateStitchCount === 0) {
    return 'coordinates';
  }
  if (args.coordinateStitchCount > 0 && (!args.preview.exportSucceeded || args.preview.fileBytes === 0)) {
    return 'preview';
  }
  return 'none';
}
