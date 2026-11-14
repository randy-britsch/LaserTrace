import type { Point } from '../svg-path';
import { STITCH, type EmbroiderySettings, type Stitch, type StitchElement } from './types';

/** A pair of authored edges at one position along a satin section, in source canvas mm. */
export interface RailStation { left: Point; right: Point }

export interface ProtectedOpening {
  id: string;
  polygon: Point[];
}

export interface ExperimentalRailSection {
  id: string;
  /** Each section ends at a corner or junction. Edges must progress in the same direction. */
  stations: RailStation[];
}

export interface ExperimentalRailReplacement {
  /** Zero-based SVG path order. The entire path is replaced, never overstitched. */
  sourcePathIndex: number;
  /** Tiny source paths may be replaced only when the same rail-coverage check passes. */
  coveredSourcePathIndices?: number[];
  sections: ExperimentalRailSection[];
  protectedOpenings: ProtectedOpening[];
}

const GRID_MM = 0.1;
const GRID_EPSILON_MM = 1e-9;
const MIN_COLUMN_MM = 0.5;
const MAX_COLUMN_MM = 8;
const JOIN_TOLERANCE_MM = 0.15;

const lerp = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
});
const midpoint = (station: RailStation): Point => lerp(station.left, station.right, 0.5);
const length = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const quantize = (point: Point): Point => ({
  x: Math.round(point.x / GRID_MM) * GRID_MM,
  y: Math.round(point.y / GRID_MM) * GRID_MM,
});

/** Merge explicitly adjacent sections into one underlay and one satin pass. */
export function joinContiguousRailSections(sections: ExperimentalRailSection[]): ExperimentalRailSection[] {
  const chains: ExperimentalRailSection[] = [];
  for (const section of sections) {
    const previous = chains.at(-1);
    const last = previous?.stations.at(-1);
    const first = section.stations[0];
    if (previous && last && first
      && length(last.left, first.left) <= JOIN_TOLERANCE_MM
      && length(last.right, first.right) <= JOIN_TOLERANCE_MM) {
      previous.id += ` + ${section.id}`;
      previous.stations.push(...section.stations.slice(1));
    } else {
      chains.push({ id: section.id, stations: section.stations.slice() });
    }
  }
  return chains;
}

/** Join an explicitly selected graph edge at a shared column center, including a turned corner. */
export function joinRailSectionsAtSharedCenter(
  first: ExperimentalRailSection,
  second: ExperimentalRailSection,
  reverseFirst = false,
  reverseSecond = false,
): ExperimentalRailSection {
  const a = reverseFirst ? first.stations.slice().reverse() : first.stations;
  const b = reverseSecond ? second.stations.slice().reverse() : second.stations;
  if (a.length < 2 || b.length < 2 || length(midpoint(a.at(-1)!), midpoint(b[0])) > JOIN_TOLERANCE_MM) {
    throw new Error(`Rail junction ${first.id} to ${second.id} does not share a center within ${JOIN_TOLERANCE_MM} mm.`);
  }
  return { id: `${first.id} + ${second.id}`, stations: [...a, ...b] };
}

function pointInPolygon(point: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y)
      && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function cross(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsMeet(a: Point, b: Point, c: Point, d: Point): boolean {
  if (Math.max(a.x, b.x) < Math.min(c.x, d.x) || Math.max(c.x, d.x) < Math.min(a.x, b.x)
    || Math.max(a.y, b.y) < Math.min(c.y, d.y) || Math.max(c.y, d.y) < Math.min(a.y, b.y)) return false;
  const abC = cross(a, b, c), abD = cross(a, b, d);
  const cdA = cross(c, d, a), cdB = cross(c, d, b);
  return abC * abD <= 0 && cdA * cdB <= 0;
}

function crossesOpening(a: Point, b: Point, opening: ProtectedOpening): boolean {
  const polygon = opening.polygon;
  if (pointInPolygon(a, polygon) || pointInPolygon(b, polygon)) return true;
  for (let i = 0; i < polygon.length; i++) {
    if (segmentsMeet(a, b, polygon[i], polygon[(i + 1) % polygon.length])) return true;
  }
  return false;
}

function interpolateStations(stations: RailStation[], spacing: number): RailStation[] {
  const result: RailStation[] = [stations[0]];
  for (let i = 1; i < stations.length; i++) {
    const previous = stations[i - 1], current = stations[i];
    const steps = Math.max(1, Math.ceil(length(midpoint(previous), midpoint(current)) / spacing));
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      result.push({ left: lerp(previous.left, current.left, t), right: lerp(previous.right, current.right, t) });
    }
  }
  return result;
}

/**
 * Research-only satin from paired source edges. Every crossbar is checked both
 * before and after 0.1 mm machine-grid rounding; invalid sections fail loudly.
 */
export class ExperimentalRailSatinElement implements StitchElement {
  type = 'experimental-rail-satin';
  polylines: Point[][];

  constructor(
    public section: ExperimentalRailSection,
    public protectedOpenings: ProtectedOpening[],
    public color: string,
    private allowReverseRouting = false,
  ) {
    this.polylines = [section.stations.map(midpoint)];
  }

  digitize(settings: EmbroiderySettings): Stitch[] {
    return this.digitizeStations(this.section.stations, settings);
  }

  digitizeVariants(settings: EmbroiderySettings): Stitch[][] {
    const forward = this.digitize(settings);
    return this.allowReverseRouting
      ? [forward, this.digitizeStations(this.section.stations.slice().reverse(), settings)]
      : [forward];
  }

  private digitizeStations(stations: RailStation[], settings: EmbroiderySettings): Stitch[] {
    const fail = (reason: string): never => { throw new Error(`Rail satin ${this.section.id}: ${reason}`); };
    if (stations.length < 2 || stations.some(station => [station.left, station.right]
      .some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y)))) {
      fail('invalid rail geometry');
    }
    const spacing = Math.min(settings.rowSpacing, 0.45);
    if (!Number.isFinite(spacing) || spacing <= 0) fail('invalid stitch spacing');
    const samples = interpolateStations(stations, spacing);
    if (samples.length < 3) fail('section has no satin advance');
    for (const [index, station] of samples.entries()) {
      const width = length(station.left, station.right);
      if (width < MIN_COLUMN_MM || width > MAX_COLUMN_MM) fail(`width ${width.toFixed(2)} mm at sample ${index} is outside 0.5–8 mm`);
      const gridWidth = length(quantize(station.left), quantize(station.right));
      if (gridWidth + GRID_EPSILON_MM < MIN_COLUMN_MM || gridWidth - GRID_EPSILON_MM > MAX_COLUMN_MM) {
        fail(`grid width ${gridWidth.toFixed(2)} mm at sample ${index} is outside 0.5–8 mm`);
      }
      for (const opening of this.protectedOpenings) {
        if (opening.polygon.length < 3 || opening.polygon.some(point =>
          !Number.isFinite(point.x) || !Number.isFinite(point.y))) fail(`opening ${opening.id} has invalid geometry`);
        if (crossesOpening(station.left, station.right, opening)
          || crossesOpening(quantize(station.left), quantize(station.right), opening)) {
          fail(`crossbar ${index} intersects protected opening ${opening.id} after geometry or grid rounding`);
        }
      }
    }

    // One center walk underlay reaches the far end; the top satin pass returns.
    // No end extension or automatic retrace is applied at a junction.
    const center = samples.map(midpoint);
    const stitches: Stitch[] = [{ ...center[0], cmd: STITCH }];
    let walked = 0;
    for (let i = 1; i < center.length; i++) {
      walked += length(center[i - 1], center[i]);
      if (walked >= 2.5 || i === center.length - 1) {
        stitches.push({ ...center[i], cmd: STITCH });
        walked = 0;
      }
    }
    for (let i = samples.length - 1; i >= 0; i--) {
      const point = (samples.length - 1 - i) % 2 === 0 ? samples[i].left : samples[i].right;
      stitches.push({ ...point, cmd: STITCH });
    }
    if (length(stitches[stitches.length - 1], center[0]) >= 0.5) {
      stitches.push({ ...center[0], cmd: STITCH });
    }
    return stitches;
  }
}

/** Validate a finished section after fitting and PES-grid rounding. */
export function firstFittedRailSatinCrossing(
  stitches: Stitch[], opening: ProtectedOpening, transform: (point: Point) => Point,
): number | undefined {
  const polygon = opening.polygon.map(point => quantize(transform(point)));
  for (let i = 1; i < stitches.length; i++) {
    if (stitches[i].cmd !== STITCH || stitches[i - 1].cmd !== STITCH) continue;
    if (crossesOpening(quantize(stitches[i - 1]), quantize(stitches[i]), { ...opening, polygon })) return i;
  }
  return undefined;
}

export function validateFittedRailSatin(
  stitches: Stitch[], opening: ProtectedOpening, transform: (point: Point) => Point,
): boolean {
  return firstFittedRailSatinCrossing(stitches, opening, transform) === undefined;
}
