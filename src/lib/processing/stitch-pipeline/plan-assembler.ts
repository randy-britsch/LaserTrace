import type { StitchElement, StitchBlock, Stitch } from './types';
import { STITCH, JUMP, TRIM } from './types';
import type { EmbroiderySettings } from '../../types';
import { hexLuminance, hexSaturation } from './element-factory';
import { RunningStitchElement, type RunningStitchDigitizeOptions } from './elements/running-stitch';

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
    const ordered = preserveSequence ? orientPreservedSequence(objects) : reorderNearestNeighbor(objects);
    const merged: Stitch[] = [];
    const stitchScale = Math.max(1, settings.stitchScaleCompensation ?? 1);
    const directBridgeGap = disableDirectBridges ? 0 : directBridgeMaxMm
      ?? (preserveSequence
      ? EMBROIDERY_TEXT_DIRECT_BRIDGE_MAX
      : settings.flatOutlinedIllustration
      ? FLAT_OUTLINED_ILLUSTRATION_CONNECTOR_MAX * stitchScale
      : settings.artworkStyle === 'cartoon_render' ? 0.15 : 0.5);
    const defaultTrimGap = preserveSequence
      ? Infinity
      : settings.flatOutlinedIllustration
      ? 10 * stitchScale
      : settings.artworkStyle === 'cartoon_render' ? 12 * stitchScale : 3;
    const configuredTrimGap = settings.trimJumpDistanceMm;
    const trimGap = typeof configuredTrimGap === 'number' && Number.isFinite(configuredTrimGap) && configuredTrimGap >= 0
      ? Math.max(directBridgeGap, configuredTrimGap)
      : defaultTrimGap;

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

    const connectorMax = disableDirectBridges ? 0 : settings.flatOutlinedIllustration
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
  if (blocks.length > 1) {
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
