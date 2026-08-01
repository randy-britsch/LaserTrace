import type { Point } from '../svg-path';

// Clean-room adaptation of Ink/Stitch Auto-Route Running Stitch's graph strategy.
// Routes may traverse and retrace source edges, but never connect separate components.

interface RawSegment {
  start: Point;
  end: Point;
  splits: Array<{ position: number; point: Point }>;
}

interface GraphNode {
  point: Point;
  edges: number[];
}

interface GraphEdge {
  start: number;
  end: number;
}

const POSITION_PRECISION = 100000;
const INTERSECTION_CELL_SIZE = 4;

function pointKey(point: Point): string {
  return `${Math.round(point.x * POSITION_PRECISION)},${Math.round(point.y * POSITION_PRECISION)}`;
}

function segmentIntersection(
  first: RawSegment,
  second: RawSegment,
): { firstPosition: number; secondPosition: number; point: Point } | null {
  const firstDx = first.end.x - first.start.x;
  const firstDy = first.end.y - first.start.y;
  const secondDx = second.end.x - second.start.x;
  const secondDy = second.end.y - second.start.y;
  const denominator = firstDx * secondDy - firstDy * secondDx;
  if (Math.abs(denominator) < 1e-9) return null;

  const offsetX = second.start.x - first.start.x;
  const offsetY = second.start.y - first.start.y;
  const firstPosition = (offsetX * secondDy - offsetY * secondDx) / denominator;
  const secondPosition = (offsetX * firstDy - offsetY * firstDx) / denominator;
  const tolerance = 1e-7;
  if (
    firstPosition < -tolerance
    || firstPosition > 1 + tolerance
    || secondPosition < -tolerance
    || secondPosition > 1 + tolerance
  ) {
    return null;
  }

  const boundedFirst = Math.max(0, Math.min(1, firstPosition));
  return {
    firstPosition: boundedFirst,
    secondPosition: Math.max(0, Math.min(1, secondPosition)),
    point: {
      x: first.start.x + firstDx * boundedFirst,
      y: first.start.y + firstDy * boundedFirst,
    },
  };
}

function addIntersectionSplits(segments: RawSegment[]): void {
  const buckets = new Map<string, number[]>();
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    const minCellX = Math.floor(Math.min(segment.start.x, segment.end.x) / INTERSECTION_CELL_SIZE);
    const maxCellX = Math.floor(Math.max(segment.start.x, segment.end.x) / INTERSECTION_CELL_SIZE);
    const minCellY = Math.floor(Math.min(segment.start.y, segment.end.y) / INTERSECTION_CELL_SIZE);
    const maxCellY = Math.floor(Math.max(segment.start.y, segment.end.y) / INTERSECTION_CELL_SIZE);
    for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
      for (let cellY = minCellY; cellY <= maxCellY; cellY++) {
        const key = `${cellX}:${cellY}`;
        const bucket = buckets.get(key) ?? [];
        bucket.push(index);
        buckets.set(key, bucket);
      }
    }
  }

  const checkedPairs = new Set<string>();
  for (const bucket of buckets.values()) {
    for (let left = 0; left < bucket.length; left++) {
      for (let right = left + 1; right < bucket.length; right++) {
        const firstIndex = Math.min(bucket[left], bucket[right]);
        const secondIndex = Math.max(bucket[left], bucket[right]);
        const pairKey = `${firstIndex}:${secondIndex}`;
        if (checkedPairs.has(pairKey)) continue;
        checkedPairs.add(pairKey);
        const intersection = segmentIntersection(segments[firstIndex], segments[secondIndex]);
        if (!intersection) continue;
        segments[firstIndex].splits.push({ position: intersection.firstPosition, point: intersection.point });
        segments[secondIndex].splits.push({ position: intersection.secondPosition, point: intersection.point });
      }
    }
  }
}

function buildGraph(polylines: Point[][]): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const segments: RawSegment[] = [];
  for (const polyline of polylines) {
    for (let index = 1; index < polyline.length; index++) {
      const start = polyline[index - 1];
      const end = polyline[index];
      if (!Number.isFinite(start.x) || !Number.isFinite(start.y)) continue;
      if (!Number.isFinite(end.x) || !Number.isFinite(end.y)) continue;
      if (pointKey(start) === pointKey(end)) continue;
      segments.push({
        start,
        end,
        splits: [
          { position: 0, point: start },
          { position: 1, point: end },
        ],
      });
    }
  }
  addIntersectionSplits(segments);

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const nodeByPosition = new Map<string, number>();
  const edgeKeys = new Set<string>();
  const getNode = (point: Point): number => {
    const key = pointKey(point);
    const existing = nodeByPosition.get(key);
    if (existing !== undefined) return existing;
    const node = nodes.length;
    nodes.push({ point: { ...point }, edges: [] });
    nodeByPosition.set(key, node);
    return node;
  };

  for (const segment of segments) {
    const splits = segment.splits
      .sort((left, right) => left.position - right.position)
      .filter((split, index, all) => index === 0 || pointKey(split.point) !== pointKey(all[index - 1].point));
    for (let index = 1; index < splits.length; index++) {
      const start = getNode(splits[index - 1].point);
      const end = getNode(splits[index].point);
      if (start === end) continue;
      const key = start < end ? `${start}:${end}` : `${end}:${start}`;
      if (edgeKeys.has(key)) continue;
      edgeKeys.add(key);
      const edge = edges.length;
      edges.push({ start, end });
      nodes[start].edges.push(edge);
      nodes[end].edges.push(edge);
    }
  }

  return { nodes, edges };
}

function connectedComponents(nodes: GraphNode[], edges: GraphEdge[]): number[][] {
  const components: number[][] = [];
  const visited = new Set<number>();
  for (let seed = 0; seed < nodes.length; seed++) {
    if (visited.has(seed)) continue;
    const component: number[] = [];
    const stack = [seed];
    visited.add(seed);
    while (stack.length > 0) {
      const node = stack.pop()!;
      component.push(node);
      for (const edgeIndex of nodes[node].edges) {
        const edge = edges[edgeIndex];
        const neighbor = edge.start === node ? edge.end : edge.start;
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);
        stack.push(neighbor);
      }
    }
    components.push(component);
  }
  return components;
}

function componentEdges(component: number[], nodes: GraphNode[]): Set<number> {
  const result = new Set<number>();
  for (const node of component) {
    for (const edge of nodes[node].edges) result.add(edge);
  }
  return result;
}

function otherNode(edge: GraphEdge, node: number): number {
  return edge.start === node ? edge.end : edge.start;
}

function eulerRoute(
  nodes: GraphNode[],
  edges: GraphEdge[],
  component: number[],
  start: number,
): number[] {
  const remaining = componentEdges(component, nodes);
  const stack = [start];
  const route: number[] = [];
  while (stack.length > 0) {
    const node = stack[stack.length - 1];
    const edgeIndex = nodes[node].edges.find(edge => remaining.has(edge));
    if (edgeIndex === undefined) {
      route.push(stack.pop()!);
    } else {
      remaining.delete(edgeIndex);
      stack.push(otherNode(edges[edgeIndex], node));
    }
  }
  return route.reverse();
}

function shortestPathEdges(
  nodes: GraphNode[],
  edges: GraphEdge[],
  component: Set<number>,
  start: number,
  end: number,
): number[] {
  const queue = [start];
  const previousNode = new Map<number, number>([[start, -1]]);
  const previousEdge = new Map<number, number>();
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const node = queue[cursor];
    if (node === end) break;
    for (const edgeIndex of nodes[node].edges) {
      const neighbor = otherNode(edges[edgeIndex], node);
      if (!component.has(neighbor) || previousNode.has(neighbor)) continue;
      previousNode.set(neighbor, node);
      previousEdge.set(neighbor, edgeIndex);
      queue.push(neighbor);
    }
  }

  const path: number[] = [];
  let node = end;
  while (node !== start) {
    const edge = previousEdge.get(node);
    const previous = previousNode.get(node);
    if (edge === undefined || previous === undefined) return [];
    path.push(edge);
    node = previous;
  }
  return path.reverse();
}

function branchedRoute(
  nodes: GraphNode[],
  edges: GraphEdge[],
  component: number[],
  start: number,
  end: number,
): number[] {
  const backbone = shortestPathEdges(nodes, edges, new Set(component), start, end);
  const remaining = componentEdges(component, nodes);
  for (const edge of backbone) remaining.delete(edge);
  const route = [start];

  const appendBranches = (root: number): void => {
    const stack: Array<{ node: number; parent?: number }> = [{ node: root }];
    while (stack.length > 0) {
      const current = stack[stack.length - 1];
      const edgeIndex = nodes[current.node].edges.find(edge => remaining.has(edge));
      if (edgeIndex === undefined) {
        stack.pop();
        if (current.parent !== undefined) route.push(current.parent);
        continue;
      }
      remaining.delete(edgeIndex);
      const neighbor = otherNode(edges[edgeIndex], current.node);
      route.push(neighbor);
      stack.push({ node: neighbor, parent: current.node });
    }
  };

  let current = start;
  appendBranches(current);
  for (const edgeIndex of backbone) {
    current = otherNode(edges[edgeIndex], current);
    route.push(current);
    appendBranches(current);
  }
  return route;
}

function routeComponent(nodes: GraphNode[], edges: GraphEdge[], component: number[]): Point[] {
  const ordered = [...component].sort((left, right) => {
    const a = nodes[left].point;
    const b = nodes[right].point;
    return a.x - b.x || a.y - b.y;
  });
  const odd = ordered.filter(node => nodes[node].edges.length % 2 === 1);
  const route = odd.length <= 2
    ? eulerRoute(nodes, edges, component, odd[0] ?? ordered[0])
    : branchedRoute(nodes, edges, component, ordered[0], ordered[ordered.length - 1]);
  return route.map(node => ({ ...nodes[node].point }));
}

export function autorouteRunningStitchPolylines(polylines: Point[][]): Point[][] {
  const graph = buildGraph(polylines);
  if (graph.edges.length === 0) return [];
  return connectedComponents(graph.nodes, graph.edges)
    .map(component => routeComponent(graph.nodes, graph.edges, component))
    .filter(polyline => polyline.length >= 2);
}