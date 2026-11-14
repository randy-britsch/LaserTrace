import { digitize, STITCH, JUMP } from '@/lib/processing/stitch-pipeline';
import { digitizeExperimentalSatinTrial } from '@/lib/processing/stitch-pipeline/experimental-satin-trial';
import { selectExperimentalSatinFallback } from '@/lib/processing/stitch-pipeline/experimental-satin-fallback';
import { RunningStitchElement } from '@/lib/processing/stitch-pipeline/elements/running-stitch';
import { auditPolylineCoverage } from '@/lib/processing/experimental-polyline-coverage';
import { encode } from '@/lib/processing/stitch-encoder';
import { readPes } from '@/lib/processing/embroidery-reader';
import { writePesV6 } from '@/lib/processing/pes-writer';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import type { Point } from '@/lib/processing/svg-path';

const settings = {
  ...DEFAULT_EMBROIDERY_SETTINGS,
  stitchType: 'satin_traced_lines' as const,
  satinLineScope: 'all' as const,
  hoopWidth: 100,
  hoopHeight: 100,
  runningStitchLength: 1,
  rowSpacing: 0.35,
  pullCompensation: 0,
};
const select = (points: Point[]) => selectExperimentalSatinFallback(points, '#111111', 1.2, [], settings, 3, 2);
const svg = (paths: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">${paths}</svg>`;

describe('experimental traced satin fallback', () => {
  it('retains a skipped unique straight branch with measurable geometry', () => {
    const points = [{ x: 2, y: 3 }, { x: 3.2, y: 3 }];
    const result = select(points);
    const stitches = result.element.digitize(settings);
    expect(result.fragment).toEqual({ pathIndex: 3, subpathIndex: 2, outcome: 'running' });
    expect(stitches).toHaveLength(3);
    expect(stitches.every(stitch => stitch.cmd === STITCH)).toBe(true);
    expect(auditPolylineCoverage([points], [stitches], 0.2, 0.1)[0].samplesBeyondTolerance).toBe(0);
    expect(auditPolylineCoverage([stitches], [points], 0.2, 0.1)[0].samplesBeyondTolerance).toBe(0);
  });

  it('reports a tiny branch instead of adding a one-stitch run', () => {
    const result = select([{ x: 2, y: 3 }, { x: 2.2, y: 3 }]);
    expect(result.fragment).toEqual({ pathIndex: 3, subpathIndex: 2, outcome: 'unrepresented', reason: 'insufficient-stitches' });
  });

  it('reports invalid geometry rather than silently accepting it', () => {
    expect(select([{ x: 0, y: 0 }, { x: NaN, y: 1 }]).fragment).toEqual({
      pathIndex: 3, subpathIndex: 2, outcome: 'unrepresented', reason: 'invalid-geometry',
    });
  });

  it('reports when open fragments exceed the bounded simplification limit', () => {
    const points = Array.from({ length: 257 }, (_, i) => ({ x: i * 0.0007, y: 0 }));
    expect(select(points).fragment).toEqual({
      pathIndex: 3, subpathIndex: 2, outcome: 'unrepresented', reason: 'simplification-limit',
    });
  });

  it('rejects a corner shortcut through a small loop or counter', () => {
    const points = [{ x: 0, y: 0 }, { x: 0.8, y: 0.3 }, { x: 1, y: 0 }];
    const result = select(points);
    expect(result.fragment?.outcome).toBe('unrepresented');
    expect(result.fragment?.reason).toBe('geometry-deviation');
  });

  it('uses a corner-preserving candidate when normal sampling misses a branch', () => {
    const points = [{ x: 0, y: 0 }, { x: 0.9, y: 0.5 }, { x: 1, y: 0 }];
    const normal = new RunningStitchElement([points], '#111111').digitize(settings);
    const result = select(points);
    const stitches = result.element.digitize(settings);
    expect(auditPolylineCoverage([points], [normal], 0.2, 0.1)[0].samplesBeyondTolerance).toBeGreaterThan(0);
    expect(result.fragment?.outcome).toBe('running');
    expect(auditPolylineCoverage([points], [stitches], 0.2, 0.1)[0].samplesBeyondTolerance).toBe(0);
    expect(auditPolylineCoverage([stitches], [points], 0.2, 0.1)[0].samplesBeyondTolerance).toBe(0);
    expect(Math.hypot(stitches[1].x - stitches[0].x, stitches[1].y - stitches[0].y)).toBeGreaterThanOrEqual(0.5);
    expect(Math.hypot(stitches[2].x - stitches[1].x, stitches[2].y - stitches[1].y)).toBeGreaterThanOrEqual(0.5);
  });

  it('recovers a short traced branch with bounded centerline simplification', () => {
    const points = [
      { x: 0, y: 0 }, { x: 0.138, y: 0.138 }, { x: 0.138, y: 1.655 },
      { x: 0.138, y: 1.931 }, { x: 0.138, y: 1.793 }, { x: 0, y: 1.793 },
      { x: 0.138, y: 1.655 },
    ];
    const original = new RunningStitchElement([points], '#111111').digitize(settings, { experimentalPreferCorners: true });
    expect(auditPolylineCoverage([points], [original], 0.2, 0.1)[0].samplesBeyondTolerance).toBeGreaterThan(0);
    const result = select(points);
    const stitches = result.element.digitize(settings);
    expect(result.fragment).toEqual({
      pathIndex: 3, subpathIndex: 2, outcome: 'running', strategy: 'simplified-centerline',
    });
    expect(auditPolylineCoverage([points], [stitches], 0.2, 0.1)[0].samplesBeyondTolerance).toBe(0);
    expect(auditPolylineCoverage([stitches], [points], 0.2, 0.1)[0].samplesBeyondTolerance).toBe(0);
    expect(Math.hypot(stitches[1].x - stitches[0].x, stitches[1].y - stitches[0].y)).toBeGreaterThanOrEqual(0.5);
    const last = stitches.length - 1;
    expect(Math.hypot(stitches[last].x - stitches[last - 1].x, stitches[last].y - stitches[last - 1].y)).toBeGreaterThanOrEqual(0.5);
  });

  it('can recover a nearly straight branch whose endpoint doubles back', () => {
    const points = [
      { x: 0, y: 0 }, { x: 0.138, y: 0.138 }, { x: 0.138, y: 0.966 },
      { x: 0.138, y: 1.242 }, { x: 0.138, y: 1.104 }, { x: 0, y: 1.104 },
      { x: 0.138, y: 0.966 },
    ];
    const result = select(points);
    const stitches = result.element.digitize(settings);
    expect(result.fragment).toEqual({ pathIndex: 3, subpathIndex: 2, outcome: 'running', strategy: 'longest-chord' });
    expect(auditPolylineCoverage([points], [stitches], 0.2, 0.1)[0].samplesBeyondTolerance).toBe(0);
    expect(auditPolylineCoverage([stitches], [points], 0.2, 0.1)[0].samplesBeyondTolerance).toBe(0);
    const last = stitches.length - 1;
    expect(Math.hypot(stitches[1].x - stitches[0].x, stitches[1].y - stitches[0].y)).toBeGreaterThanOrEqual(0.5);
    expect(Math.hypot(stitches[last].x - stitches[last - 1].x, stitches[last].y - stitches[last - 1].y)).toBeGreaterThanOrEqual(0.5);
  });

  it('leaves normal satin columns untouched', () => {
    const result = select([{ x: 0, y: 0 }, { x: 10, y: 0 }]);
    expect(result.fragment).toBeUndefined();
    expect(result.element.type).toBe('satin-column');
  });

  it('is opt-in, reports skipped subpaths, and does not sew direct bridges', () => {
    const design = svg('<path d="M10 10 L11.2 10 M11.4 10 L12.6 10 M15 10 L15.2 10" fill="none" stroke="#111111"/>');
    const baseline = digitize(design, settings, { fitToHoop: false });
    const trial = digitizeExperimentalSatinTrial(design, settings, { fitToHoop: false });
    expect(baseline.stitchCount).toBe(0);
    expect(digitize(design, settings, { fitToHoop: false })).toEqual(baseline);
    expect(trial.analysisOnly).toBe(true);
    expect(trial.fragments).toEqual([
      { pathIndex: 0, subpathIndex: 0, outcome: 'running' },
      { pathIndex: 0, subpathIndex: 1, outcome: 'running' },
      { pathIndex: 0, subpathIndex: 2, outcome: 'unrepresented', reason: 'insufficient-stitches' },
    ]);
    expect(trial.plan.blocks[0].stitches.filter(stitch => stitch.cmd === JUMP)).toHaveLength(1);
    expect(trial.trimLock.accepted).toBe(true);
    const decoded = readPes(writePesV6(encode(trial.plan, { maxJumpLength: 120, lockTrimmedRuns: true })));
    expect(decoded.stitchCount).toBeGreaterThan(
      trial.plan.blocks[0].stitches.filter(stitch => stitch.cmd === STITCH).length,
    );
  });

  it('reports a lock failure rather than claiming the whole design is secure', () => {
    const design = svg('<path d="M10 10 L10.2 10" fill="none" stroke="#111111"/>');
    const trial = digitizeExperimentalSatinTrial(design, settings, { fitToHoop: false });
    expect(trial.trimLock).toEqual({ accepted: false, reason: 'The candidate contains no stitches.' });
    expect(trial.fragments[0].outcome).toBe('unrepresented');
  });

  it('reports unresolved subpaths even when a nonempty plan passes the lock check', () => {
    const design = svg('<path d="M10 10 L20 10 M15 10 L15.1 10" fill="none" stroke="#111111"/>');
    const trial = digitizeExperimentalSatinTrial(design, settings, { fitToHoop: false });
    expect(trial.plan.stitchCount).toBeGreaterThan(0);
    expect(trial.trimLock.accepted).toBe(true);
    expect(trial.fragments).toEqual([
      { pathIndex: 0, subpathIndex: 1, outcome: 'unrepresented', reason: 'insufficient-stitches' },
    ]);
  });

  it('rejects other stitch modes rather than silently ignoring the experiment', () => {
    expect(() => digitizeExperimentalSatinTrial(svg(''), { ...settings, stitchType: 'running_stitch' }))
      .toThrow(/requires plain traced satin/i);
  });

  it('uses the final hoop scale and reports once even when digitization is repeated', () => {
    const design = '<svg width="200mm" height="100mm" viewBox="0 0 200 100">'
      + '<path d="M0 50 L200 50 M1 1 L2.2 1 M198 1 L199.2 1" fill="none" stroke="#111111"/></svg>';
    const reports: unknown[] = [];
    digitize(design, { ...settings, hoopWidth: 20, hoopHeight: 20 }, {
      experimentalSatinFallback: fragments => reports.push(fragments),
    });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toEqual([
      expect.objectContaining({ pathIndex: 0, subpathIndex: 1, outcome: 'unrepresented' }),
      expect.objectContaining({ pathIndex: 0, subpathIndex: 2, outcome: 'unrepresented' }),
    ]);
  });

  it('reports an entirely unrepresented design after hoop scaling', () => {
    const design = '<svg width="200mm" height="100mm" viewBox="0 0 200 100">'
      + '<path d="M1 1 L2.2 1 M198 1 L199.2 1" fill="none" stroke="#111111"/></svg>';
    const result = digitizeExperimentalSatinTrial(design, { ...settings, hoopWidth: 20, hoopHeight: 20 });
    expect(result.fragments).toEqual([
      expect.objectContaining({ pathIndex: 0, subpathIndex: 0, outcome: 'unrepresented' }),
      expect.objectContaining({ pathIndex: 0, subpathIndex: 1, outcome: 'unrepresented' }),
    ]);
    expect(result.trimLock.accepted).toBe(false);
    expect(result.plan.blocks).toHaveLength(0);
  });
});
