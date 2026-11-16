import { flattenPath, type Point } from './processing/svg-path';

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface SubpathSummary {
  area: number;
  aspectRatio: number;
  bounds: Bounds;
  bboxArea: number;
  fillRatio: number;
  maxDim: number;
  perimeter: number;
}

interface PrimaryPathRegion {
  bounds: Bounds;
  depth: number;
  pathData: string;
}

/** Merge a weak gradient shade only when a logo has one dominant, nearby hue. */
export function collapseSubtleLogoGradient(
  assignment: Uint8Array,
  palette: readonly (readonly number[])[],
  paletteStats: readonly { hue: number | null; saturation: number; luminance: number }[],
  isWhiteIndex: readonly boolean[],
  sourcePixels: Uint8Array,
): boolean {
  const counts = new Array(palette.length).fill(0);
  for (const index of assignment) {
    if (index !== 255 && index < counts.length && !isWhiteIndex[index]) counts[index]++;
  }
  const active = counts.flatMap((count, index) => count > 0 ? [index] : []);
  if (active.length !== 2 || sourcePixels.length < assignment.length * 3) return false;

  const major = counts[active[0]] >= counts[active[1]] ? active[0] : active[1];
  const minor = major === active[0] ? active[1] : active[0];
  if (counts[minor] / (counts[major] + counts[minor]) > 0.22) return false;

  const first = paletteStats[major];
  const second = paletteStats[minor];
  if (!first || !second || first.hue === null || second.hue === null
    || first.saturation < 0.2 || second.saturation < 0.2
    || first.luminance < 20 || second.luminance < 20
    || first.luminance > 215 || second.luminance > 215
    || Math.abs(first.luminance - second.luminance) > 22) return false;
  const hueDifference = Math.abs(first.hue - second.hue) % 360;
  if (Math.min(hueDifference, 360 - hueDifference) > 15) return false;
  const colorDistanceSquared = palette[major].reduce((sum, channel, index) => (
    sum + (channel - palette[minor][index]) ** 2
  ), 0);
  if (colorDistanceSquared > 35 ** 2) return false;

  // A flat accent may use a nearby color deliberately. A gradient shade has
  // many source RGB values even when the quantizer assigns it one thread color.
  const sourceBins = new Uint32Array(32 ** 3);
  let largestBin = 0;
  let largestBinIndex = 0;
  for (let index = 0; index < assignment.length; index++) {
    if (assignment[index] !== minor) continue;
    const offset = index * 3;
    const bin = ((sourcePixels[offset] >> 3) << 10)
      | ((sourcePixels[offset + 1] >> 3) << 5)
      | (sourcePixels[offset + 2] >> 3);
    const count = ++sourceBins[bin];
    if (count > largestBin) { largestBin = count; largestBinIndex = bin; }
  }
  if (largestBin / counts[minor] >= 0.6) {
    const modeColor = [largestBinIndex >> 10, (largestBinIndex >> 5) & 31, largestBinIndex & 31]
      .map(channel => channel * 8 + 4);
    const distanceTo = (colorIndex: number) => modeColor.reduce((sum, channel, index) => (
      sum + (channel - palette[colorIndex][index]) ** 2
    ), 0);
    if (distanceTo(minor) < distanceTo(major)) return false;
  }

  for (let index = 0; index < assignment.length; index++) {
    if (assignment[index] === minor) assignment[index] = major;
  }
  return true;
}

export function preserveBlackRegionSeparationWhileMergingAliases(
  assignment: Uint8Array,
  width: number,
  height: number,
  aliasColorIndices: readonly number[],
  blackIndex: number,
): void {
  const pixelCount = Math.min(assignment.length, width * height);
  if (width <= 0 || height <= 0 || pixelCount === 0 || aliasColorIndices.length === 0) return;

  const blackLabels = new Int32Array(pixelCount);
  blackLabels.fill(-1);
  const queue = new Int32Array(pixelCount);
  const blackNeighbors = new Int32Array(4);
  let componentId = 0;

  for (let seed = 0; seed < pixelCount; seed++) {
    if (assignment[seed] !== blackIndex || blackLabels[seed] !== -1) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = seed;
    blackLabels[seed] = componentId;

    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      const y = Math.floor(index / width);
      blackNeighbors[0] = y > 0 ? index - width : -1;
      blackNeighbors[1] = y + 1 < height ? index + width : -1;
      blackNeighbors[2] = x > 0 ? index - 1 : -1;
      blackNeighbors[3] = x + 1 < width ? index + 1 : -1;
      for (const neighbor of blackNeighbors) {
        if (neighbor < 0 || neighbor >= pixelCount
          || assignment[neighbor] !== blackIndex
          || blackLabels[neighbor] !== -1) continue;
        blackLabels[neighbor] = componentId;
        queue[tail++] = neighbor;
      }
    }
    componentId++;
  }

  const aliasColorMask = new Uint8Array(256);
  for (const aliasColorIndex of aliasColorIndices) {
    if (aliasColorIndex >= 0 && aliasColorIndex < aliasColorMask.length && aliasColorIndex !== blackIndex) {
      aliasColorMask[aliasColorIndex] = 1;
    }
  }

  const visited = new Uint8Array(pixelCount);
  for (let seed = 0; seed < pixelCount; seed++) {
    if (!aliasColorMask[assignment[seed]] || visited[seed]) continue;
    let head = 0;
    let tail = 0;
    const neighboringBlackComponents = new Set<number>();
    queue[tail++] = seed;
    visited[seed] = 1;

    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      const y = Math.floor(index / width);
      for (let dy = -1; dy <= 1; dy++) {
        const neighborY = y + dy;
        if (neighborY < 0 || neighborY >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const neighborX = x + dx;
          if (neighborX < 0 || neighborX >= width) continue;
          const neighbor = neighborY * width + neighborX;
          if (neighbor >= pixelCount) continue;
          const label = blackLabels[neighbor];
          if (label !== -1) neighboringBlackComponents.add(label);
          if (!visited[neighbor] && aliasColorMask[assignment[neighbor]]) {
            visited[neighbor] = 1;
            queue[tail++] = neighbor;
          }
        }
      }
    }

    const replacement = neighboringBlackComponents.size === 1 ? blackIndex : 255;
    for (let index = 0; index < tail; index++) assignment[queue[index]] = replacement;
  }
}

export function collapseDominantNeutralLogoAliases(
  assignment: Uint8Array,
  paletteStats: readonly { luminance: number; saturation: number }[],
  isWhiteIdx: readonly boolean[],
): boolean {
  const counts = new Array(paletteStats.length).fill(0);
  let total = 0;
  for (const color of assignment) {
    if (color === 255 || color >= counts.length) continue;
    counts[color]++;
    total++;
  }
  if (total === 0) return false;

  const neutralInk = paletteStats.map((stats, index) => (
    !isWhiteIdx[index] && stats.saturation < 0.2 && stats.luminance <= 185
  ));
  const neutralTotal = counts.reduce((sum, count, index) => neutralInk[index] ? sum + count : sum, 0);
  if (neutralTotal / total < 0.35) return false;

  let targetIndex = -1;
  for (let index = 0; index < counts.length; index++) {
    if (neutralInk[index] && counts[index] > (targetIndex === -1 ? 0 : counts[targetIndex])) {
      targetIndex = index;
    }
  }
  if (targetIndex === -1) return false;

  const targetCount = counts[targetIndex];
  if (targetCount / neutralTotal < 0.6) return false;

  const aliasIndices = new Set(
    neutralInk
      .map((isNeutral, index) => (
        isNeutral && index !== targetIndex && counts[index] > 0 && counts[index] / targetCount < 0.1
          ? index
          : -1
      ))
      .filter(index => index !== -1),
  );
  if (aliasIndices.size === 0) return false;

  for (let index = 0; index < assignment.length; index++) {
    if (aliasIndices.has(assignment[index])) assignment[index] = targetIndex;
  }
  return true;
}

function extractPathD(pathElement: string): string | null {
  return pathElement.match(/\bd\s*=\s*"([^"]*)"/i)?.[1] ?? null;
}

function splitSvgSubpaths(d: string): string[] {
  return d.split(/(?=M)/g).map(part => part.trim()).filter(Boolean);
}

function polygonArea(points: readonly Point[]): number {
  let area = 0;
  for (let index = 0; index < points.length - 1; index++) {
    area += points[index].x * points[index + 1].y - points[index + 1].x * points[index].y;
  }
  return area / 2;
}

function polylinePerimeter(points: readonly Point[]): number {
  let perimeter = 0;
  for (let index = 1; index < points.length; index++) {
    perimeter += Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y);
  }
  return perimeter;
}

function summarizeSubpath(d: string): SubpathSummary | null {
  const points = flattenPath(d, 0.75).flat();
  if (points.length < 4) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }

  const bboxW = maxX - minX;
  const bboxH = maxY - minY;
  const bboxArea = bboxW * bboxH;
  if (bboxW <= 0 || bboxH <= 0 || bboxArea <= 0) return null;

  const area = Math.abs(polygonArea(points));
  const perimeter = polylinePerimeter(points);
  const maxDim = Math.max(bboxW, bboxH);
  const minDim = Math.max(0.001, Math.min(bboxW, bboxH));
  return {
    area,
    aspectRatio: maxDim / minDim,
    bounds: { minX, minY, maxX, maxY },
    bboxArea,
    fillRatio: area / bboxArea,
    maxDim,
    perimeter,
  };
}

function polygonCentroid(points: readonly Point[]): Point {
  const area = polygonArea(points);
  if (Math.abs(area) < 1e-9) {
    return {
      x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
      y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
    };
  }

  let x = 0;
  let y = 0;
  for (let index = 0; index < points.length - 1; index++) {
    const current = points[index];
    const next = points[index + 1];
    const cross = current.x * next.y - next.x * current.y;
    x += (current.x + next.x) * cross;
    y += (current.y + next.y) * cross;
  }
  const factor = 1 / (6 * area);
  return { x: x * factor, y: y * factor };
}

function pointInPolygon(point: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const current = polygon[index];
    const prior = polygon[previous];
    if ((current.y > point.y) === (prior.y > point.y)) continue;
    const xAtY = ((prior.x - current.x) * (point.y - current.y)) / (prior.y - current.y) + current.x;
    if (point.x < xAtY) inside = !inside;
  }
  return inside;
}

function pointsToClosedPathData(points: readonly Point[]): string {
  return points.length === 0
    ? ''
    : `M ${points.map(point => `${point.x} ${point.y}`).join(' L ')} Z`;
}

function paddedBoundsContainMostOfBounds(bounds: Bounds, container: Bounds, padding: number, minRatio: number): boolean {
  const minX = Math.max(bounds.minX, container.minX - padding);
  const minY = Math.max(bounds.minY, container.minY - padding);
  const maxX = Math.min(bounds.maxX, container.maxX + padding);
  const maxY = Math.min(bounds.maxY, container.maxY + padding);
  const overlapWidth = Math.max(0, maxX - minX);
  const overlapHeight = Math.max(0, maxY - minY);
  const boundsArea = Math.max(1, (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY));
  return (overlapWidth * overlapHeight) / boundsArea >= minRatio;
}

function collectPrimaryPathRegions(pathElements: readonly string[]): PrimaryPathRegion[] {
  const rings = pathElements.flatMap(pathElement => {
    const d = extractPathD(pathElement);
    return d ? splitSvgSubpaths(d) : [];
  }).flatMap(pathData => flattenPath(pathData, 0.75)
    .filter(points => points.length >= 4)
    .map(points => ({ points, pathData, area: Math.abs(polygonArea(points)) })));

  return rings.flatMap(ring => {
    const probe = polygonCentroid(ring.points);
    const depth = rings.filter(candidate => (
      candidate !== ring
      && candidate.area > ring.area
      && pointInPolygon(probe, candidate.points)
    )).length;
    const summary = summarizeSubpath(pointsToClosedPathData(ring.points));
    return summary ? [{ bounds: summary.bounds, depth, pathData: ring.pathData }] : [];
  });
}

export function shouldDiscardBroadSourceInkComponent(
  isBroadComponent: boolean,
  hasProtectedFeatureInk: boolean,
  isFlatOutlinedIllustration: boolean,
): boolean {
  return isBroadComponent && !hasProtectedFeatureInk && !isFlatOutlinedIllustration;
}

export function reconcileRecoveredDetailsWithCounters(
  primaryPathElements: readonly string[],
  recoveredPathElements: readonly string[],
): string[] {
  const primaryRegions = collectPrimaryPathRegions(primaryPathElements);
  const counterRegions = primaryRegions.filter(region => region.depth % 2 === 1);
  const primaryGlyphRegions = primaryRegions.filter(region => region.depth % 2 === 0);
  return recoveredPathElements.flatMap(pathElement => {
    const d = extractPathD(pathElement);
    const summary = d ? summarizeSubpath(d) : null;
    if (!summary) return [pathElement];

    if (counterRegions.some(counter => (
      paddedBoundsContainMostOfBounds(summary.bounds, counter.bounds, 1, 0.9)
    ))) return [];

    const duplicatesPrimaryGlyph = primaryGlyphRegions.some(region => {
      const width = region.bounds.maxX - region.bounds.minX;
      const height = region.bounds.maxY - region.bounds.minY;
      return width <= height * 3
        && paddedBoundsContainMostOfBounds(summary.bounds, region.bounds, 2, 0.8)
        && paddedBoundsContainMostOfBounds(region.bounds, summary.bounds, 2, 0.8);
    });
    return duplicatesPrimaryGlyph ? [] : [pathElement];
  });
}

export function isCompactCartoonSourceOutlinePath(pathElement: string, imageWidth: number, imageHeight: number): boolean {
  const d = extractPathD(pathElement);
  if (!d) return false;

  const summary = summarizeSubpath(d);
  if (!summary) return false;

  const minImageDim = Math.min(imageWidth, imageHeight);
  return summary.maxDim >= minImageDim * 0.14
    && summary.maxDim <= minImageDim * 0.24
    && summary.aspectRatio <= 2.5;
}
