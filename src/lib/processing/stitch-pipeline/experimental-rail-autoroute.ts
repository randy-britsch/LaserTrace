import type { Point } from '../svg-path';
import { flattenPath } from '../svg-path';
import { auditPolylineCoverage } from '../experimental-polyline-coverage';
import type { EmbroiderySettings } from '../../types';
import type { ExperimentalRailTrial } from './experimental-satin-trial';
import { digitizeExperimentalRailTrial } from './experimental-satin-trial';
import { applySvgTransform, extractPathsWithColors, parseSvgGeometry } from './svg-parser';
import { JUMP, STITCH, TRIM } from './types';
import {
  joinContiguousRailSections,
  joinRailSectionsAtSharedCenter,
  type ExperimentalRailReplacement,
  type ExperimentalRailSection,
  type RailStation,
} from './experimental-rail-satin';

/** Research-only quality measurements from a decoded PES, including its locked variant. */
export interface RailRouteQuality {
  jumps: number;
  trims: number;
  jumpTravelMm: number;
  maxUntrimmedJumpMm: number;
  shortStitches: number;
  lockedStitches: number;
  lockedRepeatedSegments: number;
  lockedPeakPenetrationsPerSquareMm: number;
  sourceSamplesBeyondHalfMm: number;
  protectedOpeningCrossings: number;
  strictLocksAccepted: boolean;
}

export interface RailRouteJunction {
  sourcePathIndex: number;
  /** Present when two distinct, same-color source replacements share a junction. */
  toSourcePathIndex?: number;
  fromSectionId: string;
  toSectionId: string;
  fromPort: 'start' | 'end';
  toPort: 'start' | 'end';
  swapToRailSides: boolean;
  gapMm: number;
}

export interface RailRouteAttempt {
  junction: RailRouteJunction;
  accepted: boolean;
  reason?: string;
  quality?: RailRouteQuality;
}

export interface RailAutorouteResult {
  replacements: ExperimentalRailReplacement[];
  baseline: RailRouteQuality;
  quality: RailRouteQuality;
  accepted: RailRouteAttempt[];
  rejected: RailRouteAttempt[];
  evaluations: number;
  analysisOnly: true;
}

export interface RailAutoroutedTrial {
  route: RailAutorouteResult;
  trial: ExperimentalRailTrial;
  analysisOnly: true;
}

export interface RailAutorouteOptions {
  /** Only sections belonging to these complete source paths are eligible. */
  sourcePathIndices?: number[];
  /** Endpoint centers must meet within this distance in source canvas mm. */
  maxJunctionGapMm?: number;
  maxEvaluations?: number;
  /** Bound the PES evaluations before selecting the next graph edge. */
  maxEvaluationsPerRound?: number;
  maxAcceptedJunctions?: number;
  /** Research-only: permit a complete same-color replacement to join another. */
  allowCrossPathJunctions?: boolean;
  /** Limit the search to cross-path edges; useful for a bounded junction trial. */
  crossPathOnly?: boolean;
  /** Required by the low-level router for cross-path joins; populated from SVG by the trial API. */
  sourcePathColors?: Record<number, string>;
}

/** Build the routing gate from a PES that has already been decoded and opening-checked. */
export function railRouteQualityFromTrial(
  trial: ExperimentalRailTrial,
  sourceSamplesBeyondHalfMm: number,
): RailRouteQuality {
  if (trial.strictTrimLock.accepted !== true || !trial.strictPesDiagnostics) {
    throw new Error(`Rail route trim locks failed: ${trial.strictTrimLock.accepted ? 'missing locked PES' : trial.strictTrimLock.reason}`);
  }
  let jumpTravelMm = 0;
  let maxUntrimmedJumpMm = 0;
  for (const block of trial.decoded.blocks) {
    let previous: Point | undefined;
    let hasSewn = false;
    let trimmed = false;
    for (const stitch of block.stitches) {
      if (stitch.cmd === JUMP && previous) {
        const travel = distance(previous, stitch);
        jumpTravelMm += travel;
        if (hasSewn && !trimmed) maxUntrimmedJumpMm = Math.max(maxUntrimmedJumpMm, travel);
      }
      if (stitch.cmd === STITCH) {
        hasSewn = true;
        trimmed = false;
      } else if (stitch.cmd === TRIM) {
        trimmed = true;
      }
      previous = stitch;
    }
  }
  return {
    jumps: trial.pesDiagnostics.commandCounts.jumps,
    trims: trial.pesDiagnostics.commandCounts.trims,
    jumpTravelMm,
    maxUntrimmedJumpMm,
    shortStitches: trial.pesDiagnostics.stitchLengths.underHalfMm,
    lockedStitches: trial.strictPesDiagnostics.commandCounts.stitches,
    lockedRepeatedSegments: trial.strictPesDiagnostics.exactSegments.repeated,
    lockedPeakPenetrationsPerSquareMm: trial.strictPesDiagnostics.needlePenetrationsPerSquareMm.max,
    sourceSamplesBeyondHalfMm,
    protectedOpeningCrossings: 0,
    strictLocksAccepted: true,
  };
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const center = (station: RailStation): Point => ({
  x: (station.left.x + station.right.x) / 2,
  y: (station.left.y + station.right.y) / 2,
});
const port = (section: ExperimentalRailSection, side: 'start' | 'end') =>
  center(side === 'start' ? section.stations[0] : section.stations.at(-1)!);

function candidates(replacements: ExperimentalRailReplacement[], maxGapMm: number,
  allowedPaths?: Set<number>, options?: RailAutorouteOptions): RailRouteJunction[] {
  const found: RailRouteJunction[] = [];
  for (let firstReplacementIndex = 0; firstReplacementIndex < replacements.length; firstReplacementIndex++) {
    const firstReplacement = replacements[firstReplacementIndex];
    if (allowedPaths && !allowedPaths.has(firstReplacement.sourcePathIndex)) continue;
    for (let secondReplacementIndex = firstReplacementIndex; secondReplacementIndex < replacements.length; secondReplacementIndex++) {
      const secondReplacement = replacements[secondReplacementIndex];
      if (allowedPaths && !allowedPaths.has(secondReplacement.sourcePathIndex)) continue;
      if (secondReplacementIndex === firstReplacementIndex && options?.crossPathOnly) continue;
      if (secondReplacementIndex !== firstReplacementIndex) {
        const firstColor = options?.sourcePathColors?.[firstReplacement.sourcePathIndex];
        const secondColor = options?.sourcePathColors?.[secondReplacement.sourcePathIndex];
        if (!options?.allowCrossPathJunctions || !firstColor || !secondColor
          || firstColor.toLowerCase() !== secondColor.toLowerCase()) continue;
      }
      for (let firstIndex = 0; firstIndex < firstReplacement.sections.length; firstIndex++) {
        const first = firstReplacement.sections[firstIndex];
        for (let secondIndex = secondReplacementIndex === firstReplacementIndex ? firstIndex + 1 : 0;
          secondIndex < secondReplacement.sections.length; secondIndex++) {
          const second = secondReplacement.sections[secondIndex];
          for (const [from, to, fromPath, toPath] of [
            [first, second, firstReplacement.sourcePathIndex, secondReplacement.sourcePathIndex],
            [second, first, secondReplacement.sourcePathIndex, firstReplacement.sourcePathIndex],
          ] as const) {
            for (const fromPort of ['start', 'end'] as const) {
              for (const toPort of ['start', 'end'] as const) {
                const gapMm = distance(port(from, fromPort), port(to, toPort));
                if (gapMm > maxGapMm) continue;
                for (const swapToRailSides of [false, true]) {
                  found.push({ sourcePathIndex: fromPath,
                    ...(fromPath === toPath ? {} : { toSourcePathIndex: toPath }),
                    fromSectionId: from.id, toSectionId: to.id, fromPort, toPort,
                    swapToRailSides, gapMm });
                }
              }
            }
          }
        }
      }
    }
  }
  return found.sort((a, b) => a.gapMm - b.gapMm
    || a.sourcePathIndex - b.sourcePathIndex
    || (a.toSourcePathIndex ?? a.sourcePathIndex) - (b.toSourcePathIndex ?? b.sourcePathIndex)
    || a.fromSectionId.localeCompare(b.fromSectionId)
    || a.toSectionId.localeCompare(b.toSectionId)
    || Number(a.swapToRailSides) - Number(b.swapToRailSides));
}

function applyJunction(replacements: ExperimentalRailReplacement[], junction: RailRouteJunction): ExperimentalRailReplacement[] {
  const replacementIndex = replacements.findIndex(item => item.sourcePathIndex === junction.sourcePathIndex);
  if (replacementIndex < 0) throw new Error(`Rail route path ${junction.sourcePathIndex} is missing.`);
  const replacement = replacements[replacementIndex];
  const secondReplacementIndex = junction.toSourcePathIndex === undefined ? replacementIndex
    : replacements.findIndex(item => item.sourcePathIndex === junction.toSourcePathIndex);
  if (secondReplacementIndex < 0) throw new Error(`Rail route path ${junction.toSourcePathIndex} is missing.`);
  const secondReplacement = replacements[secondReplacementIndex];
  const firstIndex = replacement.sections.findIndex(section => section.id === junction.fromSectionId);
  const secondIndex = secondReplacement.sections.findIndex(section => section.id === junction.toSectionId);
  if (firstIndex < 0 || secondIndex < 0 || replacementIndex === secondReplacementIndex && firstIndex === secondIndex) {
    throw new Error(`Rail route sections ${junction.fromSectionId} and ${junction.toSectionId} are missing or identical.`);
  }
  const first = replacement.sections[firstIndex];
  const second = secondReplacement.sections[secondIndex];
  const phasedSecond = junction.swapToRailSides ? {
    ...second,
    stations: second.stations.map(station => ({ left: station.right, right: station.left })),
  } : second;
  const joined = joinRailSectionsAtSharedCenter(first, phasedSecond,
    junction.fromPort === 'start', junction.toPort === 'end');
  const sections = replacement.sections.flatMap((section, index) =>
    index === firstIndex ? [joined] : replacementIndex === secondReplacementIndex && index === secondIndex ? [] : [section]);
  if (replacementIndex === secondReplacementIndex) {
    return replacements.map((item, index) => index === replacementIndex ? { ...item, sections } : item);
  }
  const merged: ExperimentalRailReplacement = {
    ...replacement,
    sections: [...sections, ...secondReplacement.sections.filter((_, index) => index !== secondIndex)],
    coveredSourcePathIndices: [...(replacement.coveredSourcePathIndices ?? []),
      secondReplacement.sourcePathIndex, ...(secondReplacement.coveredSourcePathIndices ?? [])],
    protectedOpenings: [...replacement.protectedOpenings, ...secondReplacement.protectedOpenings],
  };
  return replacements.flatMap((item, index) =>
    index === replacementIndex ? [merged] : index === secondReplacementIndex ? [] : [item]);
}

function validQuality(quality: RailRouteQuality): boolean {
  return Object.entries(quality).every(([key, value]) => key === 'strictLocksAccepted'
    ? value === true : typeof value === 'number' && Number.isFinite(value) && value >= 0);
}

function rejectionReason(current: RailRouteQuality, next: RailRouteQuality): string | undefined {
  if (!validQuality(next)) return 'invalid or unsecured decoded PES quality';
  if (next.sourceSamplesBeyondHalfMm > 0) return 'decoded source coverage regressed';
  if (next.protectedOpeningCrossings > 0) return 'protected opening crossed';
  if (next.jumps >= current.jumps) return 'jump count did not decrease';
  if (next.trims > current.trims) return 'trim count increased';
  if (next.jumpTravelMm > current.jumpTravelMm + 1e-6) return 'jump travel increased';
  if (next.maxUntrimmedJumpMm > current.maxUntrimmedJumpMm + 1e-6) return 'untrimmed jump increased';
  if (next.shortStitches > current.shortStitches) return 'short stitches increased';
  if (next.lockedStitches > current.lockedStitches) return 'locked stitches increased';
  if (next.lockedRepeatedSegments > current.lockedRepeatedSegments) return 'locked repeated segments increased';
  if (next.lockedPeakPenetrationsPerSquareMm > current.lockedPeakPenetrationsPerSquareMm) {
    return 'locked penetration hotspot increased';
  }
  return undefined;
}

/**
 * Bounded graph search over explicitly authored satin sections. Every proposed
 * junction is digitized and decoded by the caller before the quality gate can
 * accept it. No source path or opening is silently changed.
 */
export function autorouteExperimentalRails(
  replacements: ExperimentalRailReplacement[],
  evaluate: (candidate: ExperimentalRailReplacement[]) => RailRouteQuality,
  options: RailAutorouteOptions = {},
): RailAutorouteResult {
  const maxGapMm = options.maxJunctionGapMm ?? 0.15;
  const maxEvaluations = options.maxEvaluations ?? 24;
  const maxPerRound = options.maxEvaluationsPerRound ?? maxEvaluations;
  const maxAccepted = options.maxAcceptedJunctions ?? 4;
  if (!Number.isFinite(maxGapMm) || maxGapMm < 0 || maxGapMm > 0.15
    || !Number.isInteger(maxEvaluations) || maxEvaluations < 1
    || !Number.isInteger(maxPerRound) || maxPerRound < 1
    || !Number.isInteger(maxAccepted) || maxAccepted < 1) {
    throw new Error('Rail autoroute requires finite, bounded graph settings and a junction gap of at most 0.15 mm.');
  }
  if (options.crossPathOnly && !options.allowCrossPathJunctions) {
    throw new Error('Cross-path-only routing requires cross-path junctions to be enabled.');
  }
  if (options.allowCrossPathJunctions && !options.sourcePathColors) {
    throw new Error('Cross-path rail routing requires source path colors.');
  }
  let current = replacements.map(replacement => ({ ...replacement,
    sections: joinContiguousRailSections(replacement.sections) }));
  let quality = evaluate(current);
  if (!validQuality(quality) || quality.sourceSamplesBeyondHalfMm > 0 || quality.protectedOpeningCrossings > 0) {
    throw new Error('Rail autoroute baseline fails decoded quality or opening checks.');
  }
  const baseline = quality;
  const accepted: RailRouteAttempt[] = [];
  const rejected: RailRouteAttempt[] = [];
  const allowedPaths = options.sourcePathIndices ? new Set(options.sourcePathIndices) : undefined;
  let evaluations = 0;
  while (evaluations < maxEvaluations && accepted.length < maxAccepted) {
    const roundLimit = Math.min(maxEvaluations, evaluations + maxPerRound);
    let best: { replacements: ExperimentalRailReplacement[]; quality: RailRouteQuality;
      junction: RailRouteJunction } | undefined;
    for (const junction of candidates(current, maxGapMm, allowedPaths, options)) {
      if (evaluations >= roundLimit) break;
      evaluations++;
      try {
        const proposed = applyJunction(current, junction);
        const measured = evaluate(proposed);
        const reason = rejectionReason(quality, measured);
        if (reason) {
          rejected.push({ junction, accepted: false, reason, quality: measured });
          continue;
        }
        if (!best || measured.jumps < best.quality.jumps
          || measured.jumps === best.quality.jumps && measured.jumpTravelMm < best.quality.jumpTravelMm) {
          if (best) rejected.push({ junction: best.junction, accepted: false,
            reason: 'passed quality gate but was outscored this round', quality: best.quality });
          best = { replacements: proposed, quality: measured, junction };
        } else {
          rejected.push({ junction, accepted: false,
            reason: 'passed quality gate but was outscored this round', quality: measured });
        }
      } catch (error) {
        rejected.push({ junction, accepted: false,
          reason: error instanceof Error ? error.message : String(error) });
      }
    }
    if (!best) break;
    accepted.push({ junction: best.junction, accepted: true, quality: best.quality });
    current = best.replacements;
    quality = best.quality;
  }
  return { replacements: current, baseline, quality, accepted, rejected, evaluations, analysisOnly: true };
}

/**
 * High-level opt-in router. Each graph candidate is written to PES, decoded,
 * checked against every protected opening, and checked against every replaced
 * source path before it can pass the routing quality gate.
 */
export function autorouteExperimentalRailTrial(
  svg: string,
  settings: EmbroiderySettings,
  replacements: ExperimentalRailReplacement[],
  options: RailAutorouteOptions = {},
): RailAutoroutedTrial {
  const geometry = parseSvgGeometry(svg);
  const paths = extractPathsWithColors(svg);
  const sourceByPath = new Map<number, Point[][]>();
  for (const replacement of replacements) {
    for (const pathIndex of [replacement.sourcePathIndex, ...(replacement.coveredSourcePathIndices ?? [])]) {
      const path = paths[pathIndex];
      if (!path) throw new Error(`Rail autoroute source path ${pathIndex} is missing.`);
      sourceByPath.set(pathIndex, flattenPath(path.d).map(polyline => polyline.map(point => {
        const transformed = path.transform ? applySvgTransform(point, path.transform) : point;
        return {
          x: (transformed.x - geometry.offsetX) * geometry.physicalWidth / geometry.viewBoxWidth,
          y: (transformed.y - geometry.offsetY) * geometry.physicalHeight / geometry.viewBoxHeight,
        };
      })));
    }
  }
  const trialByReplacements = new WeakMap<ExperimentalRailReplacement[], ExperimentalRailTrial>();
  const evaluate = (candidate: ExperimentalRailReplacement[]): RailRouteQuality => {
    const trial = digitizeExperimentalRailTrial(svg, settings, candidate);
    trialByReplacements.set(candidate, trial);
    const { scale, offsetX, offsetY } = trial.fittedRailTransform;
    let misses = 0;
    for (const replacement of candidate) {
      for (const pathIndex of [replacement.sourcePathIndex, ...(replacement.coveredSourcePathIndices ?? [])]) {
        const source = sourceByPath.get(pathIndex)!.map(polyline => polyline.map(point => ({
          x: point.x * scale + offsetX, y: point.y * scale + offsetY,
        })));
        const points = source.flat();
        const bounds = {
          minX: Math.min(...points.map(point => point.x)) - 2,
          maxX: Math.max(...points.map(point => point.x)) + 2,
          minY: Math.min(...points.map(point => point.y)) - 2,
          maxY: Math.max(...points.map(point => point.y)) + 2,
        };
        const near = (point: Point) => point.x >= bounds.minX && point.x <= bounds.maxX
          && point.y >= bounds.minY && point.y <= bounds.maxY;
        const sewnSegments = trial.decoded.blocks.flatMap(block => block.stitches.slice(1).flatMap((stitch, index) => {
          const previous = block.stitches[index];
          return stitch.cmd === STITCH && previous.cmd === STITCH && (near(stitch) || near(previous))
            ? [[previous, stitch]] : [];
        }));
        if (source.length === 0 || sewnSegments.length === 0) {
          throw new Error(`Rail autoroute path ${pathIndex} has no decoded source or sewn segments.`);
        }
        misses += auditPolylineCoverage(source, sewnSegments, 0.5, 0.25)
          .reduce((sum, coverage) => sum + coverage.samplesBeyondTolerance, 0);
      }
    }
    return railRouteQualityFromTrial(trial, misses);
  };
  const sourcePathColors = Object.fromEntries(replacements.map(replacement =>
    [replacement.sourcePathIndex, paths[replacement.sourcePathIndex]?.color]));
  const route = autorouteExperimentalRails(replacements, evaluate, { ...options, sourcePathColors });
  const trial = trialByReplacements.get(route.replacements);
  if (!trial) throw new Error('Rail autoroute did not retain its decoded final PES.');
  return { route, trial, analysisOnly: true };
}
