import { digitizeWithEngine } from '../embroidery-engine';
import type { EmbroiderySettings } from '../types';
import type { StitchPlan } from '../processing/stitch';
import type { EmbroideryAnalysis } from './types';
import { insetStitchPlan } from './narrow-line-zigzag';
import { REFERENCE_SATIN_LINE_SPACING_MM } from '../processing/stitch-pipeline/elements/satin-column';
import { applySvgTransform, extractPathsWithColors, parseSvgGeometry } from '../processing/stitch-pipeline/svg-parser';
import { flattenPath } from '../processing/svg-path';
import { compactTracedSatinSvg } from './compact-traced-satin';

export function isDetectedThinLineArt(analysis: EmbroideryAnalysis | null): boolean {
  return analysis?.classificationReason === 'thin-chromatic-line-art'
    || analysis?.classificationReason === 'antialiased-monochrome-line-art';
}

/** Set the physical SVG scale before sewing so satin rows retain their mm spacing. */
export function scaleTracedSatinSvgToDesignWidth(svg: string, designWidthMm: number): string {
  if (!Number.isFinite(designWidthMm) || designWidthMm <= 0) return svg;
  const geometry = parseSvgGeometry(svg);
  let minX = Infinity;
  let maxX = -Infinity;
  for (const path of extractPathsWithColors(svg)) {
    for (const polyline of flattenPath(path.d)) {
      for (const point of polyline) {
        const transformed = path.transform ? applySvgTransform(point, path.transform) : point;
        minX = Math.min(minX, transformed.x);
        maxX = Math.max(maxX, transformed.x);
      }
    }
  }
  const sourceWidthMm = (maxX - minX) * geometry.physicalWidth / geometry.viewBoxWidth;
  if (!Number.isFinite(sourceWidthMm) || sourceWidthMm <= 0) return svg;
  const scale = designWidthMm / sourceWidthMm;
  return svg.replace(/<svg\b[^>]*>/i, root => {
    const withoutSize = root.replace(/\s(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
    return withoutSize.replace(/<svg\b/i,
      `<svg width="${(geometry.physicalWidth * scale).toFixed(4)}mm" height="${(geometry.physicalHeight * scale).toFixed(4)}mm"`);
  });
}

/** Digitize the traced paths as physical satin columns, including lettering paths. */
export function digitizeSatinTracedLines(
  svg: string,
  settings: EmbroiderySettings,
  analysis: EmbroideryAnalysis | null,
  designWidthMm?: number | null,
): StitchPlan {
  const sizedSvg = designWidthMm != null ? scaleTracedSatinSvgToDesignWidth(svg, designWidthMm) : svg;
  const compactSvg = designWidthMm != null && settings.satinSmallDesignDetail !== 'keep'
    ? compactTracedSatinSvg(sizedSvg, designWidthMm).svg
    : sizedSvg;
  const plan = digitizeWithEngine(compactSvg, {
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
