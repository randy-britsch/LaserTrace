import type { Stitch, StitchElement, EmbroiderySettings } from '../types';
import type { Point } from '../../svg-path';
import { JUMP, STITCH } from '../types';
import { distanceToContour, segmentWithinFill } from '../route-geometry';
import { FillStitchElement, groupContoursWithHoles, type FillStitchOptions } from './fill-stitch';

const OUTLINE_WIDTH_MM = 1.2;
const OUTER_EDGE_INSET_MM = 0.1;
const MIN_OUTLINE_WIDTH_MM = 0.45;
const OUTLINE_ADVANCE_MM = 0.4;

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
    let low = edgeInset;
    let high = edgeInset + OUTLINE_WIDTH_MM * scale;
    if (segmentWithinFill(outer, at(high), group)) low = high;
    else {
      for (let attempt = 0; attempt < 4; attempt++) {
        const middle = (low + high) / 2;
        if (segmentWithinFill(outer, at(middle), group)) low = middle;
        else high = middle;
      }
    }
    if (low - edgeInset >= MIN_OUTLINE_WIDTH_MM * scale) return [outer, at(low)];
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

function insetSatinOutline(polylines: Point[][], scale: number, preferredEntry?: Point): Stitch[] {
  const stitches: Stitch[] = [];
  for (const group of groupContoursWithHoles(polylines)) {
    for (const contour of group) {
      const samples = sampleClosedContour(contour, OUTLINE_ADVANCE_MM * scale);
      if (samples.length < 3) continue;
      const pairs: [Point, Point][] = [];
      for (let sampleIndex = 0; sampleIndex < samples.length; sampleIndex++) {
        const previous = samples[(sampleIndex - 1 + samples.length) % samples.length];
        const next = samples[(sampleIndex + 1) % samples.length];
        const tangentLength = Math.hypot(next.x - previous.x, next.y - previous.y);
        if (tangentLength < 0.001) continue;
        const pair = insetRailPair(samples[sampleIndex], {
          x: -(next.y - previous.y) / tangentLength,
          y: (next.x - previous.x) / tangentLength,
        }, group, scale);
        if (pair) pairs.push(pair);
      }
      if (pairs.length === 0) continue;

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
  }
  return stitches;
}

function joinStitches(fill: Stitch[], outline: Stitch[], polylines: Point[][], scale: number): Stitch[] {
  const joined: Stitch[] = [];
  for (const stitch of fill) joined.push(stitch);
  const end = fill[fill.length - 1];
  const start = outline[0];
  const gap = Math.hypot(start.x - end.x, start.y - end.y);
  if (end.cmd === STITCH && gap <= 5 * scale
    && segmentWithinFill(end, start, polylines, 0.1 * scale)) {
    const steps = Math.ceil(gap / (2.5 * scale));
    for (let step = 1; step < steps; step++) {
      joined.push({ x: end.x + (start.x - end.x) * step / steps,
        y: end.y + (start.y - end.y) * step / steps, cmd: STITCH });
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
    const fill = new FillStitchElement(this.polylines, this.color, this.fillOptions).digitize(settings);
    // The pipeline digitizes in source coordinates, then fits stitches to the hoop.
    // Convert physical millimetres to source units before sampling the perimeter.
    const outline = insetSatinOutline(this.polylines, settings.stitchScaleCompensation ?? 1, fill.at(-1));

    if (fill.length === 0) return outline;
    if (outline.length === 0) return fill;

    return joinStitches(fill, outline, this.polylines, settings.stitchScaleCompensation ?? 1);
  }
}
