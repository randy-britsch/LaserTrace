import { digitizeWithEngine } from '../embroidery-engine';
import type { EmbroiderySettings } from '../types';
import type { StitchPlan } from '../processing/stitch';
import type { EmbroideryAnalysis } from './types';
import { insetStitchPlan } from './narrow-line-zigzag';
import { REFERENCE_SATIN_LINE_SPACING_MM } from '../processing/stitch-pipeline/elements/satin-column';

export function isDetectedThinLineArt(analysis: EmbroideryAnalysis | null): boolean {
  return analysis?.classificationReason === 'thin-chromatic-line-art'
    || analysis?.classificationReason === 'antialiased-monochrome-line-art';
}

/** Digitize the traced paths as physical satin columns, including lettering paths. */
export function digitizeSatinTracedLines(
  svg: string,
  settings: EmbroiderySettings,
  analysis: EmbroideryAnalysis | null,
): StitchPlan {
  const plan = digitizeWithEngine(svg, {
    ...settings,
    engine: 'v1',
    stitchType: 'satin_traced_lines',
    automaticSatinConversion: false,
    outlineOnly: false,
    runningStitchLength: Math.min(settings.runningStitchLength, 1),
    rowSpacing: REFERENCE_SATIN_LINE_SPACING_MM,
    pullCompensation: 0,
    detectedThinLineArt: isDetectedThinLineArt(analysis),
    trimJumpDistanceMm: 7,
    fullSatinCoverage: settings.satinLineScope !== 'thin',
  });
  return insetStitchPlan(plan);
}
