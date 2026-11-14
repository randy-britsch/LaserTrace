import { autorouteExperimentalRailTrial, autorouteExperimentalRails, type RailRouteQuality } from '@/lib/processing/stitch-pipeline/experimental-rail-autoroute';
import type { ExperimentalRailReplacement, RailStation } from '@/lib/processing/stitch-pipeline/experimental-rail-satin';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';

const station = (lx: number, ly: number, rx: number, ry: number): RailStation => ({
  left: { x: lx, y: ly }, right: { x: rx, y: ry },
});
const replacement: ExperimentalRailReplacement = {
  sourcePathIndex: 0,
  protectedOpenings: [],
  sections: [
    { id: 'base', stations: [station(1, 4, 1, 5), station(5, 4, 5, 5)] },
    { id: 'upright', stations: [station(4.5, 1, 5.5, 1), station(4.5, 4.5, 5.5, 4.5)] },
  ],
};
const quality = (jumps: number, trims = 1): RailRouteQuality => ({
  jumps, trims, jumpTravelMm: jumps * 2, maxUntrimmedJumpMm: 1,
  shortStitches: 2, lockedStitches: 100, lockedRepeatedSegments: 1,
  lockedPeakPenetrationsPerSquareMm: 4, sourceSamplesBeyondHalfMm: 0,
  protectedOpeningCrossings: 0, strictLocksAccepted: true,
});

describe('opt-in rail graph autorouter', () => {
  it('accepts a measured shared center and preserves the source replacement', () => {
    const result = autorouteExperimentalRails([replacement], items => quality(items[0].sections.length), {
      maxEvaluations: 4, maxAcceptedJunctions: 1,
    });
    expect(result.analysisOnly).toBe(true);
    expect(result.baseline.jumps).toBe(2);
    expect(result.quality.jumps).toBe(1);
    expect(result.accepted).toHaveLength(1);
    expect(result.replacements[0].sections).toHaveLength(1);
    expect(replacement.sections).toHaveLength(2);
  });

  it('reports a rejected graph edge when a trim increases', () => {
    const result = autorouteExperimentalRails([replacement], items =>
      quality(items[0].sections.length, items[0].sections.length === 1 ? 2 : 1), {
      maxEvaluations: 4,
    });
    expect(result.accepted).toHaveLength(0);
    expect(result.quality.jumps).toBe(2);
    expect(result.rejected.some(item => item.reason === 'trim count increased')).toBe(true);
  });

  it('refuses an unsecured baseline and an unbounded search', () => {
    expect(() => autorouteExperimentalRails([replacement], () => ({ ...quality(2), strictLocksAccepted: false })))
      .toThrow(/baseline fails decoded quality/);
    expect(() => autorouteExperimentalRails([replacement], () => quality(2), { maxEvaluations: 0 }))
      .toThrow(/finite, bounded graph settings/);
    expect(() => autorouteExperimentalRails([replacement], () => quality(2), { maxJunctionGapMm: 0.5 }))
      .toThrow(/junction gap of at most 0.15 mm/);
  });

  it('routes a source-covered corner without requiring a protected-opening polygon', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">'
      + '<path d="M10 40 L30 40 L30 20" fill="none" stroke="#111111"/></svg>';
    const corner: ExperimentalRailReplacement = {
      sourcePathIndex: 0,
      protectedOpenings: [],
      sections: [
        { id: 'horizontal', stations: [station(10, 39.5, 10, 40.5), station(30, 39.5, 30, 40.5)] },
        { id: 'vertical', stations: [station(29.5, 40, 30.5, 40), station(29.5, 20, 30.5, 20)] },
      ],
    };
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'satin_traced_lines' as const, satinLineScope: 'all' as const,
      hoopWidth: 100, hoopHeight: 100, rowSpacing: 0.35, trimJumpDistanceMm: 4 };
    const result = autorouteExperimentalRailTrial(svg, settings, [corner], {
      maxEvaluations: 4, maxAcceptedJunctions: 1,
    });
    expect(result.route.accepted).toHaveLength(1);
    expect(result.route.quality.jumps).toBeLessThan(result.route.baseline.jumps);
    expect(result.route.quality.sourceSamplesBeyondHalfMm).toBe(0);
    expect(result.trial.fittedOpenings).toHaveLength(0);
  });

  it('joins distinct same-color replacements and retains both complete source paths', () => {
    const first = { ...replacement, sections: [replacement.sections[0]], coveredSourcePathIndices: [] };
    const second: ExperimentalRailReplacement = {
      sourcePathIndex: 1, coveredSourcePathIndices: [2],
      protectedOpenings: [{ id: 'counter', polygon: [
        { x: 8, y: 8 }, { x: 9, y: 8 }, { x: 9, y: 9 }, { x: 8, y: 9 },
      ] }], sections: [replacement.sections[1]],
    };
    const evaluate = (items: ExperimentalRailReplacement[]) =>
      quality(items.reduce((sum, item) => sum + item.sections.length, 0));
    const result = autorouteExperimentalRails([first, second], evaluate, {
      allowCrossPathJunctions: true, crossPathOnly: true,
      sourcePathColors: { 0: '#111111', 1: '#111111' },
      maxEvaluations: 4, maxAcceptedJunctions: 1,
    });
    expect(result.quality.jumps).toBe(1);
    expect(result.accepted[0].junction.toSourcePathIndex).toBeDefined();
    expect(result.replacements).toHaveLength(1);
    expect([result.replacements[0].sourcePathIndex,
      ...(result.replacements[0].coveredSourcePathIndices ?? [])]).toEqual(
      expect.arrayContaining([0, 1, 2]));
    expect(result.replacements[0].protectedOpenings).toHaveLength(1);
    expect(first.sections).toHaveLength(1);
    expect(second.sections).toHaveLength(1);
  });

  it('refuses cross-path joins with different or unspecified colors', () => {
    const first = { ...replacement, sections: [replacement.sections[0]] };
    const second = { ...replacement, sourcePathIndex: 1, sections: [replacement.sections[1]] };
    const evaluate = (items: ExperimentalRailReplacement[]) =>
      quality(items.reduce((sum, item) => sum + item.sections.length, 0));
    const options = { allowCrossPathJunctions: true, crossPathOnly: true,
      maxEvaluations: 4, maxAcceptedJunctions: 1 };
    expect(() => autorouteExperimentalRails([first, second], evaluate, options))
      .toThrow(/requires source path colors/);
    const result = autorouteExperimentalRails([first, second], evaluate,
      { ...options, sourcePathColors: { 0: '#111111', 1: '#ffffff' } });
    expect(result.accepted).toHaveLength(0);
    expect(result.evaluations).toBe(0);
  });
});
