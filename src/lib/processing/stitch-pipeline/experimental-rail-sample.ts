import type { ExperimentalRailReplacement } from './experimental-rail-satin';
import { extractPathsWithColors, parseSvgGeometry } from './svg-parser';

export interface ExperimentalRailSample {
  svg: string;
  replacements: ExperimentalRailReplacement[];
  sourcePathIndices: number[];
  analysisOnly: true;
}

const escapeAttribute = (value: string): string => value.replaceAll('&', '&amp;')
  .replaceAll('"', '&quot;').replaceAll('<', '&lt;');

/**
 * Keep the source canvas and physical dimensions while removing every path
 * outside the selected authored replacements. Digitize with fitToHoop: false
 * so a small sample is never silently enlarged to fill the hoop.
 */
export function buildExperimentalRailSample(
  sourceSvg: string,
  selected: ExperimentalRailReplacement[],
): ExperimentalRailSample {
  if (selected.length === 0) throw new Error('A rail sample needs at least one authored replacement.');
  const sourcePaths = extractPathsWithColors(sourceSvg);
  const geometry = parseSvgGeometry(sourceSvg);
  const indices = selected.flatMap(replacement =>
    [replacement.sourcePathIndex, ...(replacement.coveredSourcePathIndices ?? [])]);
  if (new Set(indices).size !== indices.length || indices.some(index =>
    !Number.isInteger(index) || index < 0 || index >= sourcePaths.length)) {
    throw new Error('Rail sample source paths must exist and belong to exactly one replacement.');
  }
  const sourcePathIndices = indices.slice().sort((a, b) => a - b);
  const remap = new Map(sourcePathIndices.map((index, sampleIndex) => [index, sampleIndex]));
  const replacements = selected.map(replacement => ({
    ...replacement,
    sourcePathIndex: remap.get(replacement.sourcePathIndex)!,
    coveredSourcePathIndices: replacement.coveredSourcePathIndices?.map(index => remap.get(index)!),
  }));
  const paths = sourcePathIndices.map(index => {
    const source = sourcePaths[index];
    const transform = source.transform;
    const matrix = transform ? ` transform="matrix(${transform.a} ${transform.b} ${transform.c} ${transform.d} ${transform.e} ${transform.f})"` : '';
    return `<path d="${escapeAttribute(source.d)}" fill="none" stroke="${escapeAttribute(source.color)}"${matrix}/>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${geometry.physicalWidth}mm" height="${geometry.physicalHeight}mm" viewBox="${geometry.offsetX} ${geometry.offsetY} ${geometry.viewBoxWidth} ${geometry.viewBoxHeight}">${paths.join('')}</svg>`;
  return { svg, replacements, sourcePathIndices, analysisOnly: true };
}
