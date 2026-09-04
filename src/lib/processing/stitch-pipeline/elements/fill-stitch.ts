import type { Point } from '../../svg-path';
import { distance, pointsEqual } from '../../svg-path';
import { STITCH, JUMP, TRIM } from '../types';
import type { Stitch, StitchElement, EmbroiderySettings } from '../types';
import { RunningStitchElement } from './running-stitch';

export interface FillStitchOptions {
  solidFill?: boolean;
  sparseFill?: boolean;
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

function groupContoursWithHoles(polygons: Point[][], minHoleArea: number = 0): Point[][][] {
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

function appendFillSpan(stitches: Stitch[], span: FillRowSpan, stitchLen: number, direction: number): void {
  const xStart = direction > 0 ? span.xMin : span.xMax;
  const xEnd = direction > 0 ? span.xMax : span.xMin;
  const rowLen = Math.abs(xEnd - xStart);
  const dir = xEnd > xStart ? 1 : -1;
  const steps = Math.max(1, Math.ceil(rowLen / stitchLen));
  const evenLen = rowLen / steps;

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

function routeFillComponent(
  spans: FillRowSpan[],
  stitchLen: number,
  rowConnectorMax: number,
  trimJumpDistance: number,
): Stitch[] {
  const stitches: Stitch[] = [];
  const rows = new Map<number, FillRowSpan[]>();
  for (const span of spans) {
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
      appendJumpToSpan(stitches, span, direction, connectorMax, trimJumpDistance);
      appendFillSpan(stitches, span, stitchLen, direction);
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

function scanlineFillPolygons(
  polygons: Point[][],
  rowSpacing: number,
  stitchLen: number,
  pullComp: number,
  minRowLen: number = 0.4,
  fillAngleDeg: number = 0,
  trimJumpDistance: number = Infinity,
): Stitch[] {
  const normalizedAngle = ((fillAngleDeg % 180) + 180) % 180;
  if (normalizedAngle !== 0) {
    const angleRad = normalizedAngle * Math.PI / 180;
    const rotated = polygons.map(polygon => polygon.map(point => rotatePoint(point, -angleRad)));
    return scanlineFillPolygons(rotated, rowSpacing, stitchLen, pullComp, minRowLen, 0, trimJumpDistance)
      .map(stitch => ({ ...stitch, ...rotatePoint(stitch, angleRad) }));
  }

  const allEdges: { a: Point; b: Point }[] = [];
  let gMinX = Infinity, gMaxX = -Infinity, gMinY = Infinity, gMaxY = -Infinity;

  for (const closed of polygons) {
    for (let i = 0; i < closed.length - 1; i++) {
      allEdges.push({ a: closed[i], b: closed[i + 1] });
    }
    for (const pt of closed) {
      if (pt.x < gMinX) gMinX = pt.x;
      if (pt.x > gMaxX) gMaxX = pt.x;
      if (pt.y < gMinY) gMinY = pt.y;
      if (pt.y > gMaxY) gMaxY = pt.y;
    }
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
  const overlapTolerance = Math.max(rowSpacing, pullComp * 2, 0.1);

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

    for (let i = 0; i + 1 < intersections.length; i += 2) {
      const xMin = intersections[i] - pullComp;
      const xMax = intersections[i + 1] + pullComp;
      const rowLen = Math.abs(xMax - xMin);
      if (rowLen < minRowLen) continue;
      const span: FillRowSpan = { id: components.add(), y, rowIndex, xMin, xMax };
      const previousRow = connectedRows[connectedRows.length - 1] ?? [];
      for (const previousSpan of previousRow) {
        if (spansOverlap(span, previousSpan, overlapTolerance)) {
          components.union(span.id, previousSpan.id);
        }
      }
      currentRow.push(span);
      rowSpans.push(span);
    }

    if (currentRow.length > 0) connectedRows.push(currentRow);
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

  for (const component of routedComponents) {
    const tracks = splitSpansIntoTracks(component, overlapTolerance);
    const trackGroups = orderStitchGroupsNearest(
      tracks.map(track => routeFillComponent(track, stitchLen, rowConnectorMax, trimJumpDistance)),
    );
    for (const trackGroup of trackGroups) {
      appendStitchGroup(
        stitches,
        trackGroup,
        Number.isFinite(trimJumpDistance),
        trimJumpDistance,
      );
    }
  }

  return stitches;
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

function appendStitches(target: Stitch[], stitches: readonly Stitch[]): void {
  for (const stitch of stitches) {
    target.push(stitch);
  }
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
      appendStitches(stitches, scanlineFillPolygons(closedPolygons, rowSpacing, stitchLen, pullComp, minRowLen, this.options.fillAngleDeg, this.options.trimJumpDistance));
    } else if (this.options.solidFill && this.options.respectHoles) {
      // Hole-aware solid fill: group each outer island with its contained
      // holes so disjoint cartoon regions don't get scanline-paired together.
      for (const group of groupContoursWithHoles(closedPolygons, minHoleArea)) {
        const groupStitches = scanlineFillPolygons(group, rowSpacing, stitchLen, pullComp, minRowLen, this.options.fillAngleDeg, this.options.trimJumpDistance);
        appendStitchGroup(stitches, groupStitches, this.options.trimBetweenGroups, this.options.trimJumpDistance);
      }
    } else if (this.options.solidFill) {
      for (const closed of removeContainedSolidFillContours(closedPolygons)) {
        const group = scanlineFillPolygons([closed], rowSpacing, stitchLen, pullComp, minRowLen, this.options.fillAngleDeg, this.options.trimJumpDistance);
        appendStitchGroup(stitches, group, this.options.trimBetweenGroups);
      }
    } else if (this.options.sparseFill && this.options.respectHoles) {
      for (const group of groupContoursWithHoles(closedPolygons, minHoleArea)) {
        const groupStitches = scanlineFillPolygons(group, rowSpacing, stitchLen, pullComp, minRowLen, this.options.fillAngleDeg, this.options.trimJumpDistance);
        appendStitchGroup(stitches, groupStitches, this.options.trimBetweenGroups, this.options.trimJumpDistance);
      }
    } else if (this.options.sparseFill) {
      for (const closed of removeContainedSolidFillContours(closedPolygons)) {
        const group = scanlineFillPolygons([closed], rowSpacing, stitchLen, pullComp, minRowLen, this.options.fillAngleDeg, this.options.trimJumpDistance);
        appendStitchGroup(stitches, group, this.options.trimBetweenGroups);
      }
    } else {
      appendStitches(stitches, scanlineFillPolygons(closedPolygons, rowSpacing, stitchLen, pullComp, minRowLen, this.options.fillAngleDeg, this.options.trimJumpDistance));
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
