import type { StitchElement, StitchBlock, Stitch } from './types';
import { STITCH, JUMP, TRIM } from './types';
import type { EmbroiderySettings } from '../../types';
import { hexLuminance, hexSaturation } from './element-factory';
import { RunningStitchElement, type RunningStitchDigitizeOptions } from './elements/running-stitch';
import type { Point } from '../svg-path';
import { routeWithinFill, segmentWithinFill } from './route-geometry';

const SMALL_LIGHT_DETAIL_LUMINANCE = 232;
const SMALL_LIGHT_DETAIL_MAX_DIM = 10;
const SMALL_LIGHT_DETAIL_MAX_STITCHES = 500;
const TOPSTITCH_LIGHT_NEUTRAL_LUMINANCE = 170;
const TOPSTITCH_LIGHT_NEUTRAL_SATURATION_MAX = 0.35;
const DARK_DETAIL_LUMINANCE = 35;
const SATURATED_DETAIL_LUMINANCE_MAX = 115;
const SATURATED_DETAIL_SATURATION_MIN = 0.45;
const FLAT_OUTLINED_ILLUSTRATION_CONNECTOR_MAX = 2.5;
const CARTOON_RENDER_SHORT_TRAVEL_MAX = 1.5;
const EMBROIDERY_TEXT_DIRECT_BRIDGE_MAX = 2.25;
const ROUTE_BEAM_WIDTH = 8;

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
  variants?: Stitch[][];
  fillContours?: Point[][];
}

function shortInteriorTransfer(
  previous: Stitch[],
  next: Stitch[],
  previousContours: Point[][],
  nextContours: Point[][],
  maxJump: number,
  scale: number,
  pullCompensation: number,
): { exit: Stitch; entry: Stitch; entryRoute: Point[] } | null {
  const end = previous[previous.length - 1];
  const start = next[0];
  if (end?.cmd !== STITCH || start?.cmd !== STITCH || maxJump <= 0) return null;
  const maxExitTravel = 5 * scale;
  const maxEntryTravel = 12 * scale;
  if (Math.hypot(start.x - end.x, start.y - end.y)
    > maxExitTravel + maxJump + maxEntryTravel) return null;
  const candidates: { exit: Stitch; entry: Stitch; score: number }[] = [];
  const exits = previous.filter(point => point.cmd === STITCH
    && Math.hypot(point.x - end.x, point.y - end.y) <= maxExitTravel);
  const entries = next.filter(point => point.cmd === STITCH
    && Math.hypot(point.x - start.x, point.y - start.y) <= maxEntryTravel);
  for (const exit of exits) {
    const exitTravel = Math.hypot(exit.x - end.x, exit.y - end.y);
    for (const entry of entries) {
      const entryTravel = Math.hypot(entry.x - start.x, entry.y - start.y);
      const gap = Math.hypot(entry.x - exit.x, entry.y - exit.y);
      if (gap > maxJump || exitTravel + entryTravel > 17 * scale) continue;
      const candidate = { exit, entry, score: exitTravel + entryTravel + gap };
      if (candidates.length < 40) {
        candidates.push(candidate);
      } else {
        let worst = 0;
        for (let index = 1; index < candidates.length; index++) {
          if (candidates[index].score > candidates[worst].score) worst = index;
        }
        if (candidate.score < candidates[worst].score) candidates[worst] = candidate;
      }
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  const allowance = Math.max(0.15 * scale, pullCompensation + 0.05 * scale);
  for (const candidate of candidates) {
    if (!segmentWithinFill(end, candidate.exit, previousContours, allowance)) continue;
    const entryRoute = routeWithinFill(candidate.entry, start, nextContours, allowance);
    if (!entryRoute) continue;
    const routeLength = entryRoute.slice(1).reduce((total, point, index) =>
      total + Math.hypot(point.x - entryRoute[index].x, point.y - entryRoute[index].y), 0);
    if (routeLength > maxEntryTravel) continue;
    return { ...candidate, entryRoute };
  }
  return null;
}

function appendTravelStitches(target: Stitch[], from: Stitch, to: Stitch, stitchLength: number): void {
  const gap = Math.hypot(to.x - from.x, to.y - from.y);
  if (gap <= 1e-8) return;
  const steps = Math.ceil(gap / stitchLength);
  for (let step = 1; step <= steps; step++) {
    target.push({ x: from.x + (to.x - from.x) * step / steps,
      y: from.y + (to.y - from.y) * step / steps, cmd: STITCH });
  }
}

function appendRouteStitches(target: Stitch[], route: readonly Point[], stitchLength: number): void {
  for (let index = 1; index < route.length; index++) {
    appendTravelStitches(target, { ...route[index - 1], cmd: STITCH },
      { ...route[index], cmd: STITCH }, stitchLength);
  }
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

  const seedCount = Math.min(24, objects.length);
  const seedIndices = new Set<number>();
  for (let index = 0; index < seedCount; index++) {
    seedIndices.add(Math.round(index * (objects.length - 1) / Math.max(1, seedCount - 1)));
  }

  let bestOrder: { groups: Stitch[][]; maxTravel: number; travel: number } | null = null;
  for (const seedIndex of seedIndices) {
    const seed = objects[seedIndex];
    const seedVariants = seed.variants ?? [seed.stitches];
    const seedOrientations = seed.variants && seed.reversible
      ? seedVariants.flatMap(stitches => [stitches, stitches.slice().reverse()])
      : seedVariants;
    for (const seedStitches of seedOrientations) {
      const candidate = routeObjectsFromSeed(objects, seedIndex, seedStitches);
      if (
        !bestOrder
        || candidate.maxTravel < bestOrder.maxTravel
        || (candidate.maxTravel === bestOrder.maxTravel && candidate.travel < bestOrder.travel)
      ) {
        bestOrder = candidate;
      }
    }
  }

  return bestOrder?.groups ?? objects.map((object) => object.stitches);
}

function improveLetteringOrder(
  groups: Stitch[][],
  trimLimit: number,
  objectByStitches: Map<Stitch[], RoutableStitchObject>,
  scale: number,
  pullCompensation: number,
): Stitch[][] {
  if (groups.length < 3) return groups;
  const order = groups.map((_, index) => index);
  const first = groups.map(group => group.find(stitch => stitch.cmd === STITCH) ?? group[0]);
  const last = groups.map(group => group.findLast(stitch => stitch.cmd === STITCH) ?? group[group.length - 1]);
  const edgeCache = new Map<string, [number, number]>();
  const edgeBetween = (from: number, to: number): [number, number] => {
    const key = `${from}:${to}`;
    const cached = edgeCache.get(key);
    if (cached) return cached;
    const a = last[from];
    const b = first[to];
    const gap = Math.hypot(a.x - b.x, a.y - b.y);
    let result: [number, number] = [Number(gap > trimLimit), gap];
    const previousContours = objectByStitches.get(groups[from])?.fillContours;
    const nextContours = objectByStitches.get(groups[to])?.fillContours;
    if (result[0] && previousContours && nextContours) {
      const transfer = shortInteriorTransfer(groups[from], groups[to], previousContours,
        nextContours, Math.min(trimLimit, 3 * scale), scale, pullCompensation);
      if (transfer) {
        result = [0, Math.hypot(a.x - transfer.exit.x, a.y - transfer.exit.y)
          + Math.hypot(transfer.exit.x - transfer.entry.x, transfer.exit.y - transfer.entry.y)
          + transfer.entryRoute.slice(1).reduce((total, point, index) =>
            total + Math.hypot(point.x - transfer.entryRoute[index].x,
              point.y - transfer.entryRoute[index].y), 0)];
      }
    }
    edgeCache.set(key, result);
    return result;
  };
  const edge = (sequence: number[], position: number): [number, number] => {
    if (position <= 0 || position >= sequence.length) return [0, 0];
    return edgeBetween(sequence[position - 1], sequence[position]);
  };
  const scoreSwap = (sequence: number[], left: number, right: number): [number, number] => {
    const positions = new Set([left, left + 1, right, right + 1]);
    let trimDelta = 0;
    let travelDelta = 0;
    for (const position of positions) {
      const [trims, travel] = edge(sequence, position);
      trimDelta -= trims;
      travelDelta -= travel;
    }
    [sequence[left], sequence[right]] = [sequence[right], sequence[left]];
    for (const position of positions) {
      const [trims, travel] = edge(sequence, position);
      trimDelta += trims;
      travelDelta += travel;
    }
    [sequence[left], sequence[right]] = [sequence[right], sequence[left]];
    return [trimDelta, travelDelta];
  };
  const improveSwaps = (sequence: number[]) => {
    for (let pass = 0; pass < 12; pass++) {
      let bestDelta: [number, number] = [0, 0];
      let bestPair: [number, number] | null = null;
      for (let firstIndex = 0; firstIndex < sequence.length - 1; firstIndex++) {
        for (let secondIndex = firstIndex + 1; secondIndex < sequence.length; secondIndex++) {
          const delta = scoreSwap(sequence, firstIndex, secondIndex);
          if (delta[0] < bestDelta[0] || (delta[0] === bestDelta[0] && delta[1] < bestDelta[1] - 1e-8)) {
            bestDelta = delta;
            bestPair = [firstIndex, secondIndex];
          }
        }
      }
      if (!bestPair) break;
      [sequence[bestPair[0]], sequence[bestPair[1]]] = [sequence[bestPair[1]], sequence[bestPair[0]]];
    }
  };
  improveSwaps(order);
  const scoreOrder = (candidate: number[]): [number, number] => {
    let trims = 0;
    let travel = 0;
    for (let index = 1; index < candidate.length; index++) {
      const edgeCost = edgeBetween(candidate[index - 1], candidate[index]);
      trims += edgeCost[0];
      travel += edgeCost[1];
    }
    return [trims, travel];
  };
  const improveRelocations = (sequence: number[]) => {
    const link = (from: number | undefined, to: number | undefined): [number, number] =>
      from === undefined || to === undefined ? [0, 0] : edgeBetween(from, to);
    for (let pass = 0; pass < 12; pass++) {
      const current = scoreOrder(sequence);
      let best = current;
      let bestMove: [number, number] | null = null;
      for (let from = 0; from < sequence.length; from++) {
        for (let to = 0; to < sequence.length; to++) {
          if (from === to) continue;
          const moved = sequence[from];
          const before = from < to
            ? [
                link(sequence[from - 1], moved), link(moved, sequence[from + 1]),
                link(sequence[to], sequence[to + 1]),
              ]
            : [
                link(sequence[from - 1], moved), link(moved, sequence[from + 1]),
                link(sequence[to - 1], sequence[to]),
              ];
          const after = from < to
            ? [
                link(sequence[from - 1], sequence[from + 1]), link(sequence[to], moved),
                link(moved, sequence[to + 1]),
              ]
            : [
                link(sequence[from - 1], sequence[from + 1]), link(sequence[to - 1], moved),
                link(moved, sequence[to]),
              ];
          let trimDelta = 0;
          let travelDelta = 0;
          for (let index = 0; index < 3; index++) {
            trimDelta += after[index][0] - before[index][0];
            travelDelta += after[index][1] - before[index][1];
          }
          const score: [number, number] = [current[0] + trimDelta, current[1] + travelDelta];
          if (score[0] < best[0] || (score[0] === best[0] && score[1] < best[1] - 1e-8)) {
            best = score;
            bestMove = [from, to];
          }
        }
      }
      if (!bestMove) break;
      sequence.splice(bestMove[1], 0, sequence.splice(bestMove[0], 1)[0]);
    }
  };
  const improveReversals = (sequence: number[]) => {
    for (let pass = 0; pass < 8; pass++) {
      const current = scoreOrder(sequence);
      let best = current;
      let bestRange: [number, number] | null = null;
      const reverseTrimPrefix = new Array<number>(sequence.length).fill(0);
      const reverseTravelPrefix = new Array<number>(sequence.length).fill(0);
      for (let index = 1; index < sequence.length; index++) {
        const forward = edgeBetween(sequence[index - 1], sequence[index]);
        const backward = edgeBetween(sequence[index], sequence[index - 1]);
        reverseTrimPrefix[index] = reverseTrimPrefix[index - 1] + backward[0] - forward[0];
        reverseTravelPrefix[index] = reverseTravelPrefix[index - 1] + backward[1] - forward[1];
      }
      for (let start = 0; start < sequence.length - 1; start++) {
        for (let end = start + 1; end < sequence.length; end++) {
          let trimDelta = reverseTrimPrefix[end] - reverseTrimPrefix[start];
          let travelDelta = reverseTravelPrefix[end] - reverseTravelPrefix[start];
          if (start > 0) {
            const before = edgeBetween(sequence[start - 1], sequence[start]);
            const after = edgeBetween(sequence[start - 1], sequence[end]);
            trimDelta += after[0] - before[0];
            travelDelta += after[1] - before[1];
          }
          if (end + 1 < sequence.length) {
            const before = edgeBetween(sequence[end], sequence[end + 1]);
            const after = edgeBetween(sequence[start], sequence[end + 1]);
            trimDelta += after[0] - before[0];
            travelDelta += after[1] - before[1];
          }
          const score: [number, number] = [current[0] + trimDelta, current[1] + travelDelta];
          if (score[0] < best[0] || (score[0] === best[0] && score[1] < best[1] - 1e-8)) {
            best = score;
            bestRange = [start, end];
          }
        }
      }
      if (!bestRange) break;
      sequence.splice(bestRange[0], bestRange[1] - bestRange[0] + 1,
        ...sequence.slice(bestRange[0], bestRange[1] + 1).reverse());
    }
  };
  improveRelocations(order);
  improveReversals(order);
  // A local swap can miss a chain of short, untrimmed jumps through many
  // separate letters. Build an alternative from maximum matching of the
  // geometry-safe transitions, then retain whichever order scores better.
  if (groups.length > 80) return order.map(index => groups[index]);
  const adjacency = groups.map((_, from) => groups.map((__, to) => to)
    .filter(to => from !== to && edgeBetween(from, to)[0] === 0)
    .sort((left, right) => edgeBetween(from, left)[1] - edgeBetween(from, right)[1]));
  const sourceOrder = groups.map((_, index) => index)
    .sort((left, right) => adjacency[left].length - adjacency[right].length);
  const matchedRight = Array<number>(groups.length).fill(-1);
  const match = (from: number, seen: boolean[]): boolean => {
    for (const to of adjacency[from]) {
      if (seen[to]) continue;
      seen[to] = true;
      if (matchedRight[to] < 0 || match(matchedRight[to], seen)) {
        matchedRight[to] = from;
        return true;
      }
    }
    return false;
  };
  for (const from of sourceOrder) {
    match(from, Array<boolean>(groups.length).fill(false));
  }
  const successor = Array<number>(groups.length).fill(-1);
  const predecessor = Array<number>(groups.length).fill(-1);
  for (let to = 0; to < groups.length; to++) {
    const from = matchedRight[to];
    if (from >= 0) {
      successor[from] = to;
      predecessor[to] = from;
    }
  }
  const visited = Array<boolean>(groups.length).fill(false);
  for (let start = 0; start < groups.length; start++) {
    if (visited[start]) continue;
    const path: number[] = [];
    const position = new Map<number, number>();
    let current = start;
    while (current >= 0 && !visited[current] && !position.has(current)) {
      position.set(current, path.length);
      path.push(current);
      current = successor[current];
    }
    if (current >= 0 && position.has(current)) {
      const cycle = path.slice(position.get(current));
      const breakFrom = cycle.reduce((worst, from) =>
        edgeBetween(from, successor[from])[1] > edgeBetween(worst, successor[worst])[1]
          ? from : worst, cycle[0]);
      predecessor[successor[breakFrom]] = -1;
      successor[breakFrom] = -1;
    }
    for (const index of path) visited[index] = true;
  }
  const chains: number[][] = [];
  for (let head = 0; head < groups.length; head++) {
    if (predecessor[head] >= 0) continue;
    const chain: number[] = [];
    for (let index = head; index >= 0; index = successor[index]) chain.push(index);
    chains.push(chain);
  }
  if (chains.reduce((count, chain) => count + chain.length, 0) !== groups.length) {
    return order.map(index => groups[index]);
  }
  chains.sort((a, b) => first[a[0]].y - first[b[0]].y);
  const matchedOrder = chains.shift()!;
  while (chains.length > 0) {
    const tail = matchedOrder[matchedOrder.length - 1];
    let bestIndex = 0;
    let bestCost = edgeBetween(tail, chains[0][0]);
    for (let index = 1; index < chains.length; index++) {
      const cost = edgeBetween(tail, chains[index][0]);
      if (cost[0] < bestCost[0] || (cost[0] === bestCost[0] && cost[1] < bestCost[1])) {
        bestIndex = index;
        bestCost = cost;
      }
    }
    matchedOrder.push(...chains.splice(bestIndex, 1)[0]);
  }
  improveSwaps(matchedOrder);
  improveRelocations(matchedOrder);
  improveReversals(matchedOrder);
  const currentCost = scoreOrder(order);
  const matchedCost = scoreOrder(matchedOrder);
  const chosen = matchedCost[0] < currentCost[0]
    || (matchedCost[0] === currentCost[0] && matchedCost[1] < currentCost[1])
    ? matchedOrder : order;
  return chosen.map(index => groups[index]);
}

function orientPreservedSequence(objects: RoutableStitchObject[]): Stitch[][] {
  if (objects.length <= 1) return objects.map(object => object.stitches);

  const candidates = objects.map((object) => {
    if (!object.reversible || object.stitches.length <= 1) return [object.stitches];
    return [object.stitches, object.stitches.slice().reverse()];
  });
  let states = candidates[0].map((stitches) => ({ cost: 0, groups: [stitches] }));

  for (let index = 1; index < candidates.length; index++) {
    states = candidates[index].map((stitches) => {
      let best: { cost: number; groups: Stitch[][] } | null = null;
      for (const previous of states) {
        const previousEnd = previous.groups[previous.groups.length - 1].at(-1)!;
        const gap = Math.hypot(stitches[0].x - previousEnd.x, stitches[0].y - previousEnd.y);
        const candidate = { cost: previous.cost + gap, groups: [...previous.groups, stitches] };
        if (!best || candidate.cost < best.cost) best = candidate;
      }
      return best!;
    });
  }

  return states.reduce((best, state) => state.cost < best.cost ? state : best).groups;
}

function routeObjectsFromSeed(
  objects: RoutableStitchObject[],
  seedIndex: number,
  seedStitches: Stitch[],
): { groups: Stitch[][]; maxTravel: number; travel: number } {
  let routes = [{
    groups: [seedStitches],
    used: new Set<number>([seedIndex]),
    maxTravel: 0,
    travel: 0,
  }];

  while (routes[0].groups.length < objects.length) {
    const candidates: typeof routes = [];
    for (const route of routes) {
      const lastGroup = route.groups[route.groups.length - 1];
      const endPt = lastGroup[lastGroup.length - 1];
      for (let index = 0; index < objects.length; index++) {
        if (route.used.has(index)) continue;
        for (const stitches of orientObjectVariantsFrom(objects[index], endPt)) {
          const startPt = stitches[0];
          const distance = Math.hypot(startPt.x - endPt.x, startPt.y - endPt.y);
          candidates.push({
            groups: [...route.groups, stitches],
            used: new Set([...route.used, index]),
            maxTravel: Math.max(route.maxTravel, distance),
            travel: route.travel + distance,
          });
        }
      }
    }
    candidates.sort((a, b) => a.maxTravel - b.maxTravel || a.travel - b.travel);
    routes = candidates.slice(0, objects.length <= 32 ? ROUTE_BEAM_WIDTH : 1);
  }

  const bestRoute = routes[0];
  return {
    groups: bestRoute.groups,
    maxTravel: bestRoute.maxTravel,
    travel: bestRoute.travel,
  };
}

function orientObjectVariantsFrom(object: RoutableStitchObject, current: Stitch): Stitch[][] {
  if (!object.variants) return [orientObjectFrom(object, current)];
  return object.variants.map(stitches => orientObjectFrom({ ...object, stitches, variants: undefined }, current));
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
  experimentalRunningStitch?: RunningStitchDigitizeOptions,
  disableDirectBridges = false,
  preferredThreadOrder?: readonly string[],
): StitchBlock[] {
  const elementGroups = new Map<string, {
    colorKey: string;
    color: string;
    renderLayer?: number;
    objects: RoutableStitchObject[];
    runningPolylines: StitchElement['polylines'];
    preserveSequence: boolean;
    directBridgeMaxMm?: number;
  }>();

  for (const element of elements) {
    const colorKey = element.color.toLowerCase();
    const baseGroupKey = typeof element.renderLayer === 'number'
      ? `${colorKey}@${element.renderLayer}`
      : colorKey;
    const groupKey = element.routeGroupKey ? `${baseGroupKey}@route:${element.routeGroupKey}` : baseGroupKey;
    if (!elementGroups.has(groupKey)) {
      elementGroups.set(groupKey, {
        colorKey,
        color: element.color,
        renderLayer: element.renderLayer,
        objects: [],
        runningPolylines: [],
        preserveSequence: false,
        directBridgeMaxMm: undefined,
      });
    }
    const group = elementGroups.get(groupKey)!;
    group.preserveSequence ||= element.preserveSequence === true;
    if (typeof element.directBridgeMaxMm === 'number' && Number.isFinite(element.directBridgeMaxMm)) {
      group.directBridgeMaxMm = group.directBridgeMaxMm === undefined
        ? element.directBridgeMaxMm
        : Math.min(group.directBridgeMaxMm, element.directBridgeMaxMm);
    }
    if (element.autorouteRunningStitch) {
      group.runningPolylines.push(...element.polylines);
      continue;
    }

    const variants = element.digitizeVariants?.(settings).filter(stitches => stitches.length > 0);
    const stitches = variants?.[0] ?? element.digitize(settings);
    if (stitches.length === 0) continue;
    const objects = group.objects;
    if (element.routeRunsIndependently) {
      for (const run of splitContinuousRuns(stitches)) {
        objects.push({ stitches: run, reversible: true });
      }
    } else {
      objects.push({
        stitches,
        reversible: element.reversible === true,
        variants: variants && variants.length > 1 ? variants : undefined,
        fillContours: element.type === 'fill-stitch' ? element.polylines : undefined,
      });
    }
  }

  const blocks: StitchBlock[] = [];

  for (const {
    colorKey,
    color,
    renderLayer,
    objects,
    runningPolylines,
    preserveSequence,
    directBridgeMaxMm,
  } of elementGroups.values()) {
    if (runningPolylines.length > 0) {
      const stitches = new RunningStitchElement(runningPolylines, color).digitize(settings, experimentalRunningStitch);
      if (experimentalRunningStitch?.experimentalComponentRouting && stitches.length > 0) {
        objects.push({ stitches, reversible: false });
      } else {
        for (const run of splitContinuousRuns(stitches)) {
          objects.push({ stitches: run, reversible: true });
        }
      }
    }
    const stitchScale = Math.max(1, settings.stitchScaleCompensation ?? 1);
    const initialOrder = preserveSequence ? orientPreservedSequence(objects) : reorderNearestNeighbor(objects);
    const merged: Stitch[] = [];
    const preventDirectBridges = disableDirectBridges || settings.letteringGraphics === true;
    const directBridgeGap = preventDirectBridges ? 0 : directBridgeMaxMm
      ?? (preserveSequence
      ? EMBROIDERY_TEXT_DIRECT_BRIDGE_MAX
      : settings.flatOutlinedIllustration
      ? FLAT_OUTLINED_ILLUSTRATION_CONNECTOR_MAX * stitchScale
      : settings.artworkStyle === 'cartoon_render' ? 0.15 : 0.5);
    const defaultTrimGap = preserveSequence
      ? Infinity
      : settings.flatOutlinedIllustration
      ? 10 * stitchScale
      : settings.artworkStyle === 'cartoon_render' ? 12 * stitchScale
      : settings.letteringGraphics ? 3 * stitchScale : 3;
    const configuredTrimGap = settings.trimJumpDistanceMm;
    const trimGap = typeof configuredTrimGap === 'number' && Number.isFinite(configuredTrimGap) && configuredTrimGap >= 0
      ? Math.max(directBridgeGap, configuredTrimGap * stitchScale)
      : defaultTrimGap;
    const objectByStitches = new Map(objects.map(object => [object.stitches, object]));
    const ordered = settings.letteringGraphics && !preserveSequence
      ? improveLetteringOrder(initialOrder, trimGap, objectByStitches, stitchScale, settings.pullCompensation)
      : initialOrder;
    let previousObject: RoutableStitchObject | undefined;

    for (let gi = 0; gi < ordered.length; gi++) {
      const group = ordered[gi];
      if (group.length === 0) continue;
      const currentObject = objectByStitches.get(group);

      if (merged.length > 0) {
        const last = merged[merged.length - 1];
        const first = group[0];
        const dx = first.x - last.x;
        const dy = first.y - last.y;
        const gap = Math.sqrt(dx * dx + dy * dy);
        const transfer = settings.letteringGraphics && previousObject?.fillContours && currentObject?.fillContours
          && gap > trimGap
          ? shortInteriorTransfer(previousObject.stitches, group, previousObject.fillContours,
            currentObject.fillContours, Math.min(trimGap, 3 * stitchScale), stitchScale, settings.pullCompensation)
          : null;
        if (transfer) {
          appendTravelStitches(merged, last, transfer.exit, 2.5 * stitchScale);
          merged.push({ ...transfer.entry, cmd: JUMP });
          appendRouteStitches(merged, transfer.entryRoute, 2.5 * stitchScale);
        } else if ((settings.letteringGraphics && gap <= 1e-8) || gap < directBridgeGap) {
          // Tiny gap: bridge directly without a jump.
        } else if (gap > trimGap) {
          merged.push({ x: first.x, y: first.y, cmd: TRIM });
          merged.push({ x: first.x, y: first.y, cmd: JUMP });
        } else {
          merged.push({ x: first.x, y: first.y, cmd: JUMP });
        }
      }

      appendStitches(merged, group);
      previousObject = currentObject;
    }

    if (merged.length === 0) continue;

    // Recover the original-case color from the first element that matches
    const originalColor = elements.find(
      e => e.color.toLowerCase() === colorKey,
    )?.color ?? colorKey;

    const connectorMax = preventDirectBridges ? 0 : settings.flatOutlinedIllustration
      ? FLAT_OUTLINED_ILLUSTRATION_CONNECTOR_MAX
      : settings.artworkStyle === 'cartoon_render'
        ? CARTOON_RENDER_SHORT_TRAVEL_MAX
        : 0;
    const blockStitches: Stitch[] = [];
    for (const stitch of merged) {
      const previous = blockStitches[blockStitches.length - 1];
      if (connectorMax > 0 && stitch.cmd === JUMP && previous?.cmd === STITCH) {
        const gap = Math.hypot(stitch.x - previous.x, stitch.y - previous.y);
        if (gap <= connectorMax * stitchScale) {
          // A zero-distance jump has no travel. Sew other sub-millimeter gaps
          // directly so the machine does not stop and restart at every span.
          if (gap > 0.05 * stitchScale) blockStitches.push({ ...stitch, cmd: STITCH });
          continue;
        }
      }
      blockStitches.push(stitch);
    }
    blocks.push({ stitches: blockStitches, color: originalColor, renderLayer });
  }

  // Sort regular fills light-to-dark, then top-stitch tiny light details
  // before the darkest outlines/details finish the design.
  if (preferredThreadOrder && preferredThreadOrder.length >= 2 && blocks.length > 1) {
    const rank = new Map(preferredThreadOrder.map((color, index) => [color.toLowerCase(), index]));
    blocks.sort((a, b) => {
      const aRank = rank.get(a.color.toLowerCase());
      const bRank = rank.get(b.color.toLowerCase());
      if (aRank !== undefined && bRank !== undefined) return aRank - bRank;
      if (aRank !== undefined) return -1;
      if (bRank !== undefined) return 1;
      return compareBlocksByLayer(a, b, settings);
    });
  } else if (settings.letteringGraphics && blocks.length > 1) {
    blocks.reverse();
  } else if (blocks.length > 1) {
    blocks.sort((a, b) => compareBlocksByLayer(a, b, settings));
  }

  const colorBlocks = mergeAdjacentSameColorBlocks(blocks);

  // Add TRIM between color blocks
  for (let i = 0; i < colorBlocks.length - 1; i++) {
    const lastStitch = colorBlocks[i].stitches[colorBlocks[i].stitches.length - 1];
    if (lastStitch && lastStitch.cmd !== TRIM) {
      colorBlocks[i].stitches.push({ x: lastStitch.x, y: lastStitch.y, cmd: TRIM });
    }
  }

  return colorBlocks.filter(b => b.stitches.length > 0);
}

function mergeAdjacentSameColorBlocks(blocks: StitchBlock[]): StitchBlock[] {
  const merged: StitchBlock[] = [];
  for (const block of blocks) {
    const previous = merged[merged.length - 1];
    if (
      previous
      && previous.color.toLowerCase() === block.color.toLowerCase()
    ) {
      const last = previous.stitches[previous.stitches.length - 1];
      const first = block.stitches[0];
      if (last && first) {
        previous.stitches.push({ x: last.x, y: last.y, cmd: TRIM });
        previous.stitches.push({ x: first.x, y: first.y, cmd: JUMP });
      }
      appendStitches(previous.stitches, block.stitches);
      continue;
    }
    merged.push({ ...block, stitches: block.stitches.slice() });
  }
  return merged;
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
