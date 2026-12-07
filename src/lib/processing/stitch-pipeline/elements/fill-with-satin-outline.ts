import type { Stitch, StitchElement, EmbroiderySettings } from '../types';
import type { Point } from '../../svg-path';
import { JUMP, STITCH } from '../types';
import { segmentWithinFill } from '../route-geometry';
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

function insetSatinOutline(polylines: Point[][], scale: number): Stitch[] {
  const stitches: Stitch[] = [];
  for (const group of groupContoursWithHoles(polylines)) {
    for (const contour of group) {
      const samples = sampleClosedContour(contour, OUTLINE_ADVANCE_MM * scale);
      if (samples.length < 3) continue;
      let needsJump = stitches.length > 0;
      // Repeat the first pair to close the satin pass without crossing a counter.
      for (let index = 0; index <= samples.length; index++) {
        const sampleIndex = index % samples.length;
        const previous = samples[(sampleIndex - 1 + samples.length) % samples.length];
        const next = samples[(sampleIndex + 1) % samples.length];
        const tangentLength = Math.hypot(next.x - previous.x, next.y - previous.y);
        if (tangentLength < 0.001) {
          continue;
        }
        const pair = insetRailPair(samples[sampleIndex], {
          x: -(next.y - previous.y) / tangentLength,
          y: (next.x - previous.x) / tangentLength,
        }, group, scale);
        if (!pair) {
          continue;
        }
        for (const point of pair) {
          const prior = stitches[stitches.length - 1];
          if (prior && (needsJump || (prior.cmd === STITCH
            && (Math.hypot(prior.x - point.x, prior.y - point.y) > 2 * scale
              || !segmentWithinFill(prior, point, group))))) {
            stitches.push({ x: point.x, y: point.y, cmd: JUMP });
          }
          stitches.push({ x: point.x, y: point.y, cmd: STITCH });
          needsJump = false;
        }
      }
    }
  }
  return stitches;
}

function joinStitches(fill: Stitch[], outline: Stitch[]): Stitch[] {
  const joined: Stitch[] = [];
  for (const stitch of fill) joined.push(stitch);
  joined.push({ x: outline[0].x, y: outline[0].y, cmd: JUMP });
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
    const outline = insetSatinOutline(this.polylines, scale);
    // The satin owns the complete edge band. Tatami only covers the remaining
    // center, so narrow lettering cannot receive a full fill underneath it.
    const fill = new FillStitchElement(this.polylines, this.color, {
      ...this.fillOptions,
      edgeClearance: outline.length > 0
        ? (OUTER_EDGE_INSET_MM + OUTLINE_WIDTH_MM) * scale
        : undefined,
    }).digitize(settings);

    if (fill.length === 0) return outline;
    if (outline.length === 0) return fill;

    return joinStitches(fill, outline);
  }
}
