import { buildExperimentalRailSample } from '@/lib/processing/stitch-pipeline/experimental-rail-sample';
import { digitizeExperimentalRailTrial } from '@/lib/processing/stitch-pipeline/experimental-satin-trial';
import type { ExperimentalRailReplacement } from '@/lib/processing/stitch-pipeline/experimental-rail-satin';
import { extractPathsWithColors } from '@/lib/processing/stitch-pipeline/svg-parser';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';

const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="30mm" viewBox="10 20 400 300">'
  + '<path d="M20 30 L120 30" stroke="#111111" fill="none"/>'
  + '<path d="M30 40 L130 40" stroke="#111111" fill="none"/>'
  + '<path d="M300 200 L350 200" stroke="#111111" fill="none"/></svg>';
const replacement: ExperimentalRailReplacement = {
  sourcePathIndex: 0,
  coveredSourcePathIndices: [1],
  protectedOpenings: [],
  sections: [{ id: 'sample-line', stations: [
    { left: { x: 1, y: 1 }, right: { x: 1, y: 2 } },
    { left: { x: 12, y: 1 }, right: { x: 12, y: 2 } },
  ] }],
};

describe('isolated experimental rail sample', () => {
  it('keeps native canvas scale and remaps only selected source paths', () => {
    const sample = buildExperimentalRailSample(svg, [replacement]);
    expect(sample.analysisOnly).toBe(true);
    expect(sample.sourcePathIndices).toEqual([0, 1]);
    expect(sample.replacements[0].sourcePathIndex).toBe(0);
    expect(sample.replacements[0].coveredSourcePathIndices).toEqual([1]);
    expect(sample.svg).toContain('width="40mm" height="30mm" viewBox="10 20 400 300"');
    expect(sample.svg).not.toContain('M300 200');
  });

  it('rejects duplicate and missing source paths', () => {
    expect(() => buildExperimentalRailSample(svg, [])).toThrow(/at least one/);
    expect(() => buildExperimentalRailSample(svg, [replacement, replacement])).toThrow(/exactly one/);
    expect(() => buildExperimentalRailSample(svg, [{ ...replacement, sourcePathIndex: 8 }]))
      .toThrow(/must exist/);
  });

  it('retains a selected path transform after removing its surrounding group', () => {
    const transformed = '<svg width="40mm" height="30mm" viewBox="0 0 400 300">'
      + '<g transform="translate(5 7)"><path d="M10 10 L20 10" stroke="#111111" fill="none"/></g></svg>';
    const sample = buildExperimentalRailSample(transformed,
      [{ ...replacement, coveredSourcePathIndices: [] }]);
    expect(extractPathsWithColors(sample.svg)[0].transform)
      .toEqual(extractPathsWithColors(transformed)[0].transform);
  });

  it('digitizes at the original physical scale when fitting is disabled', () => {
    const sample = buildExperimentalRailSample(svg, [{ ...replacement, coveredSourcePathIndices: [] }]);
    const trial = digitizeExperimentalRailTrial(sample.svg, {
      ...DEFAULT_EMBROIDERY_SETTINGS, stitchType: 'satin_traced_lines', satinLineScope: 'all',
      hoopWidth: 40, hoopHeight: 30, rowSpacing: 0.35,
    }, sample.replacements, { fitToHoop: false });
    expect(trial.fittedRailTransform).toEqual({ scale: 1, offsetX: 0, offsetY: 0 });
    expect(trial.pesDiagnostics.commandCounts.stitches).toBeGreaterThan(0);
  });
});
