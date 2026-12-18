import type { Point } from '../../svg-path';
import { distance } from '../../svg-path';
import { STITCH, JUMP } from '../types';
import type { Stitch, StitchElement, EmbroiderySettings } from '../types';
import type { TracedSatinDetailRegion } from '../traced-satin-clearance';

const MAX_CENTER_UNDERLAY_STITCH_LENGTH = 3;
const MAX_SOURCE_OUTLINE_SATIN_SPACING = 0.45;
const MIN_SOURCE_OUTLINE_LENGTH_TO_WIDTH_RATIO = 1.5;

// Approximate the narrow column and dense stitch advance in the Laie Hawaii Temple PES.
export const REFERENCE_SATIN_LINE_WIDTH_MM = 1.2;
export const REFERENCE_SATIN_LINE_SPACING_MM = 0.35;

function computePathLength(points: Point[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += distance(points[i - 1], points[i]);
  }
  return len;
}

function simplifyPolyline(points: Point[], tolerance: number): Point[] {
  if (points.length <= 2 || tolerance <= 0) return points;

  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const toleranceSquared = tolerance * tolerance;
  const ranges: Array<[number, number]> = [[0, points.length - 1]];

  while (ranges.length > 0) {
    const [startIndex, endIndex] = ranges.pop()!;
    const start = points[startIndex];
    const end = points[endIndex];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    let farthestIndex = -1;
    let farthestDistanceSquared = toleranceSquared;

    for (let index = startIndex + 1; index < endIndex; index++) {
      const point = points[index];
      const ratio = lengthSquared === 0
        ? 0
        : Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
      const deltaX = point.x - (start.x + ratio * dx);
      const deltaY = point.y - (start.y + ratio * dy);
      const distanceSquared = deltaX * deltaX + deltaY * deltaY;
      if (distanceSquared > farthestDistanceSquared) {
        farthestDistanceSquared = distanceSquared;
        farthestIndex = index;
      }
    }

    if (farthestIndex >= 0) {
      keep[farthestIndex] = 1;
      ranges.push([startIndex, farthestIndex], [farthestIndex, endIndex]);
    }
  }

  return points.filter((_, index) => keep[index] === 1);
}

function removeShortPolylineLoops(points: Point[], maxLoopLength: number, proximity: number): Point[] {
  const result: Point[] = [];
  for (const point of points) {
    if (result.length === 0) {
      result.push(point);
      continue;
    }

    let loopLength = distance(result[result.length - 1], point);
    let loopStart = -1;
    const earliestCandidate = Math.max(0, result.length - 16);
    for (let priorIndex = result.length - 2; priorIndex >= earliestCandidate; priorIndex--) {
      loopLength += distance(result[priorIndex + 1], result[priorIndex]);
      if (distance(result[priorIndex], point) <= proximity && loopLength <= maxLoopLength) {
        loopStart = priorIndex;
        break;
      }
      if (loopLength > maxLoopLength) break;
    }

    if (loopStart >= 0) {
      result.length = loopStart + 1;
    } else {
      result.push(point);
    }
  }
  return result;
}

// Skeleton centerlines stop about half a stroke width short of the ink's true end.
function extendOpenPathEnds(points: Point[], extension: number): Point[] {
  if (points.length < 2 || extension <= 0) return points;

  const extendEnd = (ordered: Point[]): Point => {
    const end = ordered[ordered.length - 1];
    let reference = ordered[0];
    let walked = 0;
    for (let index = ordered.length - 2; index >= 0; index--) {
      walked += distance(ordered[index], ordered[index + 1]);
      reference = ordered[index];
      if (walked >= extension) break;
    }
    const length = distance(reference, end);
    if (length < 0.001) return end;
    return {
      x: end.x + (end.x - reference.x) / length * extension,
      y: end.y + (end.y - reference.y) / length * extension,
    };
  };

  const start = extendEnd(points.slice().reverse());
  const end = extendEnd(points);
  return [start, ...points, end];
}

function interpolateAlongPath(points: Point[], t: number): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1 || t <= 0) return points[0];
  if (t >= 1) return points[points.length - 1];

  const totalLen = computePathLength(points);
  const targetLen = t * totalLen;
  let accumulated = 0;

  for (let i = 1; i < points.length; i++) {
    const segLen = distance(points[i - 1], points[i]);
    if (accumulated + segLen >= targetLen) {
      const segT = segLen > 0 ? (targetLen - accumulated) / segLen : 0;
      return {
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * segT,
        y: points[i - 1].y + (points[i].y - points[i - 1].y) * segT,
      };
    }
    accumulated += segLen;
  }

  return points[points.length - 1];
}

function interpolateOffsetAlongPath(
  points: Point[],
  t: number,
  offset: number,
  tangentWindow: number,
): Point {
  const center = interpolateAlongPath(points, t);
  const before = interpolateAlongPath(points, Math.max(0, t - tangentWindow));
  const after = interpolateAlongPath(points, Math.min(1, t + tangentWindow));
  const tangentX = after.x - before.x;
  const tangentY = after.y - before.y;
  const tangentLength = Math.hypot(tangentX, tangentY);
  if (tangentLength < 0.001) return center;

  return {
    x: center.x - tangentY / tangentLength * offset,
    y: center.y + tangentX / tangentLength * offset,
  };
}

export class SatinColumnElement implements StitchElement {
  type = 'satin-column';

  constructor(
    public polylines: Point[][],
    public color: string,
    public columnWidth?: number,
    public detailRegions?: TracedSatinDetailRegion[],
    public allowShortLineSatin = false,
  ) {}

  digitizeVariants(settings: EmbroiderySettings): Stitch[][] {
    if (this.polylines.length !== 1 || this.polylines[0].length < 2) return [];
    const path = this.polylines[0];
    const isClosed = distance(path[0], path[path.length - 1]) < 0.001;
    const paths = isClosed
      ? buildClosedPathOrientations(path)
      : [path, path.slice().reverse()];
    const detailRegions = this.detailRegions?.filter(region => region.owner !== path);
    return paths.map(orientedPath => (
      new SatinColumnElement([orientedPath], this.color, this.columnWidth, detailRegions, this.allowShortLineSatin).digitize(settings)
    ));
  }

  digitize(settings: EmbroiderySettings): Stitch[] {
    const stitches: Stitch[] = [];
    const pullComp = settings.pullCompensation;

    for (let pi = 0; pi < this.polylines.length; pi++) {
      const sourcePath = this.polylines[pi];
      if (sourcePath.length < 2) continue;
      const sourceLength = computePathLength(sourcePath);
      const isClosed = distance(sourcePath[0], sourcePath[sourcePath.length - 1]) < 0.001;
      let cleanedPath = this.columnWidth !== undefined && !isClosed
        ? simplifyPolyline(
          removeShortPolylineLoops(
            sourcePath,
            this.columnWidth * 0.75,
            this.columnWidth * 0.1,
          ),
          Math.min(this.columnWidth * 0.5, 1.5),
        )
        : sourcePath;
      let pathLength = computePathLength(cleanedPath);
      if (this.allowShortLineSatin && pathLength < 0.5 && sourceLength >= 0.5) {
        cleanedPath = sourcePath;
        pathLength = sourceLength;
      }
      const sourceBounds = sourcePath.reduce((bounds, point) => ({
        minX: Math.min(bounds.minX, point.x),
        maxX: Math.max(bounds.maxX, point.x),
        minY: Math.min(bounds.minY, point.y),
        maxY: Math.max(bounds.maxY, point.y),
      }), { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
      const sourceWidth = sourceBounds.maxX - sourceBounds.minX;
      const sourceHeight = sourceBounds.maxY - sourceBounds.minY;
      const compactDetailPath = sourceWidth <= 22
        && sourceHeight <= 26
        && sourceHeight >= sourceWidth * 0.25
        && pathLength <= 130;
      if (
        this.columnWidth !== undefined
        && !isClosed
        && !this.allowShortLineSatin
        && pathLength < this.columnWidth * MIN_SOURCE_OUTLINE_LENGTH_TO_WIDTH_RATIO
      ) continue;
      const effectiveColumnWidth = this.columnWidth === undefined || isClosed
        ? this.columnWidth
        : this.allowShortLineSatin
          ? Math.min(this.columnWidth, Math.max(0.45, pathLength / 1.5))
          : Math.min(this.columnWidth, pathLength / 4);
      const halfWidth = (effectiveColumnWidth ?? settings.rowSpacing * 4) / 2;
      const path = this.columnWidth !== undefined && !isClosed
        ? extendOpenPathEnds(cleanedPath, halfWidth)
        : cleanedPath;

      if (stitches.length > 0) {
        stitches.push({ x: path[0].x, y: path[0].y, cmd: JUMP });
      }

      const railLeft: Point[] = [];
      const railRight: Point[] = [];
      const centerPoints: Point[] = [];

      for (let i = 0; i < path.length; i++) {
        const p = path[i];

        let tx: number, ty: number;
        if (i === 0) {
          tx = path[1].x - path[0].x;
          ty = path[1].y - path[0].y;
        } else if (i === path.length - 1) {
          tx = path[i].x - path[i - 1].x;
          ty = path[i].y - path[i - 1].y;
        } else {
          tx = path[i + 1].x - path[i - 1].x;
          ty = path[i + 1].y - path[i - 1].y;
        }

        const len = Math.sqrt(tx * tx + ty * ty);
        if (len < 0.001) continue;

        // Perpendicular normal
        const nx = -ty / len;
        const ny = tx / len;

        railLeft.push({ x: p.x + nx * (halfWidth + pullComp), y: p.y + ny * (halfWidth + pullComp) });
        railRight.push({ x: p.x - nx * (halfWidth + pullComp), y: p.y - ny * (halfWidth + pullComp) });
        centerPoints.push(p);
      }

      if (railLeft.length < 2) continue;

      const totalLen = computePathLength(centerPoints);
      const zigzagSpacing = this.columnWidth !== undefined
        ? Math.min(settings.rowSpacing, MAX_SOURCE_OUTLINE_SATIN_SPACING)
        : settings.rowSpacing;
      const underlayType = settings.underlayType
        ?? (settings.fillMethod === 'tatami_underlay' ? 'perpendicular' : 'center_run');
      const appendUnderlaySegment = (from: Point, to: Point) => {
        const segments = Math.max(1, Math.ceil(distance(from, to) / MAX_CENTER_UNDERLAY_STITCH_LENGTH));
        for (let step = 1; step <= segments; step++) {
          const ratio = step / segments;
          stitches.push({ x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio, cmd: STITCH });
        }
      };
      const appendUnderlayRun = (points: Point[], jumpToStart: boolean) => {
        if (points.length < 2) return;
        if (jumpToStart) stitches.push({ ...points[0], cmd: JUMP });
        else stitches.push({ ...points[0], cmd: STITCH });
        for (let index = 1; index < points.length; index++) appendUnderlaySegment(points[index - 1], points[index]);
      };

      if (underlayType === 'center_run') {
        const centerRunSegments = Math.max(1, Math.ceil(totalLen / MAX_CENTER_UNDERLAY_STITCH_LENGTH));
        const centerRun = Array.from({ length: centerRunSegments + 1 }, (_, index) =>
          interpolateAlongPath(centerPoints, index / centerRunSegments));
        appendUnderlayRun(centerRun, false);
      } else if (underlayType === 'edge_run' || underlayType === 'contour') {
        const edgeClearance = Math.min(0.2, halfWidth * 0.2);
        const edgeOffset = Math.max(0.05, halfWidth - edgeClearance);
        const edgeRuns: Point[][] = [];
        for (const side of [1, -1]) {
          const runSegments = Math.max(1, Math.ceil(totalLen / MAX_CENTER_UNDERLAY_STITCH_LENGTH));
          const edgeRun = Array.from({ length: runSegments + 1 }, (_, index) =>
            interpolateOffsetAlongPath(centerPoints, index / runSegments,
              side * Math.max(0.05, edgeOffset), 0));
          edgeRuns.push(edgeRun);
        }
        if (underlayType === 'contour') {
          const contour = [...edgeRuns[0], ...edgeRuns[1].slice().reverse(), edgeRuns[0][0]];
          appendUnderlayRun(contour, false);
        } else {
          edgeRuns.forEach((edgeRun, index) => appendUnderlayRun(edgeRun, index > 0));
        }
      } else if (underlayType === 'zigzag_parallel' || underlayType === 'perpendicular') {
        const underlayAdvance = zigzagSpacing * (underlayType === 'perpendicular' ? 2.5 : 3.5);
        const underlayPairs = Math.max(2, Math.ceil(totalLen / underlayAdvance));
        const underlayPath: Point[] = [];
        for (let index = 0; index <= underlayPairs; index++) {
          const t = index / underlayPairs;
          const side = index % 2 === 0 ? 1 : -1;
          const first = interpolateOffsetAlongPath(centerPoints, t, side * Math.max(0.1, halfWidth - 0.2), 0);
          const second = interpolateOffsetAlongPath(centerPoints, t, -side * Math.max(0.1, halfWidth - 0.2), 0);
          if (underlayPath.length === 0 || distance(underlayPath[underlayPath.length - 1], first) > 1e-6) {
            underlayPath.push(first);
          }
          if (distance(underlayPath[underlayPath.length - 1], second) > 1e-6) underlayPath.push(second);
        }
        appendUnderlayRun(underlayPath, stitches.length > 0);
      }

      // Continue at the underlay endpoint, then sew the satin pass back along the column.
      let numPairs = Math.max(2, Math.round(totalLen / zigzagSpacing));
      if (isClosed && numPairs % 2 !== 0) numPairs++;
      const tangentWindow = Math.min(0.05, zigzagSpacing / (2 * Math.max(totalLen, zigzagSpacing)));
      const detailStride = Math.max(2, Math.round(1 / zigzagSpacing));
      let previousWasDetail = false;

      for (let i = 0; i <= numPairs; i++) {
        const t = 1 - i / numPairs;
        if (this.columnWidth !== undefined) {
          const center = interpolateAlongPath(centerPoints, t);
          const isDetail = compactDetailPath && (this.detailRegions?.some(region => (
            region.owner !== sourcePath
            && center.x >= region.minX && center.x <= region.maxX
            && center.y >= region.minY && center.y <= region.maxY
          )) ?? false);
          if (isDetail) {
            if (!previousWasDetail || i % detailStride === 0 || i === numPairs) {
              stitches.push({ x: center.x, y: center.y, cmd: STITCH });
            }
            previousWasDetail = true;
            continue;
          }
          previousWasDetail = false;
          const side = i % 2 === 0 ? 1 : -1;
          const point = interpolateOffsetAlongPath(
            centerPoints,
            t,
            side * (halfWidth + pullComp),
            tangentWindow,
          );
          stitches.push({ x: point.x, y: point.y, cmd: STITCH });
        } else {
          const leftPt = interpolateAlongPath(railLeft, t);
          const rightPt = interpolateAlongPath(railRight, t);
          if (i % 2 === 0) {
            stitches.push({ x: leftPt.x, y: leftPt.y, cmd: STITCH });
            stitches.push({ x: rightPt.x, y: rightPt.y, cmd: STITCH });
          } else {
            stitches.push({ x: rightPt.x, y: rightPt.y, cmd: STITCH });
            stitches.push({ x: leftPt.x, y: leftPt.y, cmd: STITCH });
          }
        }
      }
    }

    return stitches.filter(s => Number.isFinite(s.x) && Number.isFinite(s.y));
  }
}

function buildClosedPathOrientations(path: Point[]): Point[][] {
  const ring = path.slice(0, -1);
  if (ring.length < 3) return [path, path.slice().reverse()];

  const orientationCount = Math.min(12, ring.length);
  const variants: Point[][] = [];
  for (let index = 0; index < orientationCount; index++) {
    const startIndex = Math.floor(index * ring.length / orientationCount);
    const rotated = [...ring.slice(startIndex), ...ring.slice(0, startIndex)];
    const forward = [...rotated, rotated[0]];
    const reverse = [rotated[0], ...rotated.slice(1).reverse(), rotated[0]];
    variants.push(forward, reverse);
  }
  return variants;
}
