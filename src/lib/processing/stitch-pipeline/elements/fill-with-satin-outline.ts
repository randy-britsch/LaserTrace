import type { Stitch, StitchElement, EmbroiderySettings } from '../types';
import type { Point } from '../../svg-path';
import { JUMP, STITCH } from '../types';
import { distanceToContour, segmentWithinFill } from '../route-geometry';
import { FillStitchElement, groupContoursWithHoles, type FillStitchOptions } from './fill-stitch';

const OUTLINE_WIDTH_MM = 1.2;
const OUTER_EDGE_INSET_MM = 0.1;
const MIN_OUTLINE_WIDTH_MM = 0.45;
const OUTLINE_ADVANCE_MM = 0.4;
const MIN_SATIN_SAMPLE_COVERAGE = 0.95;
const MAX_UNCOVERED_SAMPLES = 1;

function sampleClosedContour(contour: Point[], advance: number): Point[] {
  const ring = contour.length > 1 && Math.hypot(
    contour[0].x - contour[contour.length - 1].x,
    contour[0].y - contour[contour.length - 1].y,
  ) < 0.001 ? contour.slice(0, -1) : contour;
  if (ring.length < 3) return [];
  const lengths = ring.map((start, index) => {
    const end = ring[(index + 1) % ring.length];
    return Math.hypot(end.x - start.x, end.y - start.y);
  });
  const perimeter = lengths.reduce((sum, length) => sum + length, 0);
  if (perimeter < advance * 3) return [];
  const count = Math.max(3, Math.round(perimeter / advance));
  const samples: Point[] = [];
  let edge = 0;
  let edgeStartDistance = 0;
  for (let index = 0; index < count; index++) {
    const target = perimeter * index / count;
    while (edge < ring.length - 1 && edgeStartDistance + lengths[edge] < target) {
      edgeStartDistance += lengths[edge];
      edge++;
    }
    const start = ring[edge];
    const end = ring[(edge + 1) % ring.length];
    const t = lengths[edge] > 0 ? (target - edgeStartDistance) / lengths[edge] : 0;
    samples.push({ x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t });
  }
  return samples;
}

function insetRailPair(
  point: Point,
  normal: Point,
  group: Point[][],
  scale: number,
): [Point, Point] | null {
  const edgeInset = OUTER_EDGE_INSET_MM * scale;
  for (const sign of [1, -1]) {
    const at = (depth: number): Point => ({
      x: point.x + normal.x * depth * sign,
      y: point.y + normal.y * depth * sign,
    });
    const outer = at(edgeInset);
    if (!segmentWithinFill(point, outer, group)) continue;
    // Opposite sides of a narrow stroke share its width instead of each
    // laying a full-width border across the same center.
    const probeDepth = 2 * (edgeInset + OUTLINE_WIDTH_MM * scale);
    let insideDepth = probeDepth;
    if (!segmentWithinFill(outer, at(probeDepth), group)) {
      let low = edgeInset;
      let high = probeDepth;
      for (let attempt = 0; attempt < 7; attempt++) {
        const middle = (low + high) / 2;
        if (segmentWithinFill(outer, at(middle), group)) low = middle;
        else high = middle;
      }
      insideDepth = low;
    }
    const innerDepth = Math.min(edgeInset + OUTLINE_WIDTH_MM * scale, insideDepth / 2);
    if (innerDepth - edgeInset >= MIN_OUTLINE_WIDTH_MM * scale) return [outer, at(innerDepth)];
  }
  return null;
}

function staysInSatinBand(from: Point, to: Point, group: Point[][], scale: number): boolean {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const steps = Math.max(1, Math.ceil(length / (0.35 * scale)));
  const band = (OUTER_EDGE_INSET_MM + OUTLINE_WIDTH_MM + 0.05) * scale;
  for (let step = 0; step <= steps; step++) {
    const t = step / steps;
    const point = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    if (!group.some(contour => distanceToContour(point, contour) <= band)) return false;
  }
  return true;
}

function canBridgeSatinGap(from: Point, to: Point, group: Point[][], scale: number): boolean {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length > 5 * scale || !segmentWithinFill(from, to, group)) return false;
  return length <= 2 * scale || staysInSatinBand(from, to, group, scale);
}

type SatinContour = { group: Point[][]; pairs: [Point, Point][] };

function sampleSatinContours(polylines: Point[][], scale: number): SatinContour[] | null {
  const contours: SatinContour[] = [];
  for (const group of groupContoursWithHoles(polylines)) {
    for (const contour of group) {
      const samples = sampleClosedContour(contour, OUTLINE_ADVANCE_MM * scale);
      if (samples.length < 3) return null;
      const pairs: [Point, Point][] = [];
      const valid: boolean[] = [];
      for (let sampleIndex = 0; sampleIndex < samples.length; sampleIndex++) {
        const previous = samples[(sampleIndex - 1 + samples.length) % samples.length];
        const next = samples[(sampleIndex + 1) % samples.length];
        const tangentLength = Math.hypot(next.x - previous.x, next.y - previous.y);
        if (tangentLength < 0.001) { valid.push(false); continue; }
        const pair = insetRailPair(samples[sampleIndex], {
          x: -(next.y - previous.y) / tangentLength,
          y: (next.x - previous.x) / tangentLength,
        }, group, scale);
        valid.push(!!pair);
        if (pair) pairs.push(pair);
      }
      let longestMissing = 0;
      let currentMissing = 0;
      for (let index = 0; index < valid.length * 2; index++) {
        currentMissing = valid[index % valid.length] ? 0 : currentMissing + 1;
        longestMissing = Math.max(longestMissing, currentMissing);
      }
      // The center fill reserves the edge for satin. If the rail cannot cover
      // that edge, use one complete fill treatment for this shape.
      if (pairs.length / samples.length < MIN_SATIN_SAMPLE_COVERAGE
        || Math.min(longestMissing, samples.length) > MAX_UNCOVERED_SAMPLES) {
        return null;
      }
      contours.push({ group, pairs });
    }
  }
  return contours;
}

function insetSatinOutline(contours: SatinContour[], scale: number, preferredEntry?: Point): Stitch[] {
  const stitches: Stitch[] = [];
  for (const { group, pairs } of contours) {
    // Start after a gap that cannot be sewn. Ending there avoids a needless
    // jump back to the first rail pair. On a continuous loop, close the pass.
    const connections = pairs.map((pair, index) => {
      const preceding = pairs[(index - 1 + pairs.length) % pairs.length];
      return canBridgeSatinGap(preceding[1], pair[0], group, scale);
    });
    const breaks: number[] = [];
    for (let index = 0; index < connections.length; index++) {
      if (!connections[index]) breaks.push(index);
    }
    const candidates = breaks.length > 0 ? breaks : pairs.map((_, index) => index);
    const entry = stitches.at(-1) ?? preferredEntry;
    const start = entry ? candidates.reduce((best, index) =>
      Math.hypot(pairs[index][0].x - entry.x, pairs[index][0].y - entry.y)
        < Math.hypot(pairs[best][0].x - entry.x, pairs[best][0].y - entry.y)
        ? index : best, candidates[0]) : candidates[0];
    const count = pairs.length + (breaks.length === 0 ? 1 : 0);
    for (let index = 0; index < count; index++) {
      const pairIndex = (start + index) % pairs.length;
      const pair = pairs[pairIndex];
      for (const point of pair) {
        const prior = stitches[stitches.length - 1];
        if (prior) {
          const canBridge = point === pair[0] && index > 0
            ? connections[pairIndex] : canBridgeSatinGap(prior, point, group, scale);
          if (!canBridge) {
            stitches.push({ x: point.x, y: point.y, cmd: JUMP });
          } else {
            const length = Math.hypot(prior.x - point.x, prior.y - point.y);
            const segments = Math.ceil(length / (2 * scale));
            for (let part = 1; part < segments; part++) {
              const t = part / segments;
              stitches.push({ x: prior.x + (point.x - prior.x) * t,
                y: prior.y + (point.y - prior.y) * t, cmd: STITCH });
            }
          }
        }
        stitches.push({ x: point.x, y: point.y, cmd: STITCH });
      }
    }
  }
  return stitches;
}

function joinStitches(fill: Stitch[], outline: Stitch[], group: Point[][], scale: number): Stitch[] {
  const joined: Stitch[] = [];
  for (const stitch of fill) joined.push(stitch);
  const end = fill.at(-1);
  const start = outline[0];
  if (end?.cmd === STITCH && canBridgeSatinGap(end, start, group, scale)) {
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    const segments = Math.ceil(length / (2 * scale));
    for (let part = 1; part < segments; part++) {
      const t = part / segments;
      joined.push({ x: end.x + (start.x - end.x) * t,
        y: end.y + (start.y - end.y) * t, cmd: STITCH });
    }
  } else {
    joined.push({ x: start.x, y: start.y, cmd: JUMP });
  }
  for (const stitch of outline) joined.push(stitch);
  return joined;
}

export class FillWithSatinOutlineElement implements StitchElement {
  type = 'fill-with-satin-outline';

  constructor(
    public polylines: Point[][],
    public color: string,
    private fillOptions: FillStitchOptions = {},
  ) {}

  digitize(settings: EmbroiderySettings): Stitch[] {
    // Automatic satin converts eligible parts of this fill into a single satin
    // treatment. Adding the perimeter pass would stitch those areas twice.
    if (settings.automaticSatinConversion) {
      return new FillStitchElement(this.polylines, this.color, this.fillOptions).digitize(settings);
    }
    const groups = groupContoursWithHoles(this.polylines);
    if (groups.length > 1) {
      const stitches: Stitch[] = [];
      for (const group of groups) {
        const groupStitches = new FillWithSatinOutlineElement(group, this.color, this.fillOptions)
          .digitize(settings);
        if (groupStitches.length === 0) continue;
        if (stitches.length > 0) {
          stitches.push({ x: groupStitches[0].x, y: groupStitches[0].y, cmd: JUMP });
        }
        for (const stitch of groupStitches) stitches.push(stitch);
      }
      return stitches;
    }
    // The pipeline digitizes in source coordinates, then fits stitches to the hoop.
    // Convert physical millimetres to source units before sampling the perimeter.
    const scale = settings.stitchScaleCompensation ?? 1;
    const satinContours = sampleSatinContours(this.polylines, scale);
    if (!satinContours || satinContours.length === 0) {
      return new FillStitchElement(this.polylines, this.color, this.fillOptions).digitize(settings);
    }
    // The satin owns the complete edge band. Tatami only covers the remaining
    // center, so narrow lettering cannot receive a full fill underneath it.
    const fill = new FillStitchElement(this.polylines, this.color, {
      ...this.fillOptions,
      edgeClearance: (OUTER_EDGE_INSET_MM + OUTLINE_WIDTH_MM) * scale,
    }).digitize(settings);
    const outline = insetSatinOutline(satinContours, scale, fill.at(-1));

    if (fill.length === 0) return outline;

    return joinStitches(fill, outline, this.polylines, scale);
  }
}
