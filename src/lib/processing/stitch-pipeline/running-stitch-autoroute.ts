import type { Point } from '../svg-path';

// Independently implemented graph routing; experimental component links may add sewn travel.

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
const MAX_COMPONENT_PAIR_CHECKS = 20_000_000;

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

function addCollinearSplits(first: RawSegment, second: RawSegment): void {
  const dx = first.end.x - first.start.x;
  const dy = first.end.y - first.start.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return;
  for (const point of [second.start, second.end]) {
    if (Math.abs(dx * (point.y - first.start.y) - dy * (point.x - first.start.x)) > 1e-7 * length) return;
  }
  const addEndpoints = (source: RawSegment, target: RawSegment) => {
    const tx = target.end.x - target.start.x;
    const ty = target.end.y - target.start.y;
    const squaredLength = tx * tx + ty * ty;
    if (squaredLength === 0) return;
    for (const point of [source.start, source.end]) {
      const position = ((point.x - target.start.x) * tx + (point.y - target.start.y) * ty) / squaredLength;
      if (position >= 0 && position <= 1) target.splits.push({ position, point });
    }
  };
  addEndpoints(first, second);
  addEndpoints(second, first);
}

function addIntersectionSplits(segments: RawSegment[], splitCollinear: boolean): void {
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
        if (!intersection) {
          if (splitCollinear) addCollinearSplits(segments[firstIndex], segments[secondIndex]);
          continue;
        }
        segments[firstIndex].splits.push({ position: intersection.firstPosition, point: intersection.point });
        segments[secondIndex].splits.push({ position: intersection.secondPosition, point: intersection.point });
      }
    }
  }
}

function buildGraph(polylines: Point[][], splitCollinear: boolean): { nodes: GraphNode[]; edges: GraphEdge[] } {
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
  addIntersectionSplits(segments, splitCollinear);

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

interface QueueEntry {
  node: number;
  distance: number;
}

function pushQueue(queue: QueueEntry[], entry: QueueEntry): void {
  queue.push(entry);
  let index = queue.length - 1;
  while (index > 0) {
    const parent = Math.floor((index - 1) / 2);
    if (queue[parent].distance <= queue[index].distance) break;
    [queue[index], queue[parent]] = [queue[parent], queue[index]];
    index = parent;
  }
}

function popQueue(queue: QueueEntry[]): QueueEntry {
  const first = queue[0];
  const last = queue.pop()!;
  if (queue.length) {
    queue[0] = last;
    let index = 0;
    for (;;) {
      const left = index * 2 + 1;
      const right = left + 1;
      let smallest = index;
      if (left < queue.length && queue[left].distance < queue[smallest].distance) smallest = left;
      if (right < queue.length && queue[right].distance < queue[smallest].distance) smallest = right;
      if (smallest === index) break;
      [queue[index], queue[smallest]] = [queue[smallest], queue[index]];
      index = smallest;
    }
  }
  return first;
}

function weightedSearch(
  nodes: GraphNode[], edges: GraphEdge[], start: number, targets?: Set<number>,
): { node: number; path: number[] } {
  const distances = new Map<number, number>([[start, 0]]);
  const previous = new Map<number, { node: number; edge: number }>();
  const queue: QueueEntry[] = [{ node: start, distance: 0 }];
  let destination = start;
  let found = false;
  while (queue.length) {
    const current = popQueue(queue);
    if (current.distance !== distances.get(current.node)) continue;
    if (targets?.has(current.node) && current.node !== start) {
      destination = current.node;
      found = true;
      break;
    }
    if (!targets && current.distance > distances.get(destination)!) destination = current.node;
    for (const edge of nodes[current.node].edges) {
      const node = otherNode(edges[edge], current.node);
      const a = nodes[current.node].point;
      const b = nodes[node].point;
      const distance = current.distance + Math.hypot(a.x - b.x, a.y - b.y);
      if (distance >= (distances.get(node) ?? Infinity)) continue;
      distances.set(node, distance);
      previous.set(node, { node: current.node, edge });
      pushQueue(queue, { node, distance });
    }
  }
  if (targets && !found) throw new Error('Unable to connect odd nodes in a running-stitch component.');
  const path: number[] = [];
  let cursor = destination;
  while (cursor !== start) {
    const step = previous.get(cursor);
    if (!step) throw new Error('Unable to reconstruct a running-stitch path.');
    path.push(step.edge);
    cursor = step.node;
  }
  return { node: destination, path: path.reverse() };
}

function cycleAwareRoute(nodes: GraphNode[], edges: GraphEdge[], component: number[], odd: number[]): number[] {
  const oddSet = new Set(odd);
  const extreme = weightedSearch(nodes, edges, odd[0]).node;
  const start = oddSet.has(extreme) ? extreme : weightedSearch(nodes, edges, extreme, oddSet).node;
  const remaining = new Set(odd);
  const duplicates: number[] = [];
  remaining.delete(start);
  // Greedy shortest-path pairing is a heuristic, not a minimum-weight matching.
  while (remaining.size > 1) {
    const source = remaining.values().next().value;
    if (source === undefined) throw new Error('Unable to select an odd running-stitch node.');
    remaining.delete(source);
    const match = weightedSearch(nodes, edges, source, remaining);
    remaining.delete(match.node);
    duplicates.push(...match.path);
  }

  const adjacency = new Map<number, Array<{ neighbor: number; id: number }>>();
  for (const node of component) adjacency.set(node, []);
  const occurrences = [...componentEdges(component, nodes), ...duplicates];
  for (let id = 0; id < occurrences.length; id++) {
    const edge = edges[occurrences[id]];
    adjacency.get(edge.start)!.push({ neighbor: edge.end, id });
    adjacency.get(edge.end)!.push({ neighbor: edge.start, id });
  }
  const used = new Set<number>();
  const stack = [start];
  const route: number[] = [];
  while (stack.length) {
    const node = stack[stack.length - 1];
    const adjacent = adjacency.get(node)!;
    while (adjacent.length && used.has(adjacent[adjacent.length - 1].id)) adjacent.pop();
    if (!adjacent.length) {
      route.push(stack.pop()!);
    } else {
      const step = adjacent.pop()!;
      used.add(step.id);
      stack.push(step.neighbor);
    }
  }
  if (used.size !== occurrences.length) throw new Error('Incomplete running-stitch graph traversal.');
  return route.reverse();
}

export interface RunningStitchRoutingOptions {
  strategy?: 'legacy' | 'experimental-cycle-aware' | 'experimental-limited-retrace';
  experimentalComponentRouting?: { maxSewnGapMm: number };
}

function routeComponentNodes(nodes: GraphNode[], edges: GraphEdge[], component: number[], options: RunningStitchRoutingOptions): number[] {
  const ordered = [...component].sort((left, right) => {
    const a = nodes[left].point;
    const b = nodes[right].point;
    return a.x - b.x || a.y - b.y;
  });
  const odd = ordered.filter(node => nodes[node].edges.length % 2 === 1);
  return odd.length <= 2
    ? eulerRoute(nodes, edges, component, odd[0] ?? ordered[0])
    : options.strategy === 'experimental-cycle-aware'
      ? cycleAwareRoute(nodes, edges, component, odd)
    : branchedRoute(nodes, edges, component, ordered[0], ordered[ordered.length - 1]);
}

function connectComponents(
  nodes: GraphNode[],
  edges: GraphEdge[],
  components: number[][],
  maxSewnGapMm: number,
): void {
  const componentEdgeLists = components.map(component => [...componentEdges(component, nodes)]);
  const pairChecks = nodes.length * edges.length - components.reduce(
    (sum, component, index) => sum + component.length * componentEdgeLists[index].length, 0,
  );
  if (pairChecks > MAX_COMPONENT_PAIR_CHECKS) {
    throw new Error('Experimental component routing exceeds the supported graph size.');
  }

  type Anchor = { node: number } | { edge: number; point: Point };
  interface Connection {
    start: Anchor;
    end: Anchor;
    distanceSquared: number;
  }
  const connected = new Set<number>([0]);
  const nearest = new Map<number, Connection>();
  const selected: Connection[] = [];
  const updateNearest = (source: number): void => {
    for (let target = 0; target < components.length; target++) {
      if (connected.has(target)) continue;
      let best = nearest.get(target);
      const consider = (node: number, edgeIndex: number, sourceIsNode: boolean): void => {
        const edge = edges[edgeIndex];
        const point = nodes[node].point;
        const start = nodes[edge.start].point;
        const end = nodes[edge.end].point;
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const position = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy)));
        const projected = { x: start.x + dx * position, y: start.y + dy * position };
        const distanceSquared = (point.x - projected.x) ** 2 + (point.y - projected.y) ** 2;
        if (!best || distanceSquared < best.distanceSquared) {
          const anchor: Anchor = pointKey(projected) === pointKey(start) ? { node: edge.start }
            : pointKey(projected) === pointKey(end) ? { node: edge.end }
              : { edge: edgeIndex, point: projected };
          best = sourceIsNode
            ? { start: { node }, end: anchor, distanceSquared }
            : { start: anchor, end: { node }, distanceSquared };
        }
      };
      for (const node of components[source]) {
        for (const edge of componentEdgeLists[target]) consider(node, edge, true);
      }
      for (const node of components[target]) {
        for (const edge of componentEdgeLists[source]) consider(node, edge, false);
      }
      if (best) nearest.set(target, best);
    }
  };

  updateNearest(0);
  while (connected.size < components.length) {
    let target: number | undefined;
    let best: Connection | undefined;
    for (const [component, candidate] of nearest) {
      if (!best || candidate.distanceSquared < best.distanceSquared) {
        target = component;
        best = candidate;
      }
    }
    if (target === undefined || !best) throw new Error('Unable to connect running-stitch components.');
    selected.push(best);
    nearest.delete(target);
    connected.add(target);
    updateNearest(target);
  }

  const descendants = new Map<number, number[]>();
  const resolveAnchor = (anchor: Anchor): number => {
    if ('node' in anchor) return anchor.node;
    const candidates = descendants.get(anchor.edge) ?? [anchor.edge];
    for (const edgeIndex of candidates) {
      const edge = edges[edgeIndex];
      const start = nodes[edge.start].point;
      const end = nodes[edge.end].point;
      if (pointKey(anchor.point) === pointKey(start)) return edge.start;
      if (pointKey(anchor.point) === pointKey(end)) return edge.end;
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const squaredLength = dx * dx + dy * dy;
      const position = ((anchor.point.x - start.x) * dx + (anchor.point.y - start.y) * dy) / squaredLength;
      const cross = dx * (anchor.point.y - start.y) - dy * (anchor.point.x - start.x);
      if (position <= 0 || position >= 1 || Math.abs(cross) > 1e-7 * Math.sqrt(squaredLength)) continue;

      const oldEnd = edge.end;
      const oldEndEdges = nodes[oldEnd].edges;
      const oldIndex = oldEndEdges.indexOf(edgeIndex);
      if (oldIndex < 0) throw new Error('Unable to split a running-stitch graph edge.');
      const node = nodes.length;
      const newEdge = edges.length;
      nodes.push({ point: { ...anchor.point }, edges: [edgeIndex, newEdge] });
      edge.end = node;
      edges.push({ start: node, end: oldEnd });
      oldEndEdges.splice(oldIndex, 1, newEdge);
      candidates.push(newEdge);
      descendants.set(anchor.edge, candidates);
      return node;
    }
    throw new Error('Unable to locate a running-stitch connection on its source edge.');
  };

  for (const connection of selected) {
    if (connection.distanceSquared > maxSewnGapMm ** 2) continue;
    const start = resolveAnchor(connection.start);
    const end = resolveAnchor(connection.end);
    const dx = nodes[start].point.x - nodes[end].point.x;
    const dy = nodes[start].point.y - nodes[end].point.y;
    if (dx * dx + dy * dy > maxSewnGapMm ** 2) continue;
    const edge = edges.length;
    edges.push({ start, end });
    nodes[start].edges.push(edge);
    nodes[end].edges.push(edge);
  }
}

function orderComponentRoutes(routes: Point[][]): Point[][] {
  if (routes.length === 0) return [];
  const remaining = routes.slice(1);
  const ordered = [routes[0]];
  while (remaining.length > 0) {
    const previous = ordered[ordered.length - 1];
    const end = previous[previous.length - 1];
    let bestIndex = 0;
    let reverse = false;
    let bestDistance = Infinity;
    for (let index = 0; index < remaining.length; index++) {
      const route = remaining[index];
      for (const [point, reversed] of [[route[0], false], [route[route.length - 1], true]] as const) {
        const distance = Math.hypot(point.x - end.x, point.y - end.y);
        if (distance < bestDistance) {
          bestDistance = distance;
          bestIndex = index;
          reverse = reversed;
        }
      }
    }
    const [next] = remaining.splice(bestIndex, 1);
    ordered.push(reverse ? next.slice().reverse() : next);
  }
  return ordered;
}

export function autorouteRunningStitchPolylines(polylines: Point[][], options: RunningStitchRoutingOptions = {}): Point[][] {
  const maxSewnGapMm = options.experimentalComponentRouting?.maxSewnGapMm;
  if (maxSewnGapMm !== undefined && (!Number.isFinite(maxSewnGapMm) || maxSewnGapMm < 0)) {
    throw new Error('Experimental component routing requires a non-negative, finite sewn-gap limit.');
  }
  const graph = buildGraph(polylines, (options.strategy !== undefined && options.strategy !== 'legacy') || maxSewnGapMm !== undefined);
  if (graph.edges.length === 0) return [];
  const components = connectedComponents(graph.nodes, graph.edges);
  if (options.strategy === 'experimental-limited-retrace' && maxSewnGapMm === undefined) {
    const routes: Point[][] = [];
    for (const component of components) {
      const ordered = [...component].sort((left, right) => {
        const a = graph.nodes[left].point;
        const b = graph.nodes[right].point;
        return a.x - b.x || a.y - b.y;
      });
      const odd = ordered.filter(node => graph.nodes[node].edges.length % 2 === 1);
      const path = odd.length <= 2
        ? eulerRoute(graph.nodes, graph.edges, component, odd[0] ?? ordered[0])
        : cycleAwareRoute(graph.nodes, graph.edges, component, odd);
      const traversals = new Map<number, number>();
      const lengths = path.map((node, index) => index === 0 ? 0 : Math.hypot(
        graph.nodes[node].point.x - graph.nodes[path[index - 1]].point.x,
        graph.nodes[node].point.y - graph.nodes[path[index - 1]].point.y,
      ));
      const totalLength = lengths.reduce((sum, length) => sum + length, 0);
      let walkedLength = 0;
      let routeLength = 0;
      let route = [graph.nodes[path[0]].point];
      for (let index = 1; index < path.length; index++) {
        const source = path[index - 1];
        const target = path[index];
        const edge = graph.nodes[source].edges.find(candidate => otherNode(graph.edges[candidate], source) === target);
        if (edge === undefined) throw new Error('Running-stitch route left its source graph.');
        const count = (traversals.get(edge) ?? 0) + 1;
        traversals.set(edge, count);
        walkedLength += lengths[index];
        if (count > 2 && routeLength >= 2 && totalLength - walkedLength >= 2) {
          if (route.length >= 2) routes.push(route.map(point => ({ ...point })));
          route = [graph.nodes[target].point];
          routeLength = 0;
        } else {
          route.push(graph.nodes[target].point);
          routeLength += lengths[index];
        }
      }
      if (route.length >= 2) routes.push(route.map(point => ({ ...point })));
    }
    return routes;
  }
  if (maxSewnGapMm !== undefined) {
    connectComponents(graph.nodes, graph.edges, components, maxSewnGapMm);
    const sewnComponents = connectedComponents(graph.nodes, graph.edges);
    const routes = sewnComponents.map(component => routeComponentNodes(
      graph.nodes, graph.edges, component.sort((left, right) => left - right), options,
    ).map(node => ({ ...graph.nodes[node].point })));
    return orderComponentRoutes(routes.filter(route => route.length >= 2));
  }
  return components
    .map(component => routeComponentNodes(graph.nodes, graph.edges, component, options).map(node => ({ ...graph.nodes[node].point })))
    .filter(polyline => polyline.length >= 2);
}
