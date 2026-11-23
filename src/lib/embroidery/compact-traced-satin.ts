import { flattenPath, type Point } from '../processing/svg-path';
import { parseSvgGeometry } from '../processing/stitch-pipeline/svg-parser';

interface TracedPath {
  tag: string;
  subpaths: Point[][];
  spanMm: number;
  lengthMm: number;
  minY: number;
  maxY: number;
  widthMm: number;
  heightMm: number;
}

export interface CompactTracedSatinResult {
  svg: string;
  originalPaths: number;
  retainedPaths: number;
  applied: boolean;
}

const TRACE_GROUP = /(<g\b[^>]*\bid=["']engraving-paths["'][^>]*>)([\s\S]*?)(<\/g>)/i;
const PATH_TAG = /<path\b[^>]*\/?\s*>/gi;
const PATH_DATA = /\bd\s*=\s*(["'])(.*?)\1/i;

function distanceToSegment(point: Point, start: Point, end: Point, scaleX: number, scaleY: number) {
  const dx = (end.x - start.x) * scaleX;
  const dy = (end.y - start.y) * scaleY;
  const px = (point.x - start.x) * scaleX;
  const py = (point.y - start.y) * scaleY;
  const t = dx * dx + dy * dy > 0
    ? Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)))
    : 0;
  return { distance: Math.hypot(px - t * dx, py - t * dy), t,
    point: { x: start.x + t * (end.x - start.x), y: start.y + t * (end.y - start.y) } };
}

function simplify(points: Point[], toleranceMm: number, scaleX: number, scaleY: number): Point[] {
  if (points.length <= 2) return points.map(point => ({ ...point }));
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const ranges: Array<[number, number]> = [[0, points.length - 1]];
  while (ranges.length) {
    const [first, last] = ranges.pop()!;
    let farthest = -1;
    let largest = toleranceMm;
    for (let index = first + 1; index < last; index++) {
      const distance = distanceToSegment(points[index], points[first], points[last], scaleX, scaleY).distance;
      if (distance > largest) {
        largest = distance;
        farthest = index;
      }
    }
    if (farthest >= 0) {
      keep[farthest] = 1;
      ranges.push([first, farthest], [farthest, last]);
    }
  }
  const simplified = points.filter((_, index) => keep[index]).map(point => ({ ...point }));
  const closed = Math.hypot(points[0].x - points.at(-1)!.x, points[0].y - points.at(-1)!.y) < 0.001;
  return closed && simplified.length < 4 ? points.map(point => ({ ...point })) : simplified;
}

function serialize(subpaths: Point[][]): string {
  const number = (value: number) => Number(value.toFixed(3));
  return subpaths.map(points => points.map((point, index) =>
    `${index === 0 ? 'M' : 'L'}${number(point.x)} ${number(point.y)}`).join(' ')).join(' ');
}

function nearestStructuralSegment(
  point: Point,
  tangent: Point,
  owner: number,
  paths: TracedPath[],
  retained: boolean[],
  minimumTargetSpanMm: number,
  scaleX: number,
  scaleY: number,
  maxDistanceMm = 0.45,
  forwardOnly = false,
) {
  let closest: { distance: number; point: Point } | null = null;
  for (let index = 0; index < paths.length; index++) {
    if (index === owner || !retained[index] || paths[index].spanMm < minimumTargetSpanMm) continue;
    for (const polyline of paths[index].subpaths) for (let segment = 1; segment < polyline.length; segment++) {
      const start = polyline[segment - 1];
      const end = polyline[segment];
      const candidate = distanceToSegment(point, start, end, scaleX, scaleY);
      if (candidate.distance > maxDistanceMm || (closest && candidate.distance >= closest.distance)) continue;
      const tx = tangent.x * scaleX;
      const ty = tangent.y * scaleY;
      const sx = (end.x - start.x) * scaleX;
      const sy = (end.y - start.y) * scaleY;
      const alignment = Math.abs(tx * sx + ty * sy) /
        Math.max(0.000001, Math.hypot(tx, ty) * Math.hypot(sx, sy));
      // Keep nearby parallel rails separate. A join at a segment end is safe.
      if (alignment > 0.87 && candidate.t > 0.05 && candidate.t < 0.95) continue;
      if (forwardOnly && candidate.distance > 0.35) {
        const gx = (candidate.point.x - point.x) * scaleX;
        const gy = (candidate.point.y - point.y) * scaleY;
        const tangentLength = Math.max(0.000001, Math.hypot(tx, ty));
        const along = (gx * tx + gy * ty) / tangentLength;
        const sideways = Math.abs(gx * ty - gy * tx) / tangentLength;
        if (along <= 0 || sideways > 0.25 || along < candidate.distance * 0.8) continue;
      }
      closest = candidate;
    }
  }
  return closest;
}

function suppressRedundantPaths(
  paths: TracedPath[], retained: boolean[], silhouette: boolean[], samples: Point[][],
  scaleX: number, scaleY: number,
) {
  const grid = new Map<string, Point[]>();
  const cell = (point: Point) => [Math.floor(point.x * scaleX / 0.5), Math.floor(point.y * scaleY / 0.5)] as const;
  const key = (x: number, y: number) => `${x},${y}`;
  const hasNearby = (point: Point) => {
    const [cx, cy] = cell(point);
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) {
      for (const other of grid.get(key(x, y)) ?? []) {
        if (Math.hypot((other.x - point.x) * scaleX, (other.y - point.y) * scaleY) <= 0.55) return true;
      }
    }
    return false;
  };
  const order = paths.map((_, index) => index).filter(index => retained[index]).sort((left, right) =>
    Number(silhouette[right]) - Number(silhouette[left]) || paths[right].spanMm - paths[left].spanMm);
  for (const index of order) {
    const points = samples[index];
    const covered = points.filter(hasNearby).length;
    if (!silhouette[index] && points.length >= 4 && covered / points.length >= 0.86) {
      retained[index] = false;
      continue;
    }
    for (const point of points) {
      const [cx, cy] = cell(point);
      const bucket = grid.get(key(cx, cy)) ?? [];
      bucket.push(point);
      grid.set(key(cx, cy), bucket);
    }
  }
}

function joinTouchingPaths(paths: TracedPath[], retained: boolean[], scaleX: number, scaleY: number) {
  interface End { owner: number; side: 0 | 1; outward: Point }
  const atPoint = new Map<string, End[]>();
  paths.forEach((path, owner) => {
    if (!retained[owner] || path.subpaths.length !== 1) return;
    const points = path.subpaths[0];
    if (points.length < 2 || Math.hypot(points[0].x - points.at(-1)!.x, points[0].y - points.at(-1)!.y) < 0.001) return;
    for (const side of [0, 1] as const) {
      const point = side === 0 ? points[0] : points.at(-1)!;
      const neighbor = side === 0 ? points[1] : points.at(-2)!;
      const length = Math.hypot(point.x - neighbor.x, point.y - neighbor.y) || 1;
      const key = `${point.x.toFixed(3)},${point.y.toFixed(3)}`;
      const bucket = atPoint.get(key) ?? [];
      bucket.push({ owner, side, outward: {
        x: (point.x - neighbor.x) / length, y: (point.y - neighbor.y) / length,
      } });
      atPoint.set(key, bucket);
    }
  });
  const matched = new Int32Array(paths.length * 2).fill(-1);
  for (const group of atPoint.values()) {
    const pairs: Array<{ first: End; second: End; score: number }> = [];
    group.forEach((first, firstIndex) => group.forEach((second, secondIndex) => {
      if (secondIndex <= firstIndex || first.owner === second.owner) return;
      pairs.push({ first, second, score: first.outward.x * second.outward.x + first.outward.y * second.outward.y });
    }));
    pairs.sort((left, right) => left.score - right.score);
    for (const { first, second } of pairs) {
      const a = first.owner * 2 + first.side;
      const b = second.owner * 2 + second.side;
      if (matched[a] >= 0 || matched[b] >= 0) continue;
      matched[a] = b;
      matched[b] = a;
    }
  }
  const openEnds = Array.from(atPoint.values()).flat().filter(end => matched[end.owner * 2 + end.side] < 0);
  const nearPairs: Array<{ first: End; second: End; score: number }> = [];
  openEnds.forEach((first, firstIndex) => openEnds.forEach((second, secondIndex) => {
    if (secondIndex <= firstIndex || first.owner === second.owner) return;
    const a = paths[first.owner].subpaths[0][first.side === 0 ? 0 : paths[first.owner].subpaths[0].length - 1];
    const b = paths[second.owner].subpaths[0][second.side === 0 ? 0 : paths[second.owner].subpaths[0].length - 1];
    const dx = (b.x - a.x) * scaleX;
    const dy = (b.y - a.y) * scaleY;
    const distance = Math.hypot(dx, dy);
    if (distance < 0.001 || distance > 0.18) return;
    const opposing = first.outward.x * second.outward.x + first.outward.y * second.outward.y;
    if (opposing > -0.7
      || (first.outward.x * dx + first.outward.y * dy) <= 0
      || (second.outward.x * dx + second.outward.y * dy) >= 0) return;
    nearPairs.push({ first, second, score: distance + (1 + opposing) * 0.2 });
  }));
  nearPairs.sort((left, right) => left.score - right.score);
  for (const { first, second } of nearPairs) {
    const a = first.owner * 2 + first.side;
    const b = second.owner * 2 + second.side;
    if (matched[a] >= 0 || matched[b] >= 0) continue;
    matched[a] = b;
    matched[b] = a;
  }
  const visited = new Uint8Array(paths.length);
  for (let start = 0; start < paths.length; start++) {
    if (!retained[start] || visited[start] || paths[start].subpaths.length !== 1) continue;
    let current = start;
    let forward = matched[start * 2] < 0 || matched[start * 2 + 1] >= 0;
    const chain: Point[] = [];
    const chainOwners: number[] = [];
    while (retained[current] && !visited[current]) {
      visited[current] = 1;
      chainOwners.push(current);
      const points = forward ? paths[current].subpaths[0] : [...paths[current].subpaths[0]].reverse();
      chain.push(...(chain.length && Math.hypot(chain.at(-1)!.x - points[0].x,
        chain.at(-1)!.y - points[0].y) < 0.001 ? points.slice(1) : points));
      const partner = matched[current * 2 + (forward ? 1 : 0)];
      if (partner < 0) break;
      current = Math.floor(partner / 2);
      forward = partner % 2 === 0;
    }
    if (chain.length < 2) continue;
    paths[start].subpaths = [chain];
    for (const owner of chainOwners) if (owner !== start) retained[owner] = false;
  }
}

/**
 * Remove trace fragments smaller than a satin design can show, while retaining
 * long architectural lines and the low horizontal edge often used as a base.
 * Only LaserTrace's generated engraving group is changed; authored SVG and
 * separately added text retain their exact paths.
 */
export function compactTracedSatinSvg(svg: string, designWidthMm: number): CompactTracedSatinResult {
  const unchanged = { svg, originalPaths: 0, retainedPaths: 0, applied: false };
  if (!Number.isFinite(designWidthMm) || designWidthMm > 50 || designWidthMm < 10
    || !/data-source-width\s*=/.test(svg)) return unchanged;
  const group = TRACE_GROUP.exec(svg);
  if (!group || /\btransform\s*=/.test(group[1])) return unchanged;
  const tags = Array.from(group[2].matchAll(PATH_TAG), match => match[0]);
  if (tags.length < 2) return unchanged;
  const geometry = parseSvgGeometry(svg);
  const scaleX = geometry.physicalWidth / geometry.viewBoxWidth;
  const scaleY = geometry.physicalHeight / geometry.viewBoxHeight;
  const paths: TracedPath[] = tags.map(tag => {
    const d = PATH_DATA.exec(tag)?.[2] ?? '';
    const subpaths = d ? flattenPath(d) : [];
    const points = subpaths.flat();
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const widthMm = (maxX - minX) * scaleX;
    const heightMm = (maxY - minY) * scaleY;
    const lengthMm = subpaths.reduce((total, polyline) => total + polyline.slice(1).reduce(
      (length, point, index) => length + Math.hypot(
        (point.x - polyline[index].x) * scaleX,
        (point.y - polyline[index].y) * scaleY,
      ), 0), 0);
    return { tag, subpaths, spanMm: Math.max(widthMm, heightMm), lengthMm,
      minY, maxY, widthMm, heightMm };
  });
  const top = Math.min(...paths.map(path => path.minY));
  const bottom = Math.max(...paths.map(path => path.maxY));
  const samples = paths.map(path => path.subpaths.flatMap(points => points.slice(1).flatMap((end, index) => {
    const start = points[index];
    const distanceMm = Math.hypot((end.x - start.x) * scaleX, (end.y - start.y) * scaleY);
    const parts = Math.max(1, Math.ceil(distanceMm / 0.4));
    return Array.from({ length: parts + 1 }, (_, part) => ({
      x: start.x + (end.x - start.x) * part / parts,
      y: start.y + (end.y - start.y) * part / parts,
    }));
  })));
  const topByX = new Map<number, number>();
  const leftByY = new Map<number, number>();
  const rightByY = new Map<number, number>();
  for (const point of samples.flat()) {
    const xMm = point.x * scaleX;
    const yMm = point.y * scaleY;
    const xBin = Math.round(xMm / 0.5);
    const yBin = Math.round(yMm / 0.5);
    topByX.set(xBin, Math.min(topByX.get(xBin) ?? Infinity, yMm));
    leftByY.set(yBin, Math.min(leftByY.get(yBin) ?? Infinity, xMm));
    rightByY.set(yBin, Math.max(rightByY.get(yBin) ?? -Infinity, xMm));
  }
  const silhouette = samples.map(points => {
    if (points.length < 3) return false;
    const near = points.filter(point => {
      const xMm = point.x * scaleX;
      const yMm = point.y * scaleY;
      const xBin = Math.round(xMm / 0.5);
      const yBin = Math.round(yMm / 0.5);
      return yMm - (topByX.get(xBin) ?? yMm) <= 0.7
        || xMm - (leftByY.get(yBin) ?? xMm) <= 0.5
        || (rightByY.get(yBin) ?? xMm) - xMm <= 0.5;
    }).length;
    return near >= 3 && near / points.length >= 0.12;
  });
  const baseRows = new Map<number, { lengthMm: number; minX: number; maxX: number; weightedY: number; owner: number }>();
  paths.forEach((path, owner) => path.subpaths.forEach(points => {
    for (let index = 1; index < points.length; index++) {
      const first = points[index - 1];
      const last = points[index];
      const dxMm = Math.abs(last.x - first.x) * scaleX;
      const dyMm = Math.abs(last.y - first.y) * scaleY;
      const middleY = (first.y + last.y) / 2;
      if (dxMm < 0.08 || dyMm > 0.12 || (bottom - middleY) * scaleY > 1.2) continue;
      const row = Math.round(middleY * scaleY / 0.2);
      const value = baseRows.get(row) ?? {
        lengthMm: 0, minX: Infinity, maxX: -Infinity, weightedY: 0, owner,
      };
      value.lengthMm += dxMm;
      value.minX = Math.min(value.minX, first.x, last.x);
      value.maxX = Math.max(value.maxX, first.x, last.x);
      value.weightedY += middleY * dxMm;
      baseRows.set(row, value);
    }
  }));
  const bestBase = Array.from(baseRows.values()).sort((left, right) => right.lengthMm - left.lengthMm)[0];
  const baseline = bestBase && bestBase.lengthMm >= designWidthMm * 0.55
    && (bestBase.maxX - bestBase.minX) * scaleX >= designWidthMm * 0.6
    ? { x1: bestBase.minX, x2: bestBase.maxX,
      y: bestBase.weightedY / bestBase.lengthMm, tag: paths[bestBase.owner].tag }
    : null;
  // Sparse drawings can keep shorter window and trim lines at small sizes;
  // dense traces need a stronger cutoff to avoid packing stitches together.
  const tallFacade = geometry.physicalHeight / geometry.physicalWidth > 1.4;
  const detailFactor = paths.length < 150 || tallFacade ? 0.35 : 0.5;
  const thresholdMm = Math.min(7.5, 2 + Math.max(0, 50 - designWidthMm) * detailFactor);
  const outlineThresholdMm = Math.min(4.2, 1.5 + Math.max(0, 50 - designWidthMm) * 0.09);
  const retained = paths.map((path, index) => path.spanMm >= thresholdMm || (
    silhouette[index] && path.spanMm >= outlineThresholdMm
  ) || (
    // Spires and finials are narrow, but define the building silhouette.
    path.maxY <= top + (bottom - top) * 0.12 && path.spanMm >= 0.7
  ) || (
    path.maxY <= top + (bottom - top) * 0.35 && path.spanMm >= 1.4
  ) || (
    // Short cornices connect the stepped upper facade between long walls.
    path.maxY <= top + (bottom - top) * 0.7
    && path.widthMm >= 1.5 && path.heightMm <= 0.4
  ) || (
    path.maxY >= bottom - 0.8 / scaleY
    && path.minY >= bottom - 1.5 / scaleY
    && path.widthMm >= 0.55
    && path.heightMm <= 0.5
  ) || (
    // Door arches and entry supports are part of the building's lower frame.
    path.minY >= top + (bottom - top) * 0.65
    && path.spanMm >= Math.max(2.4, thresholdMm * 0.45)
    && path.widthMm >= 0.8 && path.heightMm >= 1.8
  ));
  // Tall facades often contain narrow windows whose curved cap and straight
  // side are separate trace paths. Keep the pair when the cap meets a wall.
  if (tallFacade) paths.forEach((cap, index) => {
    if (retained[index] || cap.widthMm < 0.7 || cap.widthMm > 4
      || cap.heightMm < 0.35 || cap.heightMm > 2
      || cap.minY < top + (bottom - top) * 0.3
      || cap.maxY > top + (bottom - top) * 0.93
      || cap.subpaths.length !== 1 || cap.subpaths[0].length < 2) return;
    const points = cap.subpaths[0];
    const ends = [points[0], points.at(-1)!];
    const touchesFrame = ends.some((point, side) => nearestStructuralSegment(point,
      side === 0 ? { x: points[1].x - point.x, y: points[1].y - point.y }
        : { x: point.x - points.at(-2)!.x, y: point.y - points.at(-2)!.y },
      index, paths, retained, thresholdMm, scaleX, scaleY, 0.3));
    if (!touchesFrame) return;
    retained[index] = true;
    paths.forEach((vertical, verticalIndex) => {
      if (vertical.widthMm > 0.35 || vertical.heightMm < 2.5 || vertical.heightMm > 9) return;
      const verticalEnds = vertical.subpaths.flatMap(line => line.length >= 2 ? [line[0], line.at(-1)!] : []);
      if (ends.some(a => verticalEnds.some(b => Math.hypot((a.x - b.x) * scaleX, (a.y - b.y) * scaleY) <= 0.3))) {
        retained[verticalIndex] = true;
      }
    });
  });
  if (baseline) paths.forEach((path, index) => {
    if (path.heightMm <= 0.4 && Math.abs((path.minY + path.maxY) / 2 - baseline.y) * scaleY <= 0.35) {
      retained[index] = false;
    }
  });
  paths.forEach((path, index) => {
    if (retained[index] || path.maxY > top + (bottom - top) * 0.7
      || path.widthMm < 0.6 || path.heightMm > 0.4) return;
    const points = path.subpaths.length === 1 ? path.subpaths[0] : [];
    if (points.length < 2) return;
    const first = points[0];
    const last = points.at(-1)!;
    const touchesFrame = nearestStructuralSegment(first,
      { x: points[1].x - first.x, y: points[1].y - first.y }, index,
      paths, retained, thresholdMm, scaleX, scaleY)
      || nearestStructuralSegment(last,
        { x: last.x - points.at(-2)!.x, y: last.y - points.at(-2)!.y }, index,
        paths, retained, thresholdMm, scaleX, scaleY);
    if (touchesFrame) retained[index] = true;
  });
  // Short straight pieces can bridge two long traced lines at a cornice or
  // tower wall. Retain them when both ends touch the kept structure.
  paths.forEach((path, index) => {
    if (retained[index] || path.spanMm < 0.6 || path.lengthMm > path.spanMm * 1.25) return;
    const points = path.subpaths.length === 1 ? path.subpaths[0] : [];
    if (points.length < 2) return;
    const first = points[0];
    const last = points.at(-1)!;
    const firstTarget = nearestStructuralSegment(first, { x: points[1].x - first.x, y: points[1].y - first.y }, index,
      paths, retained, thresholdMm, scaleX, scaleY);
    const lastTarget = nearestStructuralSegment(last, { x: last.x - points.at(-2)!.x, y: last.y - points.at(-2)!.y }, index,
      paths, retained, thresholdMm, scaleX, scaleY);
    if (firstTarget && lastTarget) retained[index] = true;
  });
  suppressRedundantPaths(paths, retained, silhouette, samples, scaleX, scaleY);
  const retainedCount = retained.filter(Boolean).length + (baseline ? 1 : 0);
  if (retainedCount < 2) return unchanged;
  const toleranceMm = Math.min(0.28, 0.08 + Math.max(0, 50 - designWidthMm) * 0.008);
  paths.forEach((path, index) => {
    if (retained[index]) path.subpaths = path.subpaths.map(polyline => simplify(polyline, toleranceMm, scaleX, scaleY));
  });
  if (baseline) paths.forEach((path, index) => {
    if (!retained[index] || path.widthMm < 1.5) return;
    for (const points of path.subpaths) {
      if (points.length < 2 || Math.hypot(points[0].x - points.at(-1)!.x, points[0].y - points.at(-1)!.y) < 0.001) continue;
      for (const end of [0, points.length - 1]) {
        const point = points[end];
        const neighbor = points[end === 0 ? 1 : points.length - 2];
        const gapMm = (baseline.y - point.y) * scaleY;
        const dxMm = (point.x - neighbor.x) * scaleX;
        const dyMm = (point.y - neighbor.y) * scaleY;
        if (gapMm < 0.3 || gapMm > 4 || dyMm <= Math.abs(dxMm) * 2
          || point.x < baseline.x1 || point.x > baseline.x2) continue;
        points[end] = { x: point.x, y: baseline.y };
      }
    }
  });
  paths.forEach((path, index) => {
    if (!retained[index] || path.spanMm < thresholdMm) return;
    for (const points of path.subpaths) {
      if (points.length < 2) continue;
      if (Math.hypot(points[0].x - points.at(-1)!.x, points[0].y - points.at(-1)!.y) < 0.001) continue;
      for (const end of [0, points.length - 1]) {
        const point = points[end];
        const neighbor = points[end === 0 ? 1 : points.length - 2];
        const outwardX = (point.x - neighbor.x) * scaleX;
        const outwardY = (point.y - neighbor.y) * scaleY;
        const straightAxis = Math.min(Math.abs(outwardX), Math.abs(outwardY))
          <= Math.max(Math.abs(outwardX), Math.abs(outwardY)) * 0.18;
        const target = nearestStructuralSegment(point,
          { x: point.x - neighbor.x, y: point.y - neighbor.y }, index,
          paths, retained, Math.max(3, thresholdMm * 1.4), scaleX, scaleY, 0.9, straightAxis);
        if (!target || target.distance <= 0.03) continue;
        const gapX = (target.point.x - point.x) * scaleX;
        const gapY = (target.point.y - point.y) * scaleY;
        const outwardLength = Math.hypot(outwardX, outwardY);
        const along = (gapX * outwardX + gapY * outwardY) / Math.max(0.000001, outwardLength);
        const sideways = Math.abs(gapX * outwardY - gapY * outwardX)
          / Math.max(0.000001, outwardLength);
        // A nearby edge may be closer than the continuation of this line.
        // Only bridge a trace gap in the endpoint's travel direction; short
        // pixel-alignment errors are allowed in any direction.
        if (!straightAxis || target.distance <= 0.35 || (along > 0 && sideways <= 0.25
          && along >= target.distance * 0.8)) points[end] = target.point;
      }
    }
  });
  joinTouchingPaths(paths, retained, scaleX, scaleY);
  let pathIndex = 0;
  const body = group[2].replace(PATH_TAG, tag => {
    const index = pathIndex++;
    if (!retained[index]) return '';
    const d = serialize(paths[index].subpaths);
    return d ? tag.replace(PATH_DATA, (_match, quote: string) => `d=${quote}${d}${quote}`) : tag;
  }) + (baseline
    ? `\n    ${baseline.tag.replace(PATH_DATA, (_match, quote: string) =>
      `d=${quote}M${Number(baseline.x1.toFixed(3))} ${Number(baseline.y.toFixed(3))} L${Number(baseline.x2.toFixed(3))} ${Number(baseline.y.toFixed(3))}${quote}`)}\n`
    : '');
  const updated = svg.slice(0, group.index) + group[1] + body + group[3]
    + svg.slice(group.index + group[0].length);
  return { svg: updated, originalPaths: paths.length,
    retainedPaths: retained.filter(Boolean).length + (baseline ? 1 : 0), applied: true };
}
