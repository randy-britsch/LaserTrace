import type { Point } from '../svg-path';

function pointInsideContour(point: Point, contour: readonly Point[]): boolean {
  let inside = false;
  for (let index = 0, previous = contour.length - 1; index < contour.length; previous = index++) {
    const a = contour[index];
    const b = contour[previous];
    if ((a.y > point.y) !== (b.y > point.y)
      && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function insideEvenOdd(point: Point, contours: readonly (readonly Point[])[]): boolean {
  return contours.reduce((inside, contour) => inside !== pointInsideContour(point, contour), false);
}

export function distanceToContour(point: Point, contour: readonly Point[]): number {
  let nearest = Infinity;
  for (let index = 0; index < contour.length; index++) {
    const a = contour[index];
    const b = contour[(index + 1) % contour.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared > 0
      ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared)) : 0;
    nearest = Math.min(nearest, Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy));
  }
  return nearest;
}

interface RoutingGrid {
  columns: number;
  rows: number;
  points: (Point | null)[];
}

const routingGrids = new WeakMap<object, RoutingGrid>();

/** Require the entire travel line to stay in fill, except for pull-compensated row endpoints. */
export function segmentWithinFill(
  from: Point,
  to: Point,
  contours: readonly (readonly Point[])[],
  endpointAllowance = 0,
): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length <= 1e-8) return true;
  if (!contours[0] || contours[0].length < 3 || contours.slice(1).some(contour =>
    contour.length >= 3 && !pointInsideContour(contour[0], contours[0]))) return false;
  const crossings = [0, 1];
  for (const contour of contours) {
    if (contour.length < 3) continue;
    for (let index = 0; index < contour.length; index++) {
      const a = contour[index];
      const b = contour[(index + 1) % contour.length];
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const ax = a.x - from.x;
      const ay = a.y - from.y;
      const denominator = dx * ey - dy * ex;
      if (Math.abs(denominator) < 1e-9) {
        // A route along a contour is too close to an exposed edge to certify.
        if (Math.abs(ax * dy - ay * dx) < 1e-9) {
          const t0 = (ax * dx + ay * dy) / (length * length);
          const t1 = ((b.x - from.x) * dx + (b.y - from.y) * dy) / (length * length);
          const overlap = Math.min(1, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1));
          if (overlap * length > 0.05) return false;
        }
        continue;
      }
      const t = (ax * ey - ay * ex) / denominator;
      const u = (ax * dy - ay * dx) / denominator;
      if (t > 1e-8 && t < 1 - 1e-8 && u >= -1e-8 && u <= 1 + 1e-8) crossings.push(t);
    }
  }
  crossings.sort((a, b) => a - b);
  let hasInterior = false;
  for (let index = 1; index < crossings.length; index++) {
    const start = crossings[index - 1];
    const end = crossings[index];
    if (end - start <= 1e-8) continue;
    const middle = (start + end) / 2;
    if (insideEvenOdd({ x: from.x + dx * middle, y: from.y + dy * middle }, contours)) {
      hasInterior = true;
      continue;
    }
    const midpoint = { x: from.x + dx * middle, y: from.y + dy * middle };
    // A pull-compensated row can sit just beyond the outer contour. Do not
    // extend that tolerance into an interior counter or other open area.
    if (!pointInsideContour(midpoint, contours[0]) && endpointAllowance > 0) {
      const sampleCount = Math.ceil((end - start) * length / 0.05);
      const allowedDistance = Math.max(0, endpointAllowance - 0.025);
      let nearBoundary = true;
      for (let sample = 0; sample <= sampleCount; sample++) {
        const t = start + (end - start) * sample / Math.max(1, sampleCount);
        if (distanceToContour({ x: from.x + dx * t, y: from.y + dy * t }, contours[0]) > allowedDistance) {
          nearBoundary = false;
          break;
        }
      }
      if (nearBoundary) continue;
    }
    return false;
  }
  return hasInterior;
}

/** Find a short sewn path through one filled object when a straight chord crosses a counter. */
export function routeWithinFill(
  from: Point,
  to: Point,
  contours: readonly (readonly Point[])[],
  endpointAllowance = 0,
  maxLength = 40,
): Point[] | null {
  if (Math.hypot(to.x - from.x, to.y - from.y) > maxLength) return null;
  if (segmentWithinFill(from, to, contours, endpointAllowance)) return [from, to];
  const outer = contours[0];
  if (!outer || outer.length < 3) return null;
  let routingGrid = routingGrids.get(contours);
  if (!routingGrid) {
    const minX = Math.min(...outer.map(point => point.x));
    const maxX = Math.max(...outer.map(point => point.x));
    const minY = Math.min(...outer.map(point => point.y));
    const maxY = Math.max(...outer.map(point => point.y));
    const step = Math.max(0.75, Math.sqrt((maxX - minX) * (maxY - minY) / 1500));
    const columns = Math.max(1, Math.ceil((maxX - minX) / step));
    const rows = Math.max(1, Math.ceil((maxY - minY) / step));
    const points: (Point | null)[] = Array(columns * rows).fill(null);
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const point = { x: minX + (column + 0.5) * step, y: minY + (row + 0.5) * step };
        if (insideEvenOdd(point, contours) && distanceToContour(point, outer) >= 0.08) {
          points[row * columns + column] = point;
        }
      }
    }
    routingGrid = { columns, rows, points };
    routingGrids.set(contours, routingGrid);
  }
  const { columns, rows, points: grid } = routingGrid;
  const startIndex = grid.length;
  const endIndex = startIndex + 1;
  const score = Array<number>(endIndex + 1).fill(Infinity);
  const previous = Array<number>(endIndex + 1).fill(-1);
  const visited = Array<boolean>(endIndex + 1).fill(false);
  const heap: { index: number; priority: number }[] = [];
  const push = (index: number, priority: number) => {
    let child = heap.length;
    heap.push({ index, priority });
    while (child > 0) {
      const parent = Math.floor((child - 1) / 2);
      if (heap[parent].priority <= priority) break;
      heap[child] = heap[parent];
      child = parent;
    }
    heap[child] = { index, priority };
  };
  const pop = (): { index: number; priority: number } | undefined => {
    if (heap.length === 0) return undefined;
    const first = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      let parent = 0;
      while (parent * 2 + 1 < heap.length) {
        let child = parent * 2 + 1;
        if (child + 1 < heap.length && heap[child + 1].priority < heap[child].priority) child++;
        if (last.priority <= heap[child].priority) break;
        heap[parent] = heap[child];
        parent = child;
      }
      heap[parent] = last;
    }
    return first;
  };
  const pointAt = (index: number) => index === startIndex ? from
    : index === endIndex ? to : grid[index]!;
  const relax = (current: number, next: number) => {
    if (visited[next]) return;
    const a = pointAt(current);
    const b = pointAt(next);
    const length = Math.hypot(a.x - b.x, a.y - b.y);
    const distance = score[current] + length;
    if (distance >= score[next] || distance > maxLength) return;
    if (!segmentWithinFill(a, b, contours, endpointAllowance)) return;
    score[next] = distance;
    previous[next] = current;
    push(next, distance + Math.hypot(b.x - to.x, b.y - to.y));
  };
  score[startIndex] = 0;
  push(startIndex, Math.hypot(from.x - to.x, from.y - to.y));
  while (heap.length > 0) {
    const current = pop()!.index;
    if (visited[current]) continue;
    visited[current] = true;
    if (current === endIndex) break;
    if (current === startIndex) {
      for (let index = 0; index < grid.length; index++) {
        const point = grid[index];
        if (point && Math.hypot(point.x - from.x, point.y - from.y) <= 3) relax(current, index);
      }
      continue;
    }
    const row = Math.floor(current / columns);
    const column = current % columns;
    for (const dr of [-1, 0, 1]) for (const dc of [-1, 0, 1]) {
      if (dr === 0 && dc === 0) continue;
      const nr = row + dr;
      const nc = column + dc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= columns) continue;
      const next = nr * columns + nc;
      if (grid[next]) relax(current, next);
    }
    if (Math.hypot(pointAt(current).x - to.x, pointAt(current).y - to.y) <= 3) {
      relax(current, endIndex);
    }
  }
  if (!Number.isFinite(score[endIndex])) return null;
  const route: Point[] = [];
  for (let index = endIndex; index >= 0; index = previous[index]) {
    route.push(pointAt(index));
    if (index === startIndex) break;
  }
  route.reverse();
  return route[0] === from ? route : null;
}
