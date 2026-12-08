import type { Point } from '../../svg-path';
import { distance, pointsEqual } from '../../svg-path';
import { STITCH, JUMP, TRIM } from '../types';
import type { Stitch, StitchElement, EmbroiderySettings } from '../types';
import { RunningStitchElement } from './running-stitch';
import { routeWithinFill, segmentWithinFill } from '../route-geometry';

export interface FillStitchOptions {
  solidFill?: boolean;
  sparseFill?: boolean;
  /** Keep top-fill rows this far from every contour when a satin border owns the edge. */
  edgeClearance?: number;
  minPolygonArea?: number;
  // For sub-millimeter cartoon details (pupils, mouth flecks) the normal
  // density floors (rowSpacing >= 0.1mm, stitchLen >= 0.5mm, row skipped if
  // span < 0.4mm) collapse a ~1mm polygon down to 3 stitches that read as a
  // streak. Setting tinyDetail lowers those floors so the polygon fills as a
  // recognizable disk.
  tinyDetail?: boolean;
  // When true, contained inner contours are treated as polygon HOLES rather
  // than as separate filled islands. Required for cartoon_render where a
  // single color region (e.g. body shadow) carries explicit hole subpaths
  // representing legitimate background gaps (e.g. the V between legs).
  // Default false preserves the existing photo-trace behavior where each
  // top-level path is filled independently and overlaps are wanted.
  respectHoles?: boolean;
  evenOddFill?: boolean;
  fillAngleDeg?: number;
  minHoleArea?: number;
  sparseRowSpacing?: number;
  suppressOutline?: boolean;
  trimJumpDistance?: number;
  trimBetweenGroups?: boolean;
}

function polygonArea(points: readonly Point[]): number {
  let area = 0;
  for (let i = 0; i < points.length - 1; i++) {
    area += points[i].x * points[i + 1].y - points[i + 1].x * points[i].y;
  }
  return area / 2;
}

function hasBroadUnderlayFootprint(polygons: readonly Point[][], minDimension: number): boolean {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const polygon of polygons) {
    for (const point of polygon) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
  }
  return maxX - minX >= minDimension && maxY - minY >= minDimension;
}

function pointInPolygon(point: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersects = ((yi > point.y) !== (yj > point.y))
      && point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function contourCentroid(points: readonly Point[]): Point {
  let x = 0;
  let y = 0;
  for (const point of points) {
    x += point.x;
    y += point.y;
  }
  const count = Math.max(1, points.length);
  return { x: x / count, y: y / count };
}

function removeContainedSolidFillContours(polygons: Point[][]): Point[][] {
  const areas = polygons.map(poly => Math.abs(polygonArea(poly)));
  return polygons.filter((poly, index) =>
    !polygons.some((other, otherIndex) =>
      otherIndex !== index
      && areas[otherIndex] > areas[index]
      && pointInPolygon(poly[0], other),
    ),
  );
}

export function groupContoursWithHoles(polygons: Point[][], minHoleArea: number = 0): Point[][][] {
  const areas = polygons.map(poly => Math.abs(polygonArea(poly)));
  const parents = polygons.map((poly, index) => {
    let parentIndex = -1;
    let parentArea = Infinity;
    for (let otherIndex = 0; otherIndex < polygons.length; otherIndex++) {
      if (otherIndex === index || areas[otherIndex] <= areas[index]) continue;
      if (areas[otherIndex] >= parentArea) continue;
      if (pointInPolygon(contourCentroid(poly), polygons[otherIndex])) {
        parentIndex = otherIndex;
        parentArea = areas[otherIndex];
      }
    }
    return parentIndex;
  });
  const depths = parents.map((_, index) => {
    let depth = 0;
    let cursor = parents[index];
    while (cursor >= 0) {
      depth++;
      cursor = parents[cursor];
    }
    return depth;
  });

  const groups: Point[][][] = [];
  const outerGroupByIndex = new Map<number, Point[][]>();

  for (let index = 0; index < polygons.length; index++) {
    if (depths[index] % 2 !== 0) continue;
    const group = [polygons[index]];
    groups.push(group);
    outerGroupByIndex.set(index, group);
  }

  for (let index = 0; index < polygons.length; index++) {
    if (depths[index] % 2 === 0) continue;
    let cursor = parents[index];
    while (cursor >= 0 && depths[cursor] % 2 !== 0) {
      cursor = parents[cursor];
    }
    const group = outerGroupByIndex.get(cursor);
    if (group && areas[index] >= minHoleArea) group.push(polygons[index]);
  }

  return groups.length > 0 ? groups : polygons.map(poly => [poly]);
}

function rotatePoint(point: Point, angleRad: number): Point {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return {
    x: point.x * cos - point.y * sin,
    y: point.x * sin + point.y * cos,
  };
}

interface FillRowSpan {
  id: number;
  y: number;
  rowIndex: number;
  xMin: number;
  xMax: number;
}

interface FillComponent {
  stitches: Stitch[];
  spans: FillRowSpan[];
  firstSpan: FillRowSpan;
  lastSpan: FillRowSpan;
}

interface FillBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

class DisjointSet {
  private parent: number[] = [];

  add(): number {
    const id = this.parent.length;
    this.parent.push(id);
    return id;
  }

  find(id: number): number {
    let root = id;
    while (this.parent[root] !== root) root = this.parent[root];
    while (this.parent[id] !== id) {
      const next = this.parent[id];
      this.parent[id] = root;
      id = next;
    }
    return root;
  }

  union(a: number, b: number): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) this.parent[rootB] = rootA;
  }
}

function spansOverlap(a: FillRowSpan, b: FillRowSpan, tolerance: number): boolean {
  return a.xMin <= b.xMax + tolerance && b.xMin <= a.xMax + tolerance;
}

function spanCenter(span: FillRowSpan): number {
  return (span.xMin + span.xMax) / 2;
}

function splitSpansIntoTracks(spans: FillRowSpan[], overlapTolerance: number): FillRowSpan[][] {
  const sorted = spans.slice().sort((a, b) => {
    if (a.rowIndex !== b.rowIndex) return a.rowIndex - b.rowIndex;
    return a.xMin - b.xMin;
  });
  const tracks: FillRowSpan[][] = [];

  for (const span of sorted) {
    let bestTrack: FillRowSpan[] | null = null;
    let bestDistance = Infinity;
    for (const track of tracks) {
      const previous = track[track.length - 1];
      if (!previous || span.rowIndex - previous.rowIndex > 1) continue;
      if (!spansOverlap(span, previous, overlapTolerance)) continue;
      const distance = Math.abs(spanCenter(span) - spanCenter(previous));
      if (distance < bestDistance) {
        bestTrack = track;
        bestDistance = distance;
      }
    }

    if (bestTrack) {
      bestTrack.push(span);
    } else {
      tracks.push([span]);
    }
  }

  return tracks.length > 0 ? tracks : [spans];
}

function appendFillSpan(stitches: Stitch[], span: FillRowSpan, stitchLen: number, direction: number, staggerMinLength: number): void {
  const xStart = direction > 0 ? span.xMin : span.xMax;
  const xEnd = direction > 0 ? span.xMax : span.xMin;
  const rowLen = Math.abs(xEnd - xStart);
  const dir = xEnd > xStart ? 1 : -1;
  const steps = Math.max(1, Math.ceil(rowLen / stitchLen));
  const evenLen = rowLen / steps;

  const staggerSteps = steps + 1;
  if (staggerMinLength > 0 && stitchLen >= staggerMinLength
    && rowLen > stitchLen && rowLen >= staggerSteps * staggerMinLength) {
    const offset = (span.rowIndex % 4 + 1) * stitchLen / 4;
    const firstMin = Math.max(staggerMinLength, rowLen - (staggerSteps - 1) * stitchLen);
    const firstMax = Math.min(stitchLen, rowLen - (staggerSteps - 1) * staggerMinLength);
    const firstLen = Math.min(firstMax, Math.max(firstMin, offset));
    const remainingLen = (rowLen - firstLen) / (staggerSteps - 1);
    for (let s = 0; s <= staggerSteps; s++) {
      const position = s === 0 ? 0 : firstLen + (s - 1) * remainingLen;
      stitches.push({ x: s === staggerSteps ? xEnd : xStart + dir * position, y: span.y, cmd: STITCH });
    }
    return;
  }

  for (let s = 0; s <= steps; s++) {
    const x = s === steps ? xEnd : xStart + dir * s * evenLen;
    if (Number.isFinite(x) && Number.isFinite(span.y)) {
      stitches.push({ x, y: span.y, cmd: STITCH });
    }
  }
}

function appendJumpToSpan(
  stitches: Stitch[],
  span: FillRowSpan,
  direction: number,
  rowConnectorMax: number,
  trimJumpDistance: number,
): void {
  if (stitches.length === 0) return;
  const previous = stitches[stitches.length - 1];
  const xStart = direction > 0 ? span.xMin : span.xMax;
  const target = { x: xStart, y: span.y };
  const gap = distance(previous, target);
  if (previous.cmd !== STITCH || gap > rowConnectorMax) {
    if (gap > trimJumpDistance) {
      stitches.push({ x: previous.x, y: previous.y, cmd: TRIM });
    }
    stitches.push({ ...target, cmd: JUMP });
  }
}

/** A narrow, continuous scanline track can be sewn across its two edges like
 * a satin column. Keep the center walk beneath the satin and reject the whole
 * candidate if any connector would leave the filled shape or enter a counter.
 */
function safeNarrowTrackSatin(
  spans: FillRowSpan[],
  polygons: Point[][],
  scale: number,
  reverse = false,
  swapRails = false,
): Stitch[] | null {
  if (spans.length < 8 || spans.length > 500) return null;
  const ordered = spans.slice().sort((a, b) => a.rowIndex - b.rowIndex);
  if (ordered.some((span, index) => index > 0 && span.rowIndex - ordered[index - 1].rowIndex !== 1)) return null;
  const widths = ordered.map(span => span.xMax - span.xMin);
  if (widths.some(width => width < 0.4 * scale || width > 8 * scale)) return null;
  const sortedWidths = widths.slice().sort((a, b) => a - b);
  const medianWidth = sortedWidths[Math.floor(sortedWidths.length / 2)];
  const height = ordered[ordered.length - 1].y - ordered[0].y;
  if (medianWidth > 6.5 * scale || height < Math.max(3 * scale, medianWidth * 2)) return null;

  const first = ordered[0];
  const last = ordered[ordered.length - 1];
  const centerRows = reverse ? ordered.slice().reverse() : ordered;
  const satinRows = centerRows.slice().reverse();
  const leftEdge = (span: FillRowSpan) => span.xMin + 0.08 * scale;
  const rightEdge = (span: FillRowSpan) => span.xMax - 0.08 * scale;
  const railX = (span: FillRowSpan, right: boolean) =>
    right !== swapRails ? rightEdge(span) : leftEdge(span);
  // A scanline can lie exactly on the shape's top edge. Keep the satin rail
  // slightly inside so the first cross stitch is certifiably within fill.
  const satinY = (span: FillRowSpan) => span === first
    ? span.y + 0.08 * scale : span === last ? span.y - 0.08 * scale : span.y;
  const satinPoints: Point[] = [
    { x: railX(satinRows[0], false), y: satinY(satinRows[0]) },
    { x: railX(satinRows[0], true), y: satinY(satinRows[0]) },
  ];
  let rightSide = true;
  for (const span of satinRows.slice(1)) {
    rightSide = !rightSide;
    satinPoints.push({ x: railX(span, rightSide), y: satinY(span) });
  }
  const finish = satinRows[satinRows.length - 1];
  satinPoints.push({ x: railX(finish, !rightSide), y: satinY(finish) });

  const allCenters = centerRows.map(span => ({ x: (span.xMin + span.xMax) / 2, y: span.y }));
  const centerPoints: Point[] = [allCenters[0]];
  for (let index = 1; index < allCenters.length; index++) {
    const lastKept = centerPoints[centerPoints.length - 1];
    const next = allCenters[index];
    if (distance(lastKept, next) < 2.5 * scale
      && segmentWithinFill(lastKept, next, polygons, 0.15 * scale)) continue;
    const previous = allCenters[index - 1];
    if (!pointsEqual(lastKept, previous)) centerPoints.push(previous);
    if (!segmentWithinFill(centerPoints[centerPoints.length - 1], next, polygons, 0.15 * scale)) return null;
  }
  const lastCenter = allCenters[allCenters.length - 1];
  if (!pointsEqual(centerPoints[centerPoints.length - 1], lastCenter)) centerPoints.push(lastCenter);
  if (centerPoints.some((point, index) => index > 0
    && distance(point, centerPoints[index - 1]) < 0.5 * scale)) return null;
  const path = [...centerPoints, ...satinPoints];
  const endpointAllowance = 0.15 * scale;
  const grid = 0.1 * scale;
  const rounded = (point: Point): Point => ({
    x: Math.round(point.x / grid) * grid,
    y: Math.round(point.y / grid) * grid,
  });
  for (let index = 1; index < path.length; index++) {
    if (!segmentWithinFill(path[index - 1], path[index], polygons, endpointAllowance)
      || !segmentWithinFill(rounded(path[index - 1]), rounded(path[index]),
        polygons, endpointAllowance)) return null;
  }
  const stitches: Stitch[] = [{ ...path[0], cmd: STITCH }];
  for (let index = 1; index < path.length; index++) {
    const from = path[index - 1];
    const to = path[index];
    const segments = Math.max(1, Math.ceil(distance(from, to) / (4 * scale)));
    for (let step = 1; step <= segments; step++) {
      const fraction = step / segments;
      stitches.push({
        x: from.x + (to.x - from.x) * fraction,
        y: from.y + (to.y - from.y) * fraction,
        cmd: STITCH,
      });
    }
  }
  for (let index = 1; index < stitches.length; index++) {
    if (!segmentWithinFill(rounded(stitches[index - 1]), rounded(stitches[index]),
      polygons, endpointAllowance)) return null;
  }
  return stitches;
}

/** Split only at a terminal width transition. The join must be a short sewn
 * connector within the same filled contour; otherwise keep the original fill.
 */
function safeTerminalSatin(
  spans: FillRowSpan[],
  stitchLen: number,
  rowConnectorMax: number,
  trimJumpDistance: number,
  staggerMinLength: number,
  interior: { polygons: Point[][]; bounds: FillBounds[]; edges: { a: Point; b: Point }[]; pullComp: number; strict?: boolean; scale?: number; narrowSatin?: boolean },
): Stitch[] | null {
  const ordered = spans.slice().sort((a, b) => a.rowIndex - b.rowIndex);
  if (ordered.length < 16) return null;
  const scale = interior.scale ?? 1;
  const eligible = (span: FillRowSpan) => {
    const width = span.xMax - span.xMin;
    return width >= 0.4 * scale && width <= 8 * scale;
  };
  let prefixEnd = 0;
  while (prefixEnd < ordered.length && eligible(ordered[prefixEnd])
    && (prefixEnd === 0 || ordered[prefixEnd].rowIndex - ordered[prefixEnd - 1].rowIndex === 1)) prefixEnd++;
  let suffixStart = ordered.length;
  while (suffixStart > 0 && eligible(ordered[suffixStart - 1])
    && (suffixStart === ordered.length
      || ordered[suffixStart].rowIndex - ordered[suffixStart - 1].rowIndex === 1)) suffixStart--;

  const candidates = [
    { satinRows: ordered.slice(0, prefixEnd), fillRows: ordered.slice(prefixEnd), reverse: true },
    { satinRows: ordered.slice(suffixStart), fillRows: ordered.slice(0, suffixStart), reverse: false },
  ].filter(candidate => candidate.satinRows.length >= 8 && candidate.fillRows.length >= 8)
    .sort((a, b) => b.satinRows.length - a.satinRows.length);
  let baseline: Stitch[] | null = null;
  const originalFill = () => {
    baseline ??= routeFillComponent(spans, stitchLen, rowConnectorMax,
      trimJumpDistance, staggerMinLength, { ...interior, narrowSatin: false });
    return baseline;
  };
  const commandCount = (path: Stitch[], command: number) =>
    path.filter(stitch => stitch.cmd === command).length;
  const shortCount = (path: Stitch[]) => path.slice(1).filter((stitch, index) =>
    stitch.cmd === STITCH && path[index].cmd === STITCH
    && distance(path[index], stitch) < 0.5 * scale).length;
  const maxUntrimmedJump = (path: Stitch[]) => {
    let maximum = 0;
    let trimmed = false;
    for (let index = 0; index < path.length; index++) {
      const stitch = path[index];
      if (stitch.cmd === TRIM) trimmed = true;
      else if (stitch.cmd === JUMP && index > 0 && !trimmed) {
        maximum = Math.max(maximum, distance(path[index - 1], stitch));
      } else if (stitch.cmd === STITCH) trimmed = false;
    }
    return maximum;
  };
  for (const candidate of candidates) {
    let fill: Stitch[] | null = null;
    for (const swapRails of [false, true]) {
      const satin = safeNarrowTrackSatin(candidate.satinRows, interior.polygons,
        scale, candidate.reverse, swapRails);
      if (!satin) continue;
      fill ??= routeFillComponent(candidate.fillRows, stitchLen, rowConnectorMax,
        trimJumpDistance, staggerMinLength, { ...interior, narrowSatin: false });
      if (fill.length === 0) continue;
      const first = candidate.reverse ? satin : fill;
      const second = candidate.reverse ? fill : satin;
      const from = first[first.length - 1];
      const to = second[0];
      const grid = 0.1 * scale;
      const rounded = (point: Point): Point => ({ x: Math.round(point.x / grid) * grid,
        y: Math.round(point.y / grid) * grid });
      if (from.cmd !== STITCH || to.cmd !== STITCH || distance(from, to) > 4 * scale
        || !segmentWithinFill(from, to, interior.polygons, 0.15 * scale)
        || !segmentWithinFill(rounded(from), rounded(to), interior.polygons, 0.15 * scale)) continue;
      const joined = [...first, { ...to, cmd: STITCH }, ...second.slice(1)];
      const ordinary = originalFill();
      if (commandCount(joined, TRIM) > commandCount(ordinary, TRIM)
        || commandCount(joined, JUMP) > commandCount(ordinary, JUMP)
        || maxUntrimmedJump(joined) > maxUntrimmedJump(ordinary) + 0.1 * scale
        || shortCount(joined) >= shortCount(ordinary)) continue;
      return joined;
    }
  }
  return null;
}

function routeFillComponent(
  spans: FillRowSpan[],
  stitchLen: number,
  rowConnectorMax: number,
  trimJumpDistance: number,
  staggerMinLength: number,
  interior: { polygons: Point[][]; bounds: FillBounds[]; edges: { a: Point; b: Point }[]; pullComp: number; strict?: boolean; scale?: number; narrowSatin?: boolean } | null,
): Stitch[] {
  if (interior?.narrowSatin) {
    const satin = safeNarrowTrackSatin(spans, interior.polygons, interior.scale ?? 1);
    if (satin) return satin;
    const terminal = safeTerminalSatin(spans, stitchLen, rowConnectorMax,
      trimJumpDistance, staggerMinLength, interior);
    if (terminal) return terminal;
  }
  const stitches: Stitch[] = [];
  const rows = new Map<number, FillRowSpan[]>();
  // A very narrow track stitched on every dense fill row piles penetrations
  // into the same few tenths of a millimeter. Keep its ends, but use every
  // other row through the narrow portion. Broad fill retains full density.
  let lastNarrowRow = -Infinity;
  const routedSpans = interior && staggerMinLength > 0 ? spans.filter((span, index) => {
    if (span.xMax - span.xMin >= staggerMinLength || index === 0 || index === spans.length - 1) {
      lastNarrowRow = span.rowIndex;
      return true;
    }
    if (span.rowIndex - lastNarrowRow < 2) return false;
    lastNarrowRow = span.rowIndex;
    return true;
  }) : spans;
  for (const span of routedSpans) {
    const row = rows.get(span.rowIndex) ?? [];
    row.push(span);
    rows.set(span.rowIndex, row);
  }

  const rowIndexes = Array.from(rows.keys()).sort((a, b) => a - b);
  let direction = 1;
  let previousSpan: FillRowSpan | null = null;
  for (const rowIndex of rowIndexes) {
    const rowSpans = rows.get(rowIndex) ?? [];
    rowSpans.sort((a, b) => direction > 0 ? a.xMin - b.xMin : b.xMax - a.xMax);
    for (const span of rowSpans) {
      const connectorMax = previousSpan?.rowIndex === span.rowIndex ? 0 : rowConnectorMax;
      const target = { x: direction > 0 ? span.xMin : span.xMax, y: span.y, cmd: STITCH };
      const previous = stitches[stitches.length - 1];
      const skippedRow = previousSpan && span.rowIndex - previousSpan.rowIndex > 1;
      const needsJump = previous && (distance(previous, target) > connectorMax || skippedRow);
      const interiorScale = interior?.scale ?? 1;
      const unsafeUnderlayChord = interior?.strict && previous
        && !segmentWithinFill(previous, target, interior.polygons, 0.15 * interiorScale);
      // Search neighboring fill rows for a route around counters. Cap these
      // top-fill travels at 8 mm (or two stitch lengths) to avoid visible lines.
      if (unsafeUnderlayChord) {
        const route = routeWithinFill(previous, target, interior.polygons,
          0.15 * interiorScale, 40 * interiorScale);
        const routeLength = route?.slice(1).reduce((sum, point, index) =>
          sum + distance(route[index], point), 0) ?? Infinity;
        if (route && routeLength <= Math.max(6 * interiorScale, distance(previous, target) * 3)) {
          appendStitches(stitches, interiorRouteStitches(route, 2.5 * interiorScale).slice(0, -1));
        } else {
          appendJumpToSpan(stitches, span, direction, 0, trimJumpDistance);
        }
      } else if (!needsJump || !previousSpan || !interior || !appendInteriorTrackConnector(
        stitches, [target], previousSpan, span, interior.polygons, interior.bounds, interior.edges, interior.pullComp, stitchLen,
        routedSpans, Math.max(stitchLen * 2, staggerMinLength * 16),
      )) {
        appendJumpToSpan(stitches, span, direction, skippedRow && interior ? 0 : connectorMax, trimJumpDistance);
      }
      appendFillSpan(stitches, span, stitchLen, direction, staggerMinLength);
      previousSpan = span;
    }
    direction *= -1;
  }

  return stitches;
}

function firstStitchPoint(group: readonly Stitch[]): Stitch | null {
  return group.find(stitch => stitch.cmd === STITCH) ?? null;
}

function lastStitchPoint(group: readonly Stitch[]): Stitch | null {
  for (let index = group.length - 1; index >= 0; index--) {
    if (group[index].cmd === STITCH) return group[index];
  }
  return null;
}

function orderStitchGroupsNearest(groups: Stitch[][]): Stitch[][] {
  if (groups.length <= 2) return groups;

  const remaining = groups
    .map((group, index) => ({ group, index, first: firstStitchPoint(group), last: lastStitchPoint(group) }))
    .filter((entry): entry is { group: Stitch[]; index: number; first: Stitch; last: Stitch } => (
      entry.first !== null && entry.last !== null
    ));
  if (remaining.length !== groups.length) return groups;

  const ordered: Stitch[][] = [];
  let currentIndex = remaining.reduce((best, entry, index) => {
    const bestFirst = remaining[best].first;
    if (entry.first.y !== bestFirst.y) return entry.first.y < bestFirst.y ? index : best;
    return entry.first.x < bestFirst.x ? index : best;
  }, 0);
  let currentEnd = remaining[currentIndex].last;
  ordered.push(remaining[currentIndex].group);
  remaining.splice(currentIndex, 1);

  while (remaining.length > 0) {
    currentIndex = 0;
    let bestDistance = Infinity;
    for (let index = 0; index < remaining.length; index++) {
      const candidate = remaining[index];
      const gap = distance(currentEnd, candidate.first);
      if (gap < bestDistance) {
        bestDistance = gap;
        currentIndex = index;
      }
    }
    const next = remaining[currentIndex];
    ordered.push(next.group);
    currentEnd = next.last;
    remaining.splice(currentIndex, 1);
  }

  return ordered;
}

function appendInteriorTrackConnector(
  stitches: Stitch[],
  next: readonly Stitch[],
  previousSpan: FillRowSpan,
  nextSpan: FillRowSpan,
  polygons: readonly Point[][],
  bounds: readonly FillBounds[],
  edges: readonly { a: Point; b: Point }[],
  pullComp: number,
  stitchLen: number,
  component?: readonly FillRowSpan[],
  maxRouteLength: number = Infinity,
): boolean {
  const previous = stitches[stitches.length - 1];
  const first = next[0];
  if (!previous || previous.cmd !== STITCH || !first || first.cmd !== STITCH) return false;

  const inset = Math.max(0, pullComp);
  // Pull compensation may put row endpoints outside the original fill.
  const clampToSpan = (x: number, span: FillRowSpan) =>
    Math.max(span.xMin + inset, Math.min(span.xMax - inset, x));
  const start = { x: clampToSpan(previous.x, previousSpan), y: previous.y };
  const end = { x: clampToSpan(first.x, nextSpan), y: first.y };
  const inside = (start: Point, end: Point): boolean => {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    if (Math.hypot(dx, dy) <= 1e-8) return true;
    const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    if (polygons.reduce((inside, polygon, index) => {
      const box = bounds[index];
      return midpoint.x >= box.minX && midpoint.x <= box.maxX
        && midpoint.y >= box.minY && midpoint.y <= box.maxY
        ? inside !== pointInPolygon(midpoint, polygon)
        : inside;
    }, false) === false) {
      return false;
    }

    for (const { a, b } of edges) {
      if (Math.max(a.x, b.x) < Math.min(start.x, end.x)
        || Math.min(a.x, b.x) > Math.max(start.x, end.x)
        || Math.max(a.y, b.y) < Math.min(start.y, end.y)
        || Math.min(a.y, b.y) > Math.max(start.y, end.y)) continue;
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const denominator = dx * ey - dy * ex;
      const ax = a.x - start.x;
      const ay = a.y - start.y;
      if (Math.abs(denominator) < 1e-9) {
        if (Math.abs(ax * dy - ay * dx) < 1e-9
          && Math.max(Math.min(a.x, b.x), Math.min(start.x, end.x)) <= Math.min(Math.max(a.x, b.x), Math.max(start.x, end.x))
          && Math.max(Math.min(a.y, b.y), Math.min(start.y, end.y)) <= Math.min(Math.max(a.y, b.y), Math.max(start.y, end.y))) {
          return false;
        }
        continue;
      }
      const t = (ax * ey - ay * ex) / denominator;
      const u = (ax * dy - ay * dx) / denominator;
      if (t > 1e-8 && t < 1 - 1e-8 && u >= -1e-8 && u <= 1 + 1e-8) return false;
    }
    return true;
  };

  let route: Point[] = [start, end];
  if (!inside(start, end)) {
    if (!component) return false;
    // Walk overlapping scanline spans when a direct route crosses a counter.
    const rows = new Map<number, FillRowSpan[]>();
    for (const span of component) {
      const row = rows.get(span.rowIndex) ?? [];
      row.push(span);
      rows.set(span.rowIndex, row);
    }
    const queue = [previousSpan];
    const visited = new Map<number, { previous: FillRowSpan; x: number } | null>([[previousSpan.id, null]]);
    for (let cursor = 0; cursor < queue.length && !visited.has(nextSpan.id); cursor++) {
      const span = queue[cursor];
      for (const rowIndex of [span.rowIndex - 1, span.rowIndex + 1]) {
        for (const neighbor of rows.get(rowIndex) ?? []) {
          if (visited.has(neighbor.id)) continue;
          const low = Math.max(span.xMin + inset, neighbor.xMin + inset);
          const high = Math.min(span.xMax - inset, neighbor.xMax - inset);
          if (high - low <= 1e-8) continue;
          const x = (low + high) / 2;
          if (!inside({ x, y: span.y }, { x, y: neighbor.y })) continue;
          visited.set(neighbor.id, { previous: span, x });
          queue.push(neighbor);
        }
      }
    }
    if (!visited.has(nextSpan.id)) return false;
    const transitions: { from: FillRowSpan; to: FillRowSpan; x: number }[] = [];
    let span = nextSpan;
    while (span.id !== previousSpan.id) {
      const entry = visited.get(span.id)!;
      if (!entry) return false;
      transitions.push({ from: entry.previous, to: span, x: entry.x });
      span = entry.previous;
    }
    transitions.reverse();
    route = [start];
    for (const transition of transitions) {
      route.push({ x: transition.x, y: transition.from.y }, { x: transition.x, y: transition.to.y });
    }
    route.push(end);
    const simplified = [route[0]];
    let anchor = 0;
    while (anchor < route.length - 1) {
      let next = route.length - 1;
      while (next > anchor + 1 && !inside(route[anchor], route[next])) next--;
      simplified.push(route[next]);
      anchor = next;
    }
    route = simplified;
    const routeLength = route.slice(1).reduce((sum, point, index) => sum + distance(route[index], point), 0);
    if (routeLength > Math.max(stitchLen * 10, distance(start, end) * 5) || routeLength > maxRouteLength) return false;
  }
  if (distance(start, end) > maxRouteLength) return false;

  if (distance(previous, start) > 1e-8) stitches.push({ ...start, cmd: STITCH });
  for (let index = 1; index < route.length; index++) {
    const from = route[index - 1];
    const to = route[index];
    const steps = Math.ceil(distance(from, to) / stitchLen);
    for (let step = 1; step <= steps; step++) {
      stitches.push({
        x: from.x + (to.x - from.x) * step / steps,
        y: from.y + (to.y - from.y) * step / steps,
        cmd: STITCH,
      });
    }
  }
  return true;
}

function nearestSpanEndpoints(
  fromSpans: readonly FillRowSpan[],
  toSpans: readonly FillRowSpan[],
  maxDistance: number,
): { from: Stitch; to: Stitch; fromSpan: FillRowSpan; toSpan: FillRowSpan } | null {
  const bounds = (spans: readonly FillRowSpan[]) => spans.reduce((result, span) => ({
    minX: Math.min(result.minX, span.xMin),
    maxX: Math.max(result.maxX, span.xMax),
    minY: Math.min(result.minY, span.y),
    maxY: Math.max(result.maxY, span.y),
  }), { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
  const fromBounds = bounds(fromSpans);
  const toBounds = bounds(toSpans);
  const dx = Math.max(0, fromBounds.minX - toBounds.maxX, toBounds.minX - fromBounds.maxX);
  const dy = Math.max(0, fromBounds.minY - toBounds.maxY, toBounds.minY - fromBounds.maxY);
  if (Math.hypot(dx, dy) >= maxDistance) return null;

  let best: { from: Stitch; to: Stitch; fromSpan: FillRowSpan; toSpan: FillRowSpan } | null = null;
  let bestDistance = maxDistance;
  for (const fromSpan of fromSpans) {
    for (const toSpan of toSpans) {
      if (Math.abs(fromSpan.y - toSpan.y) >= bestDistance) continue;
      for (const fromX of [fromSpan.xMin, fromSpan.xMax]) {
        for (const toX of [toSpan.xMin, toSpan.xMax]) {
          const gap = Math.hypot(fromX - toX, fromSpan.y - toSpan.y);
          if (gap < bestDistance) {
            bestDistance = gap;
            best = {
              from: { x: fromX, y: fromSpan.y, cmd: STITCH },
              to: { x: toX, y: toSpan.y, cmd: STITCH },
              fromSpan, toSpan,
            };
          }
        }
      }
    }
  }
  return best;
}

/** X interval where a horizontal row lies within `radius` of one contour edge. */
function edgeClearanceInterval(
  edge: { a: Point; b: Point }, y: number, radius: number,
): [number, number] | null {
  const { a, b } = edge;
  if (y < Math.min(a.y, b.y) - radius || y > Math.max(a.y, b.y) + radius) return null;
  const intervals: Array<[number, number]> = [];
  for (const point of [a, b]) {
    const vertical = y - point.y;
    if (Math.abs(vertical) <= radius) {
      const horizontal = Math.sqrt(Math.max(0, radius * radius - vertical * vertical));
      intervals.push([point.x - horizontal, point.x + horizontal]);
    }
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared > 1e-12) {
    let low = -Infinity;
    let high = Infinity;
    const clip = (first: number, second: number) => {
      low = Math.max(low, Math.min(first, second));
      high = Math.min(high, Math.max(first, second));
    };
    const rowOffset = y - a.y;
    if (Math.abs(dx) > 1e-9) {
      clip(a.x - dy * rowOffset / dx,
        a.x + (lengthSquared - dy * rowOffset) / dx);
    } else if (dy * rowOffset < 0 || dy * rowOffset > lengthSquared) {
      high = -Infinity;
    }
    if (Math.abs(dy) > 1e-9) {
      const tolerance = radius * Math.sqrt(lengthSquared);
      clip(a.x + (dx * rowOffset - tolerance) / dy,
        a.x + (dx * rowOffset + tolerance) / dy);
    } else if (Math.abs(dx * rowOffset) > radius * Math.sqrt(lengthSquared)) {
      high = -Infinity;
    }
    if (low <= high && Number.isFinite(low) && Number.isFinite(high)) {
      intervals.push([low, high]);
    }
  }
  if (intervals.length === 0) return null;
  return [Math.min(...intervals.map(interval => interval[0])),
    Math.max(...intervals.map(interval => interval[1]))];
}

function pointSegmentDistanceSquared(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared > 0
    ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared)) : 0;
  const offsetX = point.x - a.x - t * dx;
  const offsetY = point.y - a.y - t * dy;
  return offsetX * offsetX + offsetY * offsetY;
}

function segmentEntersEdgeBand(
  from: Point, to: Point, edges: readonly { a: Point; b: Point }[], clearance: number,
): boolean {
  const clearanceSquared = clearance * clearance;
  for (const { a, b } of edges) {
    if (Math.max(from.x, to.x) + clearance < Math.min(a.x, b.x)
      || Math.max(a.x, b.x) + clearance < Math.min(from.x, to.x)
      || Math.max(from.y, to.y) + clearance < Math.min(a.y, b.y)
      || Math.max(a.y, b.y) + clearance < Math.min(from.y, to.y)) continue;
    const abX = to.x - from.x, abY = to.y - from.y;
    const cdX = b.x - a.x, cdY = b.y - a.y;
    const denominator = abX * cdY - abY * cdX;
    if (Math.abs(denominator) > 1e-10) {
      const acX = a.x - from.x, acY = a.y - from.y;
      const t = (acX * cdY - acY * cdX) / denominator;
      const u = (acX * abY - acY * abX) / denominator;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true;
    }
    if (pointSegmentDistanceSquared(from, a, b) < clearanceSquared
      || pointSegmentDistanceSquared(to, a, b) < clearanceSquared
      || pointSegmentDistanceSquared(a, from, to) < clearanceSquared
      || pointSegmentDistanceSquared(b, from, to) < clearanceSquared) return true;
  }
  return false;
}

/** Travel through a satin-owned edge band without adding top-fill stitches. */
function removeEdgeBandConnectors(
  stitches: readonly Stitch[], polygons: readonly Point[][], clearance: number,
  trimJumpDistance: number,
): Stitch[] {
  const edges = polygons.flatMap(contour => contour.slice(1)
    .map((point, index) => ({ a: contour[index], b: point })));
  const result: Stitch[] = [];
  for (const stitch of stitches) {
    const previous = result[result.length - 1];
    if (stitch.cmd === STITCH && previous?.cmd === STITCH
      && segmentEntersEdgeBand(previous, stitch, edges, clearance - 1e-6)) {
      if (distance(previous, stitch) > trimJumpDistance) {
        result.push({ x: previous.x, y: previous.y, cmd: TRIM });
      }
      result.push({ ...stitch, cmd: JUMP });
    } else {
      result.push(stitch);
    }
  }
  return result;
}

function scanlineFillPolygons(
  polygons: Point[][],
  rowSpacing: number,
  stitchLen: number,
  pullComp: number,
  minRowLen: number = 0.4,
  fillAngleDeg: number = 0,
  trimJumpDistance: number = Infinity,
  staggerMinLength: number = 0,
  interiorTravel: boolean = false,
  shortJumpDistance: number = 0,
  strictInteriorConnectors: boolean = false,
  interiorScale: number = 1,
  narrowSatin: boolean = false,
  edgeClearance: number = 0,
): Stitch[] {
  const normalizedAngle = ((fillAngleDeg % 180) + 180) % 180;
  if (narrowSatin && normalizedAngle === 0 && polygons.length === 1) {
    const points = polygons[0];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const point of points) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
    const width = maxX - minX;
    const height = maxY - minY;
    if (height >= 0.4 * interiorScale && height <= 8 * interiorScale
      && width >= Math.max(3 * interiorScale, height * 2)) {
      const angleRad = Math.PI / 2;
      const rotated = polygons.map(polygon => polygon.map(point => rotatePoint(point, -angleRad)));
      return scanlineFillPolygons(rotated, rowSpacing, stitchLen, pullComp, minRowLen, 0,
        trimJumpDistance, staggerMinLength, interiorTravel, shortJumpDistance,
        strictInteriorConnectors, interiorScale, true, edgeClearance)
        .map(stitch => ({ ...stitch, ...rotatePoint(stitch, angleRad) }));
    }
  }
  if (normalizedAngle !== 0) {
    const angleRad = normalizedAngle * Math.PI / 180;
    const rotated = polygons.map(polygon => polygon.map(point => rotatePoint(point, -angleRad)));
    return scanlineFillPolygons(rotated, rowSpacing, stitchLen, pullComp, minRowLen, 0, trimJumpDistance, staggerMinLength, interiorTravel, shortJumpDistance, strictInteriorConnectors, interiorScale, narrowSatin, edgeClearance)
      .map(stitch => ({ ...stitch, ...rotatePoint(stitch, angleRad) }));
  }

  const allEdges: { a: Point; b: Point }[] = [];
  const polygonBounds: FillBounds[] = [];
  let gMinX = Infinity, gMaxX = -Infinity, gMinY = Infinity, gMaxY = -Infinity;

  for (const closed of polygons) {
    const bounds: FillBounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (let i = 0; i < closed.length - 1; i++) {
      allEdges.push({ a: closed[i], b: closed[i + 1] });
    }
    for (const pt of closed) {
      bounds.minX = Math.min(bounds.minX, pt.x);
      bounds.minY = Math.min(bounds.minY, pt.y);
      bounds.maxX = Math.max(bounds.maxX, pt.x);
      bounds.maxY = Math.max(bounds.maxY, pt.y);
      if (pt.x < gMinX) gMinX = pt.x;
      if (pt.x > gMaxX) gMaxX = pt.x;
      if (pt.y < gMinY) gMinY = pt.y;
      if (pt.y > gMaxY) gMaxY = pt.y;
    }
    polygonBounds.push(bounds);
  }

  if (!Number.isFinite(gMinX) || !Number.isFinite(gMaxX) ||
      !Number.isFinite(gMinY) || !Number.isFinite(gMaxY)) {
    return [];
  }

  const stitches: Stitch[] = [];
  const rowSpans: FillRowSpan[] = [];
  const connectedRows: FillRowSpan[][] = [];
  const components = new DisjointSet();
  const startY = Math.ceil(gMinY / rowSpacing) * rowSpacing;
  let rowIndex = 0;
  const rowConnectorMax = Math.max(1.2, rowSpacing * 3, stitchLen);
  const overlapTolerance = interiorTravel ? -2 * Math.max(0, pullComp) : Math.max(rowSpacing, pullComp * 2, 0.1);

  for (let y = startY; y < gMaxY; y += rowSpacing) {
    const intersections: number[] = [];

    for (const edge of allEdges) {
      const { a, b } = edge;
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
        const t = (y - a.y) / (b.y - a.y);
        const x = a.x + t * (b.x - a.x);
        if (Number.isFinite(x)) {
          intersections.push(x);
        }
      }
    }

    intersections.sort((a, b) => a - b);
    const currentRow: FillRowSpan[] = [];
    const previousRow = connectedRows[connectedRows.length - 1] ?? [];
    const edgeCuts = edgeClearance > 0
      ? allEdges.map(edge => edgeClearanceInterval(edge, y, edgeClearance))
        .filter((interval): interval is [number, number] => interval !== null)
        .sort((a, b) => a[0] - b[0])
      : [];
    const addSpan = (xMin: number, xMax: number) => {
      if (xMax - xMin < minRowLen) return;
      const span: FillRowSpan = { id: components.add(), y, rowIndex, xMin, xMax };
      for (const previousSpan of previousRow) {
        if (spansOverlap(span, previousSpan, overlapTolerance)) {
          components.union(span.id, previousSpan.id);
        }
      }
      currentRow.push(span);
      rowSpans.push(span);
    };

    for (let i = 0; i + 1 < intersections.length; i += 2) {
      const xMin = intersections[i] - pullComp;
      const xMax = intersections[i + 1] + pullComp;
      if (edgeCuts.length === 0) {
        addSpan(xMin, xMax);
        continue;
      }
      let cursor = xMin;
      for (const [cutStart, cutEnd] of edgeCuts) {
        if (cutEnd <= cursor) continue;
        if (cutStart >= xMax) break;
        addSpan(cursor, Math.min(cutStart, xMax));
        cursor = Math.max(cursor, cutEnd);
        if (cursor >= xMax) break;
      }
      addSpan(cursor, xMax);
    }

    if (currentRow.length > 0 || interiorTravel) connectedRows.push(currentRow);
    rowIndex++;
  }

  const spansByComponent = new Map<number, FillRowSpan[]>();
  for (const span of rowSpans) {
    const root = components.find(span.id);
    const component = spansByComponent.get(root) ?? [];
    component.push(span);
    spansByComponent.set(root, component);
  }

  const routedComponents = Array.from(spansByComponent.values()).sort((a, b) => {
    const aMinY = Math.min(...a.map(span => span.y));
    const bMinY = Math.min(...b.map(span => span.y));
    if (aMinY !== bMinY) return aMinY - bMinY;
    return Math.min(...a.map(span => span.xMin)) - Math.min(...b.map(span => span.xMin));
  });

  const componentGroups: Stitch[][] = [];
  const componentInfo = new Map<Stitch[], FillComponent>();
  for (const component of routedComponents) {
    const componentStitches: Stitch[] = [];
    const tracks = splitSpansIntoTracks(component, overlapTolerance);
    const trackSpans = new Map<Stitch[], FillRowSpan[]>();
    for (const track of tracks) {
      const trackStitches = routeFillComponent(track, stitchLen, rowConnectorMax, trimJumpDistance, staggerMinLength,
        interiorTravel ? { polygons, bounds: polygonBounds, edges: allEdges, pullComp,
          strict: strictInteriorConnectors, scale: interiorScale, narrowSatin } : null);
      // An eroded center can leave one- or two-needle flecks at tight corners.
      // The satin border already owns those corners; a tiny fill run adds bulk.
      if (edgeClearance > 0 && trackStitches.filter(stitch => stitch.cmd === STITCH).length < 3) continue;
      trackSpans.set(trackStitches, track);
    }
    const trackGroups = orderStitchGroupsNearest([...trackSpans.keys()]);
    let previousTrack: FillRowSpan[] | undefined;
    let firstSpan: FillRowSpan | undefined;
    while (trackGroups.length > 0) {
      if (interiorTravel && previousTrack && componentStitches.length > 0) {
        const last = componentStitches[componentStitches.length - 1];
        trackGroups.sort((a, b) => distance(last, a[0]) - distance(last, b[0]));
      }
      let selected = 0;
      let connector: Stitch[] | null = null;
      if (interiorTravel && previousTrack && componentStitches.length > 0) {
        for (let index = 0; index < trackGroups.length; index++) {
          const track = trackSpans.get(trackGroups[index])!;
          const candidate = [componentStitches[componentStitches.length - 1]];
          // Long top-fill travel can leave a visible diagonal seam. Underlay
          // is covered by the subsequent top rows, so only cap top travel.
          if (appendInteriorTrackConnector(
            candidate, trackGroups[index], previousTrack[previousTrack.length - 1], track[0],
            polygons, polygonBounds, allEdges, pullComp, stitchLen, component,
            strictInteriorConnectors ? Infinity : stitchLen * 17,
          )) {
            selected = index;
            connector = candidate.slice(1);
            break;
          }
        }
      }
      const [trackGroup] = trackGroups.splice(selected, 1);
      const track = trackSpans.get(trackGroup)!;
      firstSpan ??= track[0];
      if (connector) {
        appendStitches(componentStitches, connector);
        appendStitches(componentStitches, trackGroup);
      } else {
        appendStitchGroup(componentStitches, trackGroup, Number.isFinite(trimJumpDistance), trimJumpDistance);
      }
      previousTrack = track;
    }
    if (componentStitches.length === 0) continue;
    componentGroups.push(componentStitches);
    if (firstSpan && previousTrack) {
      componentInfo.set(componentStitches, {
        stitches: componentStitches, spans: component,
        firstSpan, lastSpan: previousTrack[previousTrack.length - 1],
      });
    }
  }
  const orderedComponents = interiorTravel
    ? orderStitchGroupsNearest(componentGroups)
    : componentGroups;
  let previousComponent: FillComponent | undefined;
  while (orderedComponents.length > 0) {
    let selected = 0;
    let exit: Stitch[] | null = null;
    let entry: Stitch[] | null = null;
    if (interiorTravel && previousComponent && stitches.length > 0) {
      const last = stitches[stitches.length - 1];
      orderedComponents.sort((a, b) => distance(last, a[0]) - distance(last, b[0]));
      let bestGap = shortJumpDistance;
      for (let index = 0; index < orderedComponents.length; index++) {
        const next = componentInfo.get(orderedComponents[index]);
        if (!next) continue;
        const pair = nearestSpanEndpoints(previousComponent.spans, next.spans, bestGap);
        if (!pair) continue;
        const exitRoute = [stitches[stitches.length - 1]];
        if (!appendInteriorTrackConnector(exitRoute, [pair.from], previousComponent.lastSpan, pair.fromSpan,
          polygons, polygonBounds, allEdges, pullComp, stitchLen, previousComponent.spans)) continue;
        const entryRoute = [pair.to];
        if (!appendInteriorTrackConnector(entryRoute, next.stitches, pair.toSpan, next.firstSpan,
          polygons, polygonBounds, allEdges, pullComp, stitchLen, next.spans)) continue;
        bestGap = distance(pair.from, pair.to);
        selected = index;
        exit = [...exitRoute.slice(1), pair.from];
        entry = [pair.to, ...entryRoute.slice(1)];
      }
    }
    const [group] = orderedComponents.splice(selected, 1);
    if (exit && entry) {
      appendStitches(stitches, exit);
      stitches.push({ ...entry[0], cmd: JUMP });
      appendStitches(stitches, entry);
      appendStitches(stitches, group);
    } else {
      appendStitchGroup(stitches, group, Number.isFinite(trimJumpDistance), trimJumpDistance);
    }
    previousComponent = componentInfo.get(group);
  }

  return interiorTravel ? removeShortFillRunEnds(stitches, staggerMinLength, shortJumpDistance) : stitches;
}

function appendStitchGroup(
  target: Stitch[],
  group: Stitch[],
  trimBetweenGroups: boolean = false,
  trimJumpDistance?: number,
): void {
  if (group.length === 0) return;
  const firstNeedlePoint = group.find(stitch => stitch.cmd === STITCH) ?? group[0];
  if (target.length > 0) {
    const previous = target[target.length - 1];
    const gap = distance(previous, firstNeedlePoint);
    if (trimBetweenGroups && (trimJumpDistance === undefined || gap > trimJumpDistance)) {
      target.push({ x: previous.x, y: previous.y, cmd: TRIM });
    }
    target.push({ x: firstNeedlePoint.x, y: firstNeedlePoint.y, cmd: JUMP });
  }
  appendStitches(target, group);
}

function removeShortFillRunEnds(stitches: Stitch[], minimumLength: number, shortJumpDistance: number): Stitch[] {
  if (minimumLength <= 0) return stitches;
  const result = [...stitches];
  for (let index = result.length - 1; index > 0; index--) {
    if (result[index].cmd !== STITCH || result[index + 1]?.cmd === STITCH) continue;
    const originalEnd = result[index];
    let runStart = index;
    while (runStart > 0 && result[runStart - 1].cmd === STITCH) runStart--;
    while (index - runStart >= 6) {
      const end = result[index];
      const previous = result[index - 1];
      const next = result[index + 1];
      // Keep the tip within one short stitch of its original position while
      // avoiding several nearly coincident penetrations at a thread stop.
      if (distance(end, previous) >= minimumLength
        || distance(originalEnd, previous) > minimumLength) break;
      // Do not turn a short untrimmed jump into a longer trimmed one.
      if (next?.cmd === JUMP && distance(end, next) <= shortJumpDistance
        && distance(previous, next) > shortJumpDistance) break;
      result.splice(index, 1);
      index--;
    }
  }
  return result;
}

function appendStitches(target: Stitch[], stitches: readonly Stitch[]): void {
  for (const stitch of stitches) {
    target.push(stitch);
  }
}

function interiorRouteStitches(route: readonly Point[], stitchLen: number): Stitch[] {
  const result: Stitch[] = [];
  for (let index = 1; index < route.length; index++) {
    const from = route[index - 1];
    const to = route[index];
    const steps = Math.ceil(distance(from, to) / stitchLen);
    for (let step = 1; step <= steps; step++) {
      result.push({ x: from.x + (to.x - from.x) * step / steps,
        y: from.y + (to.y - from.y) * step / steps, cmd: STITCH });
    }
  }
  return result;
}

function collapseShortUnderlaySteps(stitches: readonly Stitch[], group: Point[][], scale: number): Stitch[] {
  if (stitches.length < 3) return [...stitches];
  const result = [stitches[0]];
  for (let index = 1; index < stitches.length - 1; index++) {
    const previous = result[result.length - 1];
    const current = stitches[index];
    const next = stitches[index + 1];
    if (current.cmd === STITCH && previous.cmd === STITCH && next.cmd === STITCH
      && distance(previous, current) < 0.5 * scale
      && distance(previous, next) <= 2.5 * scale
      && segmentWithinFill(previous, next, group, 0.15 * scale)) continue;
    result.push(current);
  }
  result.push(stitches[stitches.length - 1]);
  return result;
}

function addSafePerpendicularUnderlay(
  group: Point[][],
  topFill: Stitch[],
  settings: EmbroiderySettings,
  scale: number,
  rowSpacing: number,
  stitchLen: number,
  pullComp: number,
  minRowLen: number,
  fillAngleDeg: number,
  staggerMinLength: number,
  shortJumpDistance: number,
  edgeClearance: number = 0,
): Stitch[] {
  // A small glyph can receive an extra layer while its neighbor cannot route
  // one. Keep narrow shapes on the same top fill in either user-selected mode.
  const minUnderlayDimension = settings.letteringGraphicsTransparentSource ? 0 : 14 * scale;
  if (settings.fillMethod !== 'tatami_underlay'
    || !hasBroadUnderlayFootprint(group, minUnderlayDimension)
    || topFill[0]?.cmd !== STITCH) return topFill;

  const allowance = Math.max(0.15 * scale, pullComp + 0.05 * scale);
  const perpendicular = fillAngleDeg + 90;
  const underlayAngles = group.length > 1
    ? [perpendicular, perpendicular - 10]
    : [perpendicular];
  for (const angle of underlayAngles) {
    const rawUnderlay = scanlineFillPolygons(group, rowSpacing * 3, stitchLen, 0,
      minRowLen, angle, 3 * scale, staggerMinLength, true, shortJumpDistance, true, scale,
      false, edgeClearance);
    if (rawUnderlay.length < 2 || rawUnderlay.some(stitch => stitch.cmd !== STITCH)) continue;
    const underlay = collapseShortUnderlaySteps(rawUnderlay, group, scale);
    const opening = routeWithinFill(topFill[0], underlay[0], group, allowance, 60 * scale);
    if (!opening) continue;
    const closing = routeWithinFill(underlay[underlay.length - 1], topFill[0], group, allowance, 60 * scale);
    if (!closing) continue;
    const routeToUnderlay = interiorRouteStitches(opening, 2.5 * scale);
    const routeToTop = interiorRouteStitches(closing, 2.5 * scale);
    const combined = [topFill[0], ...routeToUnderlay.slice(0, -1), ...underlay,
      ...routeToTop.slice(0, -1), ...topFill];
    return combined.filter((stitch, index) => index === 0 || stitch.cmd !== STITCH
      || combined[index - 1].cmd !== STITCH
      || distance(stitch, combined[index - 1]) > 1e-8);
  }
  return topFill;
}

export class FillStitchElement implements StitchElement {
  type = 'fill-stitch';

  constructor(
    public polylines: Point[][],
    public color: string,
    private options: FillStitchOptions = {},
  ) {}

  digitize(settings: EmbroiderySettings): Stitch[] {
    const tiny = this.options.tinyDetail === true;
    const requestedRowSpacing = this.options.sparseFill && this.options.sparseRowSpacing !== undefined
      ? this.options.sparseRowSpacing
      : settings.rowSpacing;
    const rowSpacing = Math.max(tiny ? 0.05 : 0.1, requestedRowSpacing);
    const stitchLen = Math.max(tiny ? 0.2 : 0.5, settings.fillStitchLength);
    const minRowLen = tiny ? 0.15 : 0.4;
    const pullComp = settings.pullCompensation;
    const scale = settings.stitchScaleCompensation ?? 1;
    const edgeClearance = Math.max(0, this.options.edgeClearance ?? 0);
    const staggerMinLength = settings.letteringGraphics ? 0.5 * scale : 0;
    const interiorTravel = settings.letteringGraphics === true;
    const configuredTrimDistance = settings.trimJumpDistanceMm;
    const shortJumpDistance = interiorTravel ? Math.min(
      3 * scale,
      this.options.trimJumpDistance ?? Infinity,
      typeof configuredTrimDistance === 'number' && Number.isFinite(configuredTrimDistance)
        ? Math.max(0, configuredTrimDistance) * scale
        : Infinity,
    ) : 0;
    const minPolygonArea = (this.options.minPolygonArea ?? 0) * scale * scale;
    const minHoleArea = (this.options.minHoleArea ?? 0) * scale * scale;

    const closedPolygons: Point[][] = [];
    const tooSmall: Point[][] = [];

    for (const polygon of this.polylines) {
      if (polygon.length < 3) {
        tooSmall.push(polygon);
        continue;
      }
      const closed = [...polygon];
      if (!pointsEqual(closed[0], closed[closed.length - 1])) {
        closed.push(closed[0]);
      }
      if (minPolygonArea > 0 && Math.abs(polygonArea(closed)) < minPolygonArea) {
        continue;
      }
      closedPolygons.push(closed);
    }

    // Fall back to running stitch for polylines with < 3 points
    if (closedPolygons.length === 0) {
      const runner = new RunningStitchElement(this.polylines, this.color);
      return runner.digitize(settings);
    }

    const stitches: Stitch[] = [];
    if (this.options.solidFill && this.options.evenOddFill) {
      if (settings.letteringGraphics && settings.fillMethod === 'tatami_underlay'
        && settings.letteringGraphicsTransparentSource && tooSmall.length === 0) {
        for (const group of groupContoursWithHoles(closedPolygons, minHoleArea)) {
          const groupStitches = scanlineFillPolygons(group, rowSpacing, stitchLen, pullComp,
            minRowLen, this.options.fillAngleDeg, this.options.trimJumpDistance,
            staggerMinLength, interiorTravel, shortJumpDistance, false, scale,
            settings.automaticSatinConversion === true, edgeClearance);
          const filledGroup = addSafePerpendicularUnderlay(group, groupStitches, settings, scale,
            rowSpacing, stitchLen, pullComp, minRowLen, this.options.fillAngleDeg ?? 0,
            staggerMinLength, shortJumpDistance, edgeClearance);
          appendStitchGroup(stitches, filledGroup, this.options.trimBetweenGroups,
            this.options.trimJumpDistance);
        }
      } else {
        appendStitches(stitches, scanlineFillPolygons(closedPolygons, rowSpacing, stitchLen,
          pullComp, minRowLen, this.options.fillAngleDeg, this.options.trimJumpDistance,
          staggerMinLength, interiorTravel, shortJumpDistance, false, scale,
          settings.automaticSatinConversion === true, edgeClearance));
      }
    } else if (this.options.solidFill && this.options.respectHoles) {
      // Hole-aware solid fill: group each outer island with its contained
      // holes so disjoint cartoon regions don't get scanline-paired together.
      for (const group of groupContoursWithHoles(closedPolygons, minHoleArea)) {
        const groupStitches = scanlineFillPolygons(group, rowSpacing, stitchLen, pullComp, minRowLen, this.options.fillAngleDeg, this.options.trimJumpDistance, staggerMinLength, interiorTravel, shortJumpDistance, false, scale, settings.automaticSatinConversion === true, edgeClearance);
        const filledGroup = settings.letteringGraphics && tooSmall.length === 0
          ? addSafePerpendicularUnderlay(group, groupStitches, settings, scale, rowSpacing,
            stitchLen, pullComp, minRowLen, this.options.fillAngleDeg ?? 0,
            staggerMinLength, shortJumpDistance, edgeClearance)
          : groupStitches;
        appendStitchGroup(stitches, filledGroup, this.options.trimBetweenGroups, this.options.trimJumpDistance);
      }
    } else if (this.options.solidFill) {
      for (const closed of removeContainedSolidFillContours(closedPolygons)) {
        const group = scanlineFillPolygons([closed], rowSpacing, stitchLen, pullComp, minRowLen, this.options.fillAngleDeg, this.options.trimJumpDistance, staggerMinLength, interiorTravel, shortJumpDistance, false, scale, settings.automaticSatinConversion === true, edgeClearance);
        appendStitchGroup(stitches, group, this.options.trimBetweenGroups);
      }
    } else if (this.options.sparseFill && this.options.respectHoles) {
      for (const group of groupContoursWithHoles(closedPolygons, minHoleArea)) {
        const groupStitches = scanlineFillPolygons(group, rowSpacing, stitchLen, pullComp, minRowLen, this.options.fillAngleDeg, this.options.trimJumpDistance, 0, false, 0, false, 1, false, edgeClearance);
        appendStitchGroup(stitches, groupStitches, this.options.trimBetweenGroups, this.options.trimJumpDistance);
      }
    } else if (this.options.sparseFill) {
      for (const closed of removeContainedSolidFillContours(closedPolygons)) {
        const group = scanlineFillPolygons([closed], rowSpacing, stitchLen, pullComp, minRowLen, this.options.fillAngleDeg, this.options.trimJumpDistance, 0, false, 0, false, 1, false, edgeClearance);
        appendStitchGroup(stitches, group, this.options.trimBetweenGroups);
      }
    } else {
      appendStitches(stitches, scanlineFillPolygons(closedPolygons, rowSpacing, stitchLen, pullComp, minRowLen, this.options.fillAngleDeg, this.options.trimJumpDistance, 0, false, 0, false, 1, false, edgeClearance));
    }

    if (edgeClearance > 0 && stitches.length > 1) {
      const safeFill = removeEdgeBandConnectors(stitches, closedPolygons,
        Math.max(0, edgeClearance - 0.05 * scale),
        (settings.trimJumpDistanceMm ?? 3) * scale);
      stitches.length = 0;
      appendStitches(stitches, safeFill);
    }

    // Handle polylines too small for fill — running stitch along outline
    if (tooSmall.length > 0 && stitches.length > 0) {
      const runner = new RunningStitchElement(tooSmall, this.color);
      const outlineStitches = runner.digitize(settings);
      if (outlineStitches.length > 0) {
        stitches.push({ x: outlineStitches[0].x, y: outlineStitches[0].y, cmd: JUMP });
        appendStitches(stitches, outlineStitches);
      }
    }

    return stitches.filter(s => Number.isFinite(s.x) && Number.isFinite(s.y));
  }
}
