import { fillSmallMaskHoles, removeSmallMaskComponents } from './color-trace-cleanup';

/**
 * White-backed multicolor lettering: thin strokes whose colors are mostly
 * anti-aliasing ramps between white fabric and a few solid inks. A nearest-
 * palette classifier assigns those ramps to unrelated mid-tones and the generic
 * logo component cleanup then deletes the resulting one-letter fragments. These
 * helpers instead project every pixel from white toward a small set of ink
 * anchors, keep small letter-sized components, and thicken strokes by a pixel so
 * they remain sewable.
 */

const REFERENCE_MAX_DIMENSION = 1400;
const BACKGROUND_MIN_CHANNEL = 232;
const MIN_BACKGROUND_FRACTION = 0.55;
const LOOSE_INK_DISTANCE = 45;
const MAX_ANCHORS = 5;
const DIRECTION_MIN_DISTANCE = 60;
const DIRECTION_CELL = 0.03;
const MIN_DIRECTION_SHARE = 0.04;
const MIN_DIRECTION_SEPARATION = 0.18;
const ANCHOR_MIN_PIXELS = 200;
const SOLID_PERCENTILE = 0.5;
const SAME_INK_RAMP_RESIDUAL = 40;
const MIN_FRAGMENT_COMPONENTS = 80;
const MIN_FRAGMENT_SHARE = 0.15;
const BROAD_INK_SHARE = 0.6;
const MIN_OPACITY = 0.28;
const MAX_RESIDUAL_SCORE = 1100;

export interface ThinInkAnchor {
  rgb: [number, number, number];
  hex: string;
  /** Lighter shades of the same ink; they are sewn with this anchor's thread. */
  shades: Array<[number, number, number]>;
}

function toHex(rgb: readonly number[]): string {
  return `#${rgb.map(channel => channel.toString(16).padStart(2, '0')).join('')}`;
}

function distanceFromWhite(rgb: readonly number[]): number {
  return Math.hypot(255 - rgb[0], 255 - rgb[1], 255 - rgb[2]);
}

/** Distance from `color` to the straight ramp between white and `ink`. */
function residualFromWhiteRamp(color: readonly number[], ink: readonly number[]): number {
  const delta = ink.map(channel => channel - 255);
  const offset = color.map(channel => channel - 255);
  const lengthSq = delta.reduce((sum, value) => sum + value * value, 0);
  const opacity = Math.max(0, Math.min(1, offset.reduce((sum, value, c) => sum + value * delta[c], 0) / lengthSq));
  return Math.hypot(...offset.map((value, c) => value - opacity * delta[c]));
}

function luminanceOf(rgb: readonly number[]): number {
  return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
}

/** Component size below which the generic flat-logo cleanup discards ink. */
export function genericLogoComponentThreshold(width: number, height: number): number {
  return Math.max(16, Math.round(width * height * 0.00045));
}

/** Pixel counts are authored at a 1400 px longest side; scale them for other sizes. */
function scaledPixels(base: number, width: number, height: number, floor: number): number {
  const scale = Math.max(width, height) / REFERENCE_MAX_DIMENSION;
  return Math.max(floor, Math.round(base * scale * scale));
}

function labelComponents(isInk: Uint8Array, width: number, height: number): { sizes: number[] } {
  const visited = new Uint8Array(isInk.length);
  const stack: number[] = [];
  const sizes: number[] = [];
  for (let seed = 0; seed < isInk.length; seed++) {
    if (!isInk[seed] || visited[seed]) continue;
    let size = 0;
    stack.push(seed);
    visited[seed] = 1;
    while (stack.length > 0) {
      const current = stack.pop() as number;
      size++;
      const x = current % width;
      const y = (current - x) / width;
      if (x > 0 && isInk[current - 1] && !visited[current - 1]) { visited[current - 1] = 1; stack.push(current - 1); }
      if (x + 1 < width && isInk[current + 1] && !visited[current + 1]) { visited[current + 1] = 1; stack.push(current + 1); }
      if (y > 0 && isInk[current - width] && !visited[current - width]) { visited[current - width] = 1; stack.push(current - width); }
      if (y + 1 < height && isInk[current + width] && !visited[current + width]) { visited[current + width] = 1; stack.push(current + width); }
    }
    sizes.push(size);
  }
  return { sizes };
}

/**
 * Anti-aliasing keeps a pixel's direction away from white constant while its
 * opacity changes, so ink hue is read from that direction and the solid color
 * from the most opaque pixels in each direction cluster.
 */
function findInkAnchors(
  pixels: Uint8Array,
  isInk: Uint8Array,
  pixelCount: number,
): Array<{ rgb: [number, number, number]; count: number; shades: Array<[number, number, number]> }> {
  const cells = new Map<number, number>();
  const directionOf = (i: number): [number, number, number] | null => {
    const dr = 255 - pixels[i * 3];
    const dg = 255 - pixels[i * 3 + 1];
    const db = 255 - pixels[i * 3 + 2];
    const distance = Math.hypot(dr, dg, db);
    if (distance < DIRECTION_MIN_DISTANCE) return null;
    return [dr / distance, dg / distance, distance];
  };
  const cellKey = (u: number, v: number) => Math.round(u / DIRECTION_CELL) * 4096 + Math.round(v / DIRECTION_CELL);
  let counted = 0;
  for (let i = 0; i < pixelCount; i++) {
    if (!isInk[i]) continue;
    const direction = directionOf(i);
    if (!direction) continue;
    const key = cellKey(direction[0], direction[1]);
    cells.set(key, (cells.get(key) ?? 0) + 1);
    counted++;
  }
  const smoothed = [...cells.keys()].map(key => {
    const u = Math.round(key / 4096);
    const v = key - u * 4096;
    let total = 0;
    for (let du = -1; du <= 1; du++) for (let dv = -1; dv <= 1; dv++) {
      total += cells.get((u + du) * 4096 + (v + dv)) ?? 0;
    }
    return { u: u * DIRECTION_CELL, v: v * DIRECTION_CELL, total };
  }).sort((a, b) => b.total - a.total);

  const centers: Array<{ u: number; v: number }> = [];
  for (const cell of smoothed) {
    if (cell.total < counted * MIN_DIRECTION_SHARE || centers.length >= MAX_ANCHORS) break;
    if (centers.some(center => Math.hypot(center.u - cell.u, center.v - cell.v) < MIN_DIRECTION_SEPARATION)) continue;
    centers.push({ u: cell.u, v: cell.v });
  }

  const members = centers.map(() => [] as Array<{ i: number; distance: number }>);
  for (let i = 0; i < pixelCount; i++) {
    if (!isInk[i]) continue;
    const direction = directionOf(i);
    if (!direction) continue;
    let nearest = -1;
    let nearestDistance = MIN_DIRECTION_SEPARATION * 0.8;
    for (let c = 0; c < centers.length; c++) {
      const separation = Math.hypot(centers[c].u - direction[0], centers[c].v - direction[1]);
      if (separation < nearestDistance) {
        nearest = c;
        nearestDistance = separation;
      }
    }
    if (nearest >= 0) members[nearest].push({ i, distance: direction[2] });
  }
  const anchors = members.flatMap(cluster => {
    if (cluster.length < ANCHOR_MIN_PIXELS) return [];
    cluster.sort((a, b) => b.distance - a.distance);
    const solid = cluster.slice(0, Math.max(20, Math.round(cluster.length * SOLID_PERCENTILE)));
    const sum = [0, 0, 0];
    for (const { i } of solid) for (let c = 0; c < 3; c++) sum[c] += pixels[i * 3 + c];
    const rgb = sum.map(value => Math.round(value / solid.length)) as [number, number, number];
    return [{ rgb, count: cluster.length }];
  });
  // A lighter shade of the same ink sits on the darker anchor's white ramp.
  const darkerOwner = (index: number): number => anchors.findIndex((other, otherIndex) => (
    otherIndex !== index
    && distanceFromWhite(other.rgb) > distanceFromWhite(anchors[index].rgb)
    && residualFromWhiteRamp(anchors[index].rgb, other.rgb) < SAME_INK_RAMP_RESIDUAL
  ));
  const resolveOwner = (index: number): number => {
    let owner = darkerOwner(index);
    while (owner >= 0 && darkerOwner(owner) >= 0) owner = darkerOwner(owner);
    return owner;
  };
  return anchors.flatMap((anchor, index) => resolveOwner(index) >= 0 ? [] : [{
    rgb: anchor.rgb,
    count: anchor.count,
    shades: anchors.filter((_, other) => other !== index && resolveOwner(other) === index).map(other => other.rgb),
  }]);
}

/**
 * Detect white-backed artwork made of a few inks whose area is dominated by
 * letter-sized fragments the generic component cleanup would remove. Returns
 * the ink anchors, or null when the artwork should stay on the established
 * classifier path.
 */
export function inferWhiteBackedThinInkAnchors(
  pixels: Uint8Array,
  alphaMask: Uint8Array,
  width: number,
  height: number,
): ThinInkAnchor[] | null {
  const pixelCount = width * height;
  if (pixelCount === 0 || alphaMask.length !== pixelCount || pixels.length < pixelCount * 3) return null;

  const isInk = new Uint8Array(pixelCount);
  let background = 0;
  let ink = 0;
  for (let i = 0; i < pixelCount; i++) {
    const r = pixels[i * 3];
    const g = pixels[i * 3 + 1];
    const b = pixels[i * 3 + 2];
    if (alphaMask[i] < 128 || Math.min(r, g, b) >= BACKGROUND_MIN_CHANNEL) {
      background++;
      continue;
    }
    if (Math.hypot(255 - r, 255 - g, 255 - b) < LOOSE_INK_DISTANCE) continue;
    isInk[i] = 1;
    ink++;
  }
  if (background / pixelCount < MIN_BACKGROUND_FRACTION || ink < pixelCount * 0.01 || ink > pixelCount * 0.4) return null;

  const found = findInkAnchors(pixels, isInk, pixelCount);
  if (found.length < 2) return null;
  const anchors = found.map(anchor => ({ rgb: anchor.rgb, hex: toHex(anchor.rgb), shades: anchor.shades }));

  const projected = projectOntoAnchors(pixels, alphaMask, anchors);
  const genericThreshold = genericLogoComponentThreshold(width, height);
  const minFragment = scaledPixels(8, width, height, 3);
  let projectedArea = 0;
  let fragmentCount = 0;
  let fragmentArea = 0;
  for (let c = 0; c < anchors.length; c++) {
    const colorMask = new Uint8Array(pixelCount);
    for (let i = 0; i < pixelCount; i++) if (projected[i] === c) colorMask[i] = 1;
    for (const size of labelComponents(colorMask, width, height).sizes) {
      projectedArea += size;
      if (size < minFragment || size >= genericThreshold) continue;
      fragmentCount++;
      fragmentArea += size;
    }
  }
  if (projectedArea === 0 || fragmentCount < scaledPixels(MIN_FRAGMENT_COMPONENTS, width, height, 40)
    || fragmentArea / projectedArea < MIN_FRAGMENT_SHARE) return null;
  return anchors;
}

function projectOntoAnchors(
  pixels: Uint8Array,
  alphaMask: Uint8Array,
  anchors: readonly ThinInkAnchor[],
): Uint8Array {
  const pixelCount = alphaMask.length;
  const result = new Uint8Array(pixelCount).fill(255);
  const references = anchors.flatMap((anchor, index) => [anchor.rgb, ...anchor.shades].map(rgb => ({ rgb, index })));
  const deltas = references.map(({ rgb }) => rgb.map(channel => channel - 255));
  const lengthsSq = deltas.map(delta => delta.reduce((sum, value) => sum + value * value, 0));
  for (let i = 0; i < pixelCount; i++) {
    if (alphaMask[i] < 128) continue;
    const dr = pixels[i * 3] - 255;
    const dg = pixels[i * 3 + 1] - 255;
    const db = pixels[i * 3 + 2] - 255;
    let best = 255;
    let bestScore = Infinity;
    for (let c = 0; c < references.length; c++) {
      const delta = deltas[c];
      const opacity = Math.max(0, Math.min(1, (dr * delta[0] + dg * delta[1] + db * delta[2]) / lengthsSq[c]));
      if (opacity < MIN_OPACITY) continue;
      const residual = (dr - opacity * delta[0]) ** 2 + (dg - opacity * delta[1]) ** 2 + (db - opacity * delta[2]) ** 2;
      const score = residual + (1 - opacity) * 10;
      if (score < bestScore) {
        best = references[c].index;
        bestScore = score;
      }
    }
    if (bestScore <= MAX_RESIDUAL_SCORE) result[i] = best;
  }
  return result;
}

/** Pixels not covered by any (2r+1)-square lying entirely inside their own ink. */
function thinStrokePixels(assignment: Uint8Array, width: number, height: number, radius = 2): Uint8Array {
  const pixelCount = width * height;
  const eroded = new Uint8Array(pixelCount);
  for (let y = radius; y < height - radius; y++) {
    for (let x = radius; x < width - radius; x++) {
      const color = assignment[y * width + x];
      if (color === 255) continue;
      let solid = true;
      for (let dy = -radius; dy <= radius && solid; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (assignment[(y + dy) * width + x + dx] !== color) { solid = false; break; }
        }
      }
      if (solid) eroded[y * width + x] = 1;
    }
  }
  const thick = new Uint8Array(pixelCount);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!eroded[y * width + x]) continue;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const ny = y + dy;
          const nx = x + dx;
          if (ny >= 0 && ny < height && nx >= 0 && nx < width) thick[ny * width + nx] = 1;
        }
      }
    }
  }
  const thin = new Uint8Array(pixelCount);
  for (let i = 0; i < pixelCount; i++) if (assignment[i] !== 255 && !thick[i]) thin[i] = 1;
  return thin;
}

/**
 * Assign each pixel to an anchor index (or 255 for fabric), removing speckle,
 * thickening thin strokes by one pixel into free fabric, and dropping speckle
 * from inks that form broad shapes.
 */
export function classifyWhiteBackedThinInk(
  pixels: Uint8Array,
  alphaMask: Uint8Array,
  anchors: readonly ThinInkAnchor[],
  width: number,
  height: number,
): Uint8Array {
  const pixelCount = width * height;
  const projected = projectOntoAnchors(pixels, alphaMask, anchors);
  const minComponent = scaledPixels(8, width, height, 3);
  const result = new Uint8Array(pixelCount).fill(255);

  for (let c = 0; c < anchors.length; c++) {
    const mask = new Uint8Array(pixelCount).fill(255);
    for (let i = 0; i < pixelCount; i++) if (projected[i] === c) mask[i] = 0;
    removeSmallMaskComponents(mask, width, height, minComponent);
    fillSmallMaskHoles(mask, width, height, 2);
    for (let i = 0; i < pixelCount; i++) {
      if (mask[i] === 0 && result[i] === 255) result[i] = c;
    }
  }

  // Only strokes thinner than the erosion radius are thickened; broad shapes
  // keep their traced outline so they are not bloated.
  const thin = thinStrokePixels(result, width, height);
  const thickened = Uint8Array.from(result);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      if (result[index] !== 255 || alphaMask[index] < 128) continue;
      let winner = 255;
      let winnerVotes = 0;
      const votes = new Map<number, number>();
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const neighbor = result[ny * width + nx];
          if (neighbor === 255 || !thin[ny * width + nx]) continue;
          const count = (votes.get(neighbor) ?? 0) + 1;
          votes.set(neighbor, count);
          if (count > winnerVotes || (count === winnerVotes && neighbor < winner)) {
            winner = neighbor;
            winnerVotes = count;
          }
        }
      }
      thickened[index] = winner;
    }
  }

  // Textured broad shapes (watercolor leaves, brush fills) shed speckle that
  // letters never do, so a larger fragment filter applies only to inks whose
  // area is mostly in large components.
  const broadThreshold = genericLogoComponentThreshold(width, height);
  const speckle = scaledPixels(60, width, height, 12);
  for (let c = 0; c < anchors.length; c++) {
    const mask = new Uint8Array(pixelCount).fill(255);
    let area = 0;
    for (let i = 0; i < pixelCount; i++) if (thickened[i] === c) { mask[i] = 0; area++; }
    if (area === 0) continue;
    const broadMask = Uint8Array.from(mask);
    removeSmallMaskComponents(broadMask, width, height, broadThreshold);
    let broadArea = 0;
    for (let i = 0; i < pixelCount; i++) if (broadMask[i] === 0) broadArea++;
    if (broadArea / area < BROAD_INK_SHARE) continue;
    removeSmallMaskComponents(mask, width, height, speckle);
    for (let i = 0; i < pixelCount; i++) {
      if (thickened[i] === c && mask[i] !== 0) thickened[i] = 255;
    }
  }
  return thickened;
}

/** Sew the largest-area ink first, then lighter threads before darker ones. */
export function orderThinInkThreads(
  anchors: readonly ThinInkAnchor[],
  assignment: Uint8Array,
): string[] {
  const counts = new Array(anchors.length).fill(0);
  for (const color of assignment) if (color !== 255) counts[color]++;
  const present = anchors.map((anchor, index) => ({ anchor, index })).filter(({ index }) => counts[index] > 0);
  if (present.length === 0) return [];
  const dominant = present.reduce((best, entry) => counts[entry.index] > counts[best.index] ? entry : best);
  const rest = present.filter(entry => entry !== dominant)
    .sort((a, b) => luminanceOf(b.anchor.rgb) - luminanceOf(a.anchor.rgb));
  return [dominant, ...rest].map(({ anchor }) => anchor.hex);
}
