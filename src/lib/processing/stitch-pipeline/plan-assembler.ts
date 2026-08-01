import type { StitchElement, StitchBlock, Stitch } from './types';
import { STITCH, JUMP, TRIM } from './types';
import type { EmbroiderySettings } from '../../types';
import { hexLuminance, hexSaturation } from './element-factory';

const SMALL_LIGHT_DETAIL_LUMINANCE = 232;
const SMALL_LIGHT_DETAIL_MAX_DIM = 10;
const SMALL_LIGHT_DETAIL_MAX_STITCHES = 500;
const TOPSTITCH_LIGHT_NEUTRAL_LUMINANCE = 170;
const TOPSTITCH_LIGHT_NEUTRAL_SATURATION_MAX = 0.35;
const DARK_DETAIL_LUMINANCE = 35;
const SATURATED_DETAIL_LUMINANCE_MAX = 115;
const SATURATED_DETAIL_SATURATION_MIN = 0.45;
const FLAT_OUTLINED_ILLUSTRATION_CONNECTOR_MAX = 0.5;

function isCoolDetailColor(hex: string): boolean {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return false;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return b >= r && b >= g;
}

interface RoutableStitchObject {
  stitches: Stitch[];
  reversible: boolean;
}

interface RunningGraphNode {
  stitch: Stitch;
  edges: number[];
}

interface RunningGraphEdge {
  start: number;
  end: number;
}

interface RawRunningSegment {
  start: Stitch;
  end: Stitch;
  splits: Array<{ position: number; stitch: Stitch }>;
}

const RUNNING_GRAPH_PRECISION = 10000;
const RUNNING_GRAPH_CELL_SIZE = 4;

function runningGraphKey(stitch: Stitch): string {
  return `${Math.round(stitch.x * RUNNING_GRAPH_PRECISION)},${Math.round(stitch.y * RUNNING_GRAPH_PRECISION)}`;
}

function runningSegmentIntersection(
  first: RawRunningSegment,
  second: RawRunningSegment,
): { firstPosition: number; secondPosition: number; stitch: Stitch } | null {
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

  const boundedFirstPosition = Math.max(0, Math.min(1, firstPosition));
  return {
    firstPosition: boundedFirstPosition,
    secondPosition: Math.max(0, Math.min(1, secondPosition)),
    stitch: {
      x: first.start.x + firstDx * boundedFirstPosition,
      y: first.start.y + firstDy * boundedFirstPosition,
      cmd: STITCH,
    },
  };
}

function splitRunningSegmentsAtIntersections(segments: RawRunningSegment[]): void {
  const buckets = new Map<string, number[]>();
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    const minCellX = Math.floor(Math.min(segment.start.x, segment.end.x) / RUNNING_GRAPH_CELL_SIZE);
    const maxCellX = Math.floor(Math.max(segment.start.x, segment.end.x) / RUNNING_GRAPH_CELL_SIZE);
    const minCellY = Math.floor(Math.min(segment.start.y, segment.end.y) / RUNNING_GRAPH_CELL_SIZE);
    const maxCellY = Math.floor(Math.max(segment.start.y, segment.end.y) / RUNNING_GRAPH_CELL_SIZE);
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
        const intersection = runningSegmentIntersection(segments[firstIndex], segments[secondIndex]);
        if (!intersection) continue;
        segments[firstIndex].splits.push({
          position: intersection.firstPosition,
          stitch: intersection.stitch,
        });
        segments[secondIndex].splits.push({
          position: intersection.secondPosition,
          stitch: intersection.stitch,
        });
      }
    }
  }
}

function buildRunningGraph(objects: RoutableStitchObject[]): {
  nodes: RunningGraphNode[];
  edges: RunningGraphEdge[];
} {
  const nodes: RunningGraphNode[] = [];
  const edges: RunningGraphEdge[] = [];
  const nodeByPosition = new Map<string, number>();
  const edgeKeys = new Set<string>();
  const segments: RawRunningSegment[] = [];

  for (const object of objects) {
    for (let index = 1; index < object.stitches.length; index++) {
      const start = object.stitches[index - 1];
      const end = object.stitches[index];
      if (runningGraphKey(start) === runningGraphKey(end)) continue;
      segments.push({
        start,
        end,
        splits: [
          { position: 0, stitch: start },
          { position: 1, stitch: end },
        ],
      });
    }
  }
  splitRunningSegmentsAtIntersections(segments);

  const getNode = (stitch: Stitch): number => {
    const key = runningGraphKey(stitch);
    const existing = nodeByPosition.get(key);
    if (existing !== undefined) return existing;
    const index = nodes.length;
    nodes.push({ stitch: { ...stitch, cmd: STITCH }, edges: [] });
    nodeByPosition.set(key, index);
    return index;
  };

  for (const segment of segments) {
    const splitPoints = segment.splits
      .sort((left, right) => left.position - right.position)
      .filter((split, index, allSplits) => (
        index === 0 || runningGraphKey(split.stitch) !== runningGraphKey(allSplits[index - 1].stitch)
      ));
    for (let index = 1; index < splitPoints.length; index++) {
      const start = getNode(splitPoints[index - 1].stitch);
      const end = getNode(splitPoints[index].stitch);
      if (start === end) continue;
      const edgeKey = start < end ? `${start}:${end}` : `${end}:${start}`;
      if (edgeKeys.has(edgeKey)) continue;
      edgeKeys.add(edgeKey);
      const edgeIndex = edges.length;
      edges.push({ start, end });
      nodes[start].edges.push(edgeIndex);
      nodes[end].edges.push(edgeIndex);
    }
  }

  return { nodes, edges };
}

function runningGraphComponents(nodes: RunningGraphNode[], edges: RunningGraphEdge[]): number[][] {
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
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          stack.push(neighbor);
        }
      }
    }
    components.push(component);
  }

  return components;
}

function shortestRunningPath(
  nodes: RunningGraphNode[],
  edges: RunningGraphEdge[],
  componentNodes: Set<number>,
  start: number,
  end: number,
): number[] {
  if (start === end) return [];
  const queue = [start];
  const previousNode = new Map<number, number>();
  const previousEdge = new Map<number, number>();
  previousNode.set(start, -1);

  for (let cursor = 0; cursor < queue.length; cursor++) {
    const node = queue[cursor];
    if (node === end) break;
    for (const edgeIndex of nodes[node].edges) {
      const edge = edges[edgeIndex];
      const neighbor = edge.start === node ? edge.end : edge.start;
      if (!componentNodes.has(neighbor) || previousNode.has(neighbor)) continue;
      previousNode.set(neighbor, node);
      previousEdge.set(neighbor, edgeIndex);
      queue.push(neighbor);
    }
  }

  const path: number[] = [];
  let node = end;
  while (node !== start) {
    const edgeIndex = previousEdge.get(node);
    const previous = previousNode.get(node);
    if (edgeIndex === undefined || previous === undefined) return [];
    path.push(edgeIndex);
    node = previous;
  }
  return path.reverse();
}

function autorouteRunningComponent(
  nodes: RunningGraphNode[],
  edges: RunningGraphEdge[],
  component: number[],
): Stitch[] {
  const componentNodes = new Set(component);
  const oddNodes = component.filter(node => nodes[node].edges.length % 2 === 1);
  const orderedNodes = [...component].sort((left, right) => {
    const a = nodes[left].stitch;
    const b = nodes[right].stitch;
    return a.x - b.x || a.y - b.y;
  });
  const start = oddNodes.length === 2
    ? oddNodes.reduce((best, node) => orderedNodes.indexOf(node) < orderedNodes.indexOf(best) ? node : best)
    : orderedNodes[0];
  const end = oddNodes.length === 2
    ? oddNodes.find(node => node !== start)!
    : orderedNodes[orderedNodes.length - 1];
  const backbone = shortestRunningPath(nodes, edges, componentNodes, start, end);
  const remaining = new Set<number>();
  for (const node of component) {
    for (const edgeIndex of nodes[node].edges) remaining.add(edgeIndex);
  }
  for (const edgeIndex of backbone) remaining.delete(edgeIndex);

  const route: number[] = [start];
  const appendBranches = (node: number): void => {
    for (const edgeIndex of nodes[node].edges) {
      if (!remaining.delete(edgeIndex)) continue;
      const edge = edges[edgeIndex];
      const neighbor = edge.start === node ? edge.end : edge.start;
      route.push(neighbor);
      appendBranches(neighbor);
      route.push(node);
    }
  };

  let current = start;
  appendBranches(current);
  for (const edgeIndex of backbone) {
    const edge = edges[edgeIndex];
    current = edge.start === current ? edge.end : edge.start;
    route.push(current);
    appendBranches(current);
  }

  return route.map(node => ({ ...nodes[node].stitch, cmd: STITCH }));
}

function autorouteRunningObjects(objects: RoutableStitchObject[]): RoutableStitchObject[] {
  // Mirrors Ink/Stitch's Auto-Route graph strategy in auto_run.py and
  // stitches/utils/autoroute.py: split crossings, then retrace branches.
  if (objects.length <= 1) return objects;
  const graph = buildRunningGraph(objects);
  if (graph.edges.length === 0) return objects;
  return runningGraphComponents(graph.nodes, graph.edges).map(component => ({
    stitches: autorouteRunningComponent(graph.nodes, graph.edges, component),
    reversible: true,
  }));
}

function splitContinuousRuns(stitches: Stitch[]): Stitch[][] {
  const runs: Stitch[][] = [];
  let current: Stitch[] = [];

  for (const stitch of stitches) {
    if (stitch.cmd === STITCH) {
      current.push(stitch);
    } else if (current.length > 0) {
      runs.push(current);
      current = [];
    }
  }
  if (current.length > 0) runs.push(current);
  return runs;
}

function reorderNearestNeighbor(objects: RoutableStitchObject[]): Stitch[][] {
  if (objects.length <= 1) return objects.map((object) => object.stitches);

  const seedCount = Math.min(12, objects.length);
  const seedIndices = new Set<number>();
  for (let index = 0; index < seedCount; index++) {
    seedIndices.add(Math.round(index * (objects.length - 1) / Math.max(1, seedCount - 1)));
  }

  let bestOrder: { groups: Stitch[][]; maxTravel: number; travel: number } | null = null;
  for (const seedIndex of seedIndices) {
    const candidate = routeObjectsFromSeed(objects, seedIndex);
    if (
      !bestOrder
      || candidate.maxTravel < bestOrder.maxTravel
      || (candidate.maxTravel === bestOrder.maxTravel && candidate.travel < bestOrder.travel)
    ) {
      bestOrder = candidate;
    }
  }

  return bestOrder?.groups ?? objects.map((object) => object.stitches);
}

function routeObjectsFromSeed(
  objects: RoutableStitchObject[],
  seedIndex: number,
): { groups: Stitch[][]; maxTravel: number; travel: number } {
  const ordered = [objects[seedIndex].stitches];
  const used = new Set<number>([seedIndex]);
  let maxTravel = 0;
  let travel = 0;

  while (ordered.length < objects.length) {
    const lastGroup = ordered[ordered.length - 1];
    const endPt = lastGroup[lastGroup.length - 1];

    let bestIdx = -1;
    let bestDist = Infinity;

    let bestStitches: Stitch[] | null = null;
    for (let i = 0; i < objects.length; i++) {
      if (used.has(i)) continue;
      const oriented = orientObjectFrom(objects[i], endPt);
      const startPt = oriented[0];
      const dist = Math.hypot(startPt.x - endPt.x, startPt.y - endPt.y);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
        bestStitches = oriented;
      }
    }

    maxTravel = Math.max(maxTravel, bestDist);
    travel += bestDist;
    ordered.push(bestStitches ?? objects[bestIdx].stitches);
    used.add(bestIdx);
  }

  return { groups: ordered, maxTravel, travel };
}

function orientObjectFrom(object: RoutableStitchObject, current: Stitch): Stitch[] {
  if (!object.reversible || object.stitches.length <= 1) return object.stitches;

  const stitches = object.stitches;
  const first = stitches[0];
  const last = stitches[stitches.length - 1];
  const closed = Math.hypot(first.x - last.x, first.y - last.y) < 0.001;
  if (closed) {
    const ring = stitches.slice(0, -1);
    let nearestIndex = 0;
    let nearestDistance = Infinity;
    for (let index = 0; index < ring.length; index++) {
      const candidate = ring[index];
      const candidateDistance = Math.hypot(candidate.x - current.x, candidate.y - current.y);
      if (candidateDistance < nearestDistance) {
        nearestDistance = candidateDistance;
        nearestIndex = index;
      }
    }
    const rotated = [...ring.slice(nearestIndex), ...ring.slice(0, nearestIndex)];
    return [...rotated, rotated[0]];
  }

  const startDistance = Math.hypot(first.x - current.x, first.y - current.y);
  const endDistance = Math.hypot(last.x - current.x, last.y - current.y);
  return endDistance < startDistance ? stitches.slice().reverse() : stitches;
}

function appendStitches(target: Stitch[], stitches: readonly Stitch[]): void {
  for (const stitch of stitches) {
    target.push(stitch);
  }
}

function blockMetrics(block: StitchBlock): { stitchCount: number; width: number; height: number } {
  let stitchCount = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const stitch of block.stitches) {
    if (stitch.cmd !== STITCH) continue;
    stitchCount++;
    minX = Math.min(minX, stitch.x);
    minY = Math.min(minY, stitch.y);
    maxX = Math.max(maxX, stitch.x);
    maxY = Math.max(maxY, stitch.y);
  }

  return {
    stitchCount,
    width: Number.isFinite(minX) ? maxX - minX : 0,
    height: Number.isFinite(minY) ? maxY - minY : 0,
  };
}

function blockLayerRank(block: StitchBlock, settings: EmbroiderySettings): number {
  if (typeof block.renderLayer === 'number') return block.renderLayer;

  const luminance = hexLuminance(block.color);
  const saturation = hexSaturation(block.color);
  if (
    luminance >= TOPSTITCH_LIGHT_NEUTRAL_LUMINANCE
    && saturation <= TOPSTITCH_LIGHT_NEUTRAL_SATURATION_MAX
  ) {
    return settings.artworkStyle === 'cartoon_render' ? 5 : 1;
  }

  if (luminance >= SMALL_LIGHT_DETAIL_LUMINANCE) {
    const metrics = blockMetrics(block);
    const scale = Math.max(1, settings.stitchScaleCompensation ?? 1);
    const maxDim = Math.max(metrics.width, metrics.height) / scale;
    if (
      metrics.stitchCount > 0
      && metrics.stitchCount <= SMALL_LIGHT_DETAIL_MAX_STITCHES
      && maxDim <= SMALL_LIGHT_DETAIL_MAX_DIM
    ) {
      return settings.artworkStyle === 'cartoon_render' ? 5 : 1;
    }
  }

  if (luminance < DARK_DETAIL_LUMINANCE) return settings.artworkStyle === 'cartoon_render' ? 6 : 4;
  if (
    settings.artworkStyle === 'cartoon_render'
    && luminance <= SATURATED_DETAIL_LUMINANCE_MAX
    && saturation >= SATURATED_DETAIL_SATURATION_MIN
  ) {
    return isCoolDetailColor(block.color) ? 3 : 2;
  }
  return 0;
}

function compareBlocksByLayer(a: StitchBlock, b: StitchBlock, settings: EmbroiderySettings): number {
  const rankA = blockLayerRank(a, settings);
  const rankB = blockLayerRank(b, settings);
  if (rankA !== rankB) return rankA - rankB;
  return hexLuminance(b.color) - hexLuminance(a.color);
}

export function assemblePlan(
  elements: StitchElement[],
  settings: EmbroiderySettings,
): StitchBlock[] {
  const elementGroups = new Map<string, { colorKey: string; renderLayer?: number; objects: RoutableStitchObject[] }>();

  for (const element of elements) {
    const stitches = element.digitize(settings);
    if (stitches.length === 0) continue;

    const colorKey = element.color.toLowerCase();
    const groupKey = typeof element.renderLayer === 'number'
      ? `${colorKey}@${element.renderLayer}`
      : colorKey;
    if (!elementGroups.has(groupKey)) {
      elementGroups.set(groupKey, { colorKey, renderLayer: element.renderLayer, objects: [] });
    }
    const objects = elementGroups.get(groupKey)!.objects;
    if (element.routeRunsIndependently) {
      for (const run of splitContinuousRuns(stitches)) {
        objects.push({ stitches: run, reversible: true });
      }
    } else {
      objects.push({ stitches, reversible: false });
    }
  }

  const blocks: StitchBlock[] = [];

  for (const { colorKey, renderLayer, objects } of elementGroups.values()) {
    const runningObjects = objects.filter(object => object.reversible);
    const fixedObjects = objects.filter(object => !object.reversible);
    const routedObjects = [
      ...fixedObjects,
      ...autorouteRunningObjects(runningObjects),
    ];
    const ordered = reorderNearestNeighbor(routedObjects);
    const merged: Stitch[] = [];
    const stitchScale = Math.max(1, settings.stitchScaleCompensation ?? 1);
    const directBridgeGap = settings.flatOutlinedIllustration
      ? FLAT_OUTLINED_ILLUSTRATION_CONNECTOR_MAX * stitchScale
      : settings.artworkStyle === 'cartoon_render' ? 0.15 : 0.5;
    const trimGap = settings.flatOutlinedIllustration
      ? 6 * stitchScale
      : settings.artworkStyle === 'cartoon_render' ? 0.75 : 3;

    for (let gi = 0; gi < ordered.length; gi++) {
      const group = ordered[gi];
      if (group.length === 0) continue;

      if (merged.length > 0) {
        const last = merged[merged.length - 1];
        const first = group[0];
        const dx = first.x - last.x;
        const dy = first.y - last.y;
        const gap = Math.sqrt(dx * dx + dy * dy);
        if (gap < directBridgeGap) {
          // Tiny gap: bridge directly without a jump.
        } else if (gap > trimGap) {
          merged.push({ x: first.x, y: first.y, cmd: TRIM });
          merged.push({ x: first.x, y: first.y, cmd: JUMP });
        } else {
          merged.push({ x: first.x, y: first.y, cmd: JUMP });
        }
      }

      appendStitches(merged, group);
    }

    if (merged.length === 0) continue;

    // Recover the original-case color from the first element that matches
    const originalColor = elements.find(
      e => e.color.toLowerCase() === colorKey,
    )?.color ?? colorKey;

    const blockStitches = settings.flatOutlinedIllustration
      ? merged.map((stitch, index) => {
        const previous = merged[index - 1];
        const connectorMax = FLAT_OUTLINED_ILLUSTRATION_CONNECTOR_MAX * stitchScale;
        if (
          stitch.cmd === JUMP
          && previous?.cmd === STITCH
          && Math.hypot(stitch.x - previous.x, stitch.y - previous.y) <= connectorMax
        ) {
          return { ...stitch, cmd: STITCH };
        }
        return stitch;
      })
      : merged;
    blocks.push({ stitches: blockStitches, color: originalColor, renderLayer });
  }

  // Sort regular fills light-to-dark, then top-stitch tiny light details
  // before the darkest outlines/details finish the design.
  if (blocks.length > 1) {
    blocks.sort((a, b) => compareBlocksByLayer(a, b, settings));
  }

  // Add TRIM between color blocks
  for (let i = 0; i < blocks.length - 1; i++) {
    const lastStitch = blocks[i].stitches[blocks[i].stitches.length - 1];
    if (lastStitch && lastStitch.cmd !== TRIM) {
      blocks[i].stitches.push({ x: lastStitch.x, y: lastStitch.y, cmd: TRIM });
    }
  }

  return blocks.filter(b => b.stitches.length > 0);
}

const MAX_STITCH_LENGTH = 12.1;
const TIE_ON_STITCHES = 4;
const TIE_OFF_STITCHES = 3;

export function computePlanStats(
  blocks: StitchBlock[],
): { stitchCount: number; colorChanges: number } {
  let stitchCount = 0;
  for (const block of blocks) {
    let prevX: number | undefined;
    let prevY: number | undefined;
    let hasStitch = false;
    for (const s of block.stitches) {
      if (s.cmd === STITCH) {
        if (prevX !== undefined && prevY !== undefined) {
          const dx = s.x - prevX;
          const dy = s.y - prevY;
          const len = Math.sqrt(dx * dx + dy * dy);
          stitchCount += Math.max(1, Math.ceil(len / MAX_STITCH_LENGTH));
        } else {
          stitchCount += 1;
        }
        hasStitch = true;
      }
      if (s.cmd === STITCH || s.cmd === JUMP) {
        prevX = s.x;
        prevY = s.y;
      }
    }
    if (hasStitch) {
      stitchCount += TIE_ON_STITCHES + TIE_OFF_STITCHES;
    }
  }
  return {
    stitchCount,
    colorChanges: Math.max(0, blocks.length - 1),
  };
}
