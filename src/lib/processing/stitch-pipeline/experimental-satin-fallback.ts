import { auditPolylineCoverage } from '../experimental-polyline-coverage';
import { simplifyPath } from '../edge-stitches/path-simplifier';
import type { Point } from '../svg-path';
import type { EmbroiderySettings, Stitch, StitchElement } from './types';
import { STITCH } from './types';
import { RunningStitchElement } from './elements/running-stitch';
import { SatinColumnElement } from './elements/satin-column';
import type { TracedSatinDetailRegion } from './traced-satin-clearance';

export interface ExperimentalSatinFragment {
  pathIndex: number;
  subpathIndex: number;
  outcome: 'running' | 'unrepresented';
  reason?: 'invalid-geometry' | 'insufficient-stitches' | 'short-boundary' | 'geometry-deviation' | 'simplification-limit';
  strategy?: 'simplified-centerline' | 'longest-chord';
}

/** Planned disposition of one traced source subpath in an opt-in trial. */
export interface ExperimentalSatinPathOutcome {
  pathIndex: number;
  subpathIndex: number;
  status: 'satin-column' | 'running-no-column' | 'running-fallback' | 'unrepresented';
  reason?: 'scope' | 'clearance' | ExperimentalSatinFragment['reason'];
}

/**
 * Select a fallback only for a satin polyline that actually produced no stitches.
 * Sampling checks centerlines, not physical thread coverage or sewability.
 */
export function selectExperimentalSatinFallback(
  points: Point[],
  color: string,
  width: number,
  detailRegions: TracedSatinDetailRegion[],
  settings: EmbroiderySettings,
  pathIndex: number,
  subpathIndex: number,
): { element: StitchElement; fragment?: ExperimentalSatinFragment } {
  const satin = new SatinColumnElement([points], color, width, detailRegions);
  const reject = (reason: NonNullable<ExperimentalSatinFragment['reason']>) => ({
    element: satin,
    fragment: { pathIndex, subpathIndex, outcome: 'unrepresented' as const, reason },
  });
  if (points.length < 2 || points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    return reject('invalid-geometry');
  }
  if (satin.digitizeVariants(settings).some(variant => variant.length > 0)) return { element: satin };
  const scale = Math.max(1, settings.stitchScaleCompensation ?? 1);
  const boundaryLength = (stitches: Stitch[]) => Math.hypot(
    stitches[1].x - stitches[0].x,
    stitches[1].y - stitches[0].y,
  );
  const tolerance = 0.2 * scale;
  const spacing = 0.1 * scale;
  let reason: NonNullable<ExperimentalSatinFragment['reason']> = 'insufficient-stitches';
  const isClosed = Math.hypot(points[0].x - points[points.length - 1].x, points[0].y - points[points.length - 1].y) < 1e-8;
  const candidates: Array<{
    points: Point[];
    experimentalPreferCorners: boolean;
    strategy?: ExperimentalSatinFragment['strategy'];
  }> = [
    { points, experimentalPreferCorners: false },
    { points, experimentalPreferCorners: true },
  ];
  if (!isClosed && points.length <= 256) {
    candidates.push({
      points: simplifyPath(points, 0.1 * scale),
      experimentalPreferCorners: true,
      strategy: 'simplified-centerline',
    });
    let start = points[0], end = points[1], maxSquared = 0;
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const squared = (points[i].x - points[j].x) ** 2 + (points[i].y - points[j].y) ** 2;
        if (squared > maxSquared) {
          start = points[i];
          end = points[j];
          maxSquared = squared;
        }
      }
    }
    candidates.push({ points: [start, end], experimentalPreferCorners: false, strategy: 'longest-chord' });
  }
  for (const candidate of candidates) {
    const stitches = new RunningStitchElement([candidate.points], color).digitize(settings, {
      experimentalPreferCorners: candidate.experimentalPreferCorners,
    });
    if (stitches.length < 2 || stitches.some(stitch => stitch.cmd !== STITCH)) continue;
    if (boundaryLength(stitches) < 0.5 * scale || boundaryLength(stitches.slice().reverse()) < 0.5 * scale) {
      if (reason === 'insufficient-stitches') reason = 'short-boundary';
      continue;
    }
    if (auditPolylineCoverage([points], [stitches], tolerance, spacing)[0].samplesBeyondTolerance > 0
      || auditPolylineCoverage([stitches], [points], tolerance, spacing)[0].samplesBeyondTolerance > 0) {
      reason = 'geometry-deviation';
      continue;
    }
    return {
      element: {
        type: 'experimental-satin-running-fallback',
        polylines: [points],
        color,
        routeRunsIndependently: true,
        digitize: () => stitches,
      },
      fragment: {
        pathIndex, subpathIndex, outcome: 'running',
        ...(candidate.strategy ? { strategy: candidate.strategy } : {}),
      },
    };
  }
  if (!isClosed && points.length > 256) reason = 'simplification-limit';
  return reject(reason);
}
