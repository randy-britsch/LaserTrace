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
          needsJump = true;
          continue;
        }
        const pair = insetRailPair(samples[sampleIndex], {
          x: -(next.y - previous.y) / tangentLength,
          y: (next.x - previous.x) / tangentLength,
        }, group, scale);
        if (!pair) {
          needsJump = true;
          continue;
        }
        for (const point of pair) {
          const prior = stitches[stitches.length - 1];
          if (prior && (needsJump || (prior.cmd === STITCH && !segmentWithinFill(prior, point, group)))) {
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
    const fill = new FillStitchElement(this.polylines, this.color, this.fillOptions).digitize(settings);
    // Automatic satin converts eligible parts of this fill into a single satin
    // treatment. Adding the perimeter pass would stitch those areas twice.
    if (settings.automaticSatinConversion) return fill;
    // The pipeline digitizes in source coordinates, then fits stitches to the hoop.
    // Convert physical millimetres to source units before sampling the perimeter.
    const outline = insetSatinOutline(this.polylines, settings.stitchScaleCompensation ?? 1);

    if (fill.length === 0) return outline;
    if (outline.length === 0) return fill;

    return joinStitches(fill, outline);
  }
}
