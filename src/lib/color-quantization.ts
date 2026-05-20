export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.substring(0, 2), 16),
    parseInt(h.substring(2, 4), 16),
    parseInt(h.substring(4, 6), 16),
  ];
}

export function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

export function colorDistanceSq(
  r1: number, g1: number, b1: number,
  r2: number, g2: number, b2: number,
): number {
  const rmean = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return (2 + rmean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rmean) / 256) * db * db;
}

export function simpleColorDistanceSq(
  r1: number, g1: number, b1: number,
  r2: number, g2: number, b2: number,
): number {
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return dr * dr + dg * dg + db * db;
}

export type RgbColor = readonly [number, number, number];

type DominantChannel = 0 | 1 | 2 | -1;

interface ColorStats {
  chroma: number;
  hue: number | null;
  luminance: number;
  saturation: number;
}

interface PaletteClassifierEntry extends ColorStats {
  color: RgbColor;
  dominant: DominantChannel;
  isDarkAchromatic: boolean;
  isChromatic: boolean;
}

interface TracePaletteEntry extends ColorStats {
  color: RgbColor;
  count: number;
  index: number;
  isChromatic: boolean;
  isDarkAchromatic: boolean;
  ratio: number;
}

function getColorStats(r: number, g: number, b: number): ColorStats {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const chroma = mx - mn;
  const saturation = mx > 0 ? chroma / mx : 0;
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  let hue: number | null = null;

  if (chroma > 0) {
    if (mx === r) {
      hue = (60 * ((g - b) / chroma) + 360) % 360;
    } else if (mx === g) {
      hue = 60 * ((b - r) / chroma + 2);
    } else {
      hue = 60 * ((r - g) / chroma + 4);
    }
  }

  return { chroma, hue, luminance, saturation };
}

function getDominantChannel(r: number, g: number, b: number, stats: ColorStats): DominantChannel {
  if (stats.saturation < 0.15 || stats.chroma < 8) return -1;
  if (r >= g && r >= b) return 0;
  if (g >= b) return 1;
  return 2;
}

function getPixelDominantChannel(r: number, g: number, b: number): DominantChannel {
  if (r >= g && r >= b) return 0;
  if (g >= b) return 1;
  return 2;
}

function hasChromaticIntent(stats: ColorStats): boolean {
  if (stats.saturation > 0.2) return true;
  if (stats.saturation <= 0.05) return false;

  // At low luminance a meaningful hue tint can be only a few RGB units wide.
  // Require progressively more absolute chroma as brightness rises so neutral
  // grey/black line art stays achromatic while shadowed cartoon colors keep
  // their original color family.
  if (stats.luminance < 64) return stats.chroma >= 2;
  if (stats.luminance < 96) return stats.chroma >= 4;
  return stats.chroma > 8;
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return Math.min(diff, 360 - diff);
}

function getHueWeightedScore(
  r: number,
  g: number,
  b: number,
  pixelHue: number,
  entry: PaletteClassifierEntry,
): number {
  const [er, eg, eb] = entry.color;
  const huePenalty = entry.hue === null ? 180 : hueDistance(pixelHue, entry.hue);
  return huePenalty * 5000 + colorDistanceSq(r, g, b, er, eg, eb) * 0.15;
}

export function createPaletteClassifier(palette: readonly RgbColor[]): (r: number, g: number, b: number) => number {
  const entries: PaletteClassifierEntry[] = palette.map((color) => {
    const [r, g, b] = color;
    const stats = getColorStats(r, g, b);
    return {
      ...stats,
      color,
      dominant: getDominantChannel(r, g, b, stats),
      isDarkAchromatic: stats.luminance < 60 && stats.saturation < 0.2,
      isChromatic: stats.saturation >= 0.15 && stats.chroma >= 8,
    };
  });
  const whiteIdx = palette.findIndex(([r, g, b]) => r > 240 && g > 240 && b > 240);

  return (r: number, g: number, b: number) => {
    const pixelStats = getColorStats(r, g, b);
    if (whiteIdx !== -1 && pixelStats.luminance >= 225 && pixelStats.saturation < 0.12) {
      return whiteIdx;
    }

    const isChromaticPixel = hasChromaticIntent(pixelStats);
    const pxDominant = isChromaticPixel ? getPixelDominantChannel(r, g, b) : -1;

    let bestHueIdx = -1;
    let bestHueScore = Infinity;
    let bestChromaticIdx = -1;
    let bestChromaticDist = Infinity;
    let bestAchromaticIdx = -1;
    let bestAchromaticDist = Infinity;
    let bestNonDarkIdx = -1;
    let bestNonDarkDist = Infinity;
    let bestAnyIdx = 0;
    let bestAnyDist = Infinity;

    for (let c = 0; c < entries.length; c++) {
      const entry = entries[c];
      const [er, eg, eb] = entry.color;
      const dist = colorDistanceSq(r, g, b, er, eg, eb);

      if (dist < bestAnyDist) {
        bestAnyDist = dist;
        bestAnyIdx = c;
      }

      if (!entry.isDarkAchromatic && dist < bestNonDarkDist) {
        bestNonDarkDist = dist;
        bestNonDarkIdx = c;
      }

      if (entry.isChromatic && dist < bestChromaticDist) {
        bestChromaticDist = dist;
        bestChromaticIdx = c;
      }

      if (!entry.isChromatic && !entry.isDarkAchromatic && dist < bestAchromaticDist) {
        bestAchromaticDist = dist;
        bestAchromaticIdx = c;
      }

      if (
        isChromaticPixel
        && pixelStats.hue !== null
        && entry.isChromatic
        && entry.dominant === pxDominant
      ) {
        const score = getHueWeightedScore(r, g, b, pixelStats.hue, entry);
        if (score < bestHueScore) {
          bestHueScore = score;
          bestHueIdx = c;
        }
      }
    }

    if (!isChromaticPixel) return bestAnyIdx;
    if (pixelStats.saturation < 0.2 && pxDominant !== 0 && bestAchromaticIdx !== -1) {
      return bestAchromaticIdx;
    }
    if (bestHueIdx !== -1) return bestHueIdx;
    if (bestNonDarkIdx !== -1) return bestNonDarkIdx;
    if (bestChromaticIdx !== -1) return bestChromaticIdx;
    return bestAnyIdx;
  };
}

export function classifyPixelToPalette(
  r: number,
  g: number,
  b: number,
  palette: readonly RgbColor[],
): number {
  return createPaletteClassifier(palette)(r, g, b);
}

export function isLikelyFlatColorCartoonTrace(
  palette: readonly RgbColor[],
  pixelCounts: readonly number[],
  totalOpaque: number,
): boolean {
  if (totalOpaque <= 0) return false;

  let darkAchromaticPixels = 0;
  let chromaticPixels = 0;
  let whitePixels = 0;
  let chromaticPaletteEntries = 0;
  const significantChromaticEntries: ColorStats[] = [];

  for (let i = 0; i < palette.length; i++) {
    const [r, g, b] = palette[i];
    const stats = getColorStats(r, g, b);
    const count = pixelCounts[i] ?? 0;
    const ratio = count / totalOpaque;

    if (stats.luminance < 45 && stats.saturation < 0.2) {
      darkAchromaticPixels += count;
    }
    if (stats.saturation >= 0.2 && stats.chroma >= 24) {
      chromaticPixels += count;
      chromaticPaletteEntries++;
      if (ratio >= 0.04) {
        significantChromaticEntries.push(stats);
      }
    }
    if (r > 240 && g > 240 && b > 240) {
      whitePixels += count;
    }
  }

  const darkRatio = darkAchromaticPixels / totalOpaque;
  const chromaticRatio = chromaticPixels / totalOpaque;
  const whiteRatio = whitePixels / totalOpaque;

  for (let i = 0; i < significantChromaticEntries.length; i++) {
    for (let j = i + 1; j < significantChromaticEntries.length; j++) {
      const a = significantChromaticEntries[i];
      const b = significantChromaticEntries[j];
      if (a.hue === null || b.hue === null) continue;
      if (hueDistance(a.hue, b.hue) <= 22 && Math.abs(a.luminance - b.luminance) >= 30) {
        return false;
      }
    }
  }

  return darkRatio >= 0.05
    && darkRatio <= 0.3
    && chromaticRatio >= 0.2
    && (whiteRatio >= 0.005 || chromaticPaletteEntries >= 2);
}

function getTracePaletteEntries(
  palette: readonly RgbColor[],
  pixelCounts: readonly number[],
  totalOpaque: number,
): TracePaletteEntry[] {
  return palette.map((color, index) => {
    const [r, g, b] = color;
    const stats = getColorStats(r, g, b);
    const count = pixelCounts[index] ?? 0;

    return {
      ...stats,
      color,
      count,
      index,
      isChromatic: stats.saturation >= 0.15 && stats.chroma >= 16,
      isDarkAchromatic: stats.luminance < 55 && stats.saturation < 0.2,
      ratio: totalOpaque > 0 ? count / totalOpaque : 0,
    };
  });
}

function hasSameHueShadedFamily(
  entries: readonly TracePaletteEntry[],
  {
    hueTolerance = 24,
    minLuminanceDelta = 28,
    minRatio = 0.025,
  }: {
    hueTolerance?: number;
    minLuminanceDelta?: number;
    minRatio?: number;
  } = {},
): boolean {
  const chromatic = entries.filter(entry =>
    entry.isChromatic
    && entry.hue !== null
    && entry.ratio >= minRatio
  );

  for (let i = 0; i < chromatic.length; i++) {
    for (let j = i + 1; j < chromatic.length; j++) {
      const a = chromatic[i];
      const b = chromatic[j];
      if (a.hue === null || b.hue === null) continue;
      if (
        hueDistance(a.hue, b.hue) <= hueTolerance
        && Math.abs(a.luminance - b.luminance) >= minLuminanceDelta
      ) {
        return true;
      }
    }
  }

  return false;
}

function countHueFamilies(entries: readonly TracePaletteEntry[], hueTolerance = 34): number {
  const familyHues: number[] = [];

  for (const entry of entries) {
    if (!entry.isChromatic || entry.hue === null || entry.ratio < 0.025) continue;
    const existing = familyHues.find(hue => hueDistance(hue, entry.hue as number) <= hueTolerance);
    if (existing === undefined) {
      familyHues.push(entry.hue);
    }
  }

  return familyHues.length;
}

export function isLikelyLogoOrFlatGraphicTrace(
  palette: readonly RgbColor[],
  pixelCounts: readonly number[],
  totalOpaque: number,
): boolean {
  if (totalOpaque <= 0) return false;

  const entries = getTracePaletteEntries(palette, pixelCounts, totalOpaque);
  const significant = entries.filter(entry => entry.ratio >= 0.015);
  const significantCoverage = significant.reduce((sum, entry) => sum + entry.ratio, 0);
  const chromaticRatio = entries.reduce((sum, entry) => sum + (entry.isChromatic ? entry.ratio : 0), 0);
  const darkRatio = entries.reduce((sum, entry) => sum + (entry.isDarkAchromatic ? entry.ratio : 0), 0);

  if (significant.length > 9 || significantCoverage < 0.78) return false;
  if (chromaticRatio < 0.06 && darkRatio < 0.06) return false;
  if (hasSameHueShadedFamily(entries)) return false;

  return true;
}

export function isLikelyCartoonRenderTrace(
  palette: readonly RgbColor[],
  pixelCounts: readonly number[],
  totalOpaque: number,
): boolean {
  if (totalOpaque <= 0) return false;
  if (isLikelyFlatColorCartoonTrace(palette, pixelCounts, totalOpaque)) return false;

  const entries = getTracePaletteEntries(palette, pixelCounts, totalOpaque);
  const chromaticRatio = entries.reduce((sum, entry) => sum + (entry.isChromatic ? entry.ratio : 0), 0);
  const significantCoverage = entries
    .filter(entry => entry.ratio >= 0.015)
    .reduce((sum, entry) => sum + entry.ratio, 0);

  return chromaticRatio >= 0.3
    && significantCoverage >= 0.65
    && countHueFamilies(entries) <= 5
    && hasSameHueShadedFamily(entries, {
      hueTolerance: 28,
      minLuminanceDelta: 24,
      minRatio: 0.02,
    });
}

export function createCartoonRenderPaletteMap(
  palette: readonly RgbColor[],
  pixelCounts: readonly number[],
  totalOpaque: number,
): number[] {
  const map = palette.map((_, index) => index);
  if (totalOpaque <= 0) return map;

  const entries = getTracePaletteEntries(palette, pixelCounts, totalOpaque);
  const parent = palette.map((_, index) => index);
  const find = (index: number): number => {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]];
      index = parent[index];
    }
    return index;
  };
  const union = (a: number, b: number) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent[rootB] = rootA;
  };

  for (let i = 0; i < entries.length; i++) {
    const a = entries[i];
    if (!a.isChromatic || a.hue === null || a.ratio < 0.008) continue;

    for (let j = i + 1; j < entries.length; j++) {
      const b = entries[j];
      if (!b.isChromatic || b.hue === null || b.ratio < 0.008) continue;
      if (a.ratio + b.ratio < 0.04) continue;
      if (hueDistance(a.hue, b.hue) <= 24) {
        union(a.index, b.index);
      }
    }
  }

  const groups = new Map<number, TracePaletteEntry[]>();
  for (const entry of entries) {
    const root = find(entry.index);
    const group = groups.get(root);
    if (group) {
      group.push(entry);
    } else {
      groups.set(root, [entry]);
    }
  }

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const groupRatio = group.reduce((sum, entry) => sum + entry.ratio, 0);
    if (groupRatio < 0.04) continue;

    let representative = group[0];
    for (const entry of group) {
      if (entry.count > representative.count) {
        representative = entry;
      }
    }
    for (const entry of group) {
      map[entry.index] = representative.index;
    }
  }

  return map;
}

export function applyPaletteIndexMap(assignment: Uint8Array, paletteMap: readonly number[]): void {
  for (let i = 0; i < assignment.length; i++) {
    const color = assignment[i];
    if (color === 255) continue;
    assignment[i] = paletteMap[color] ?? color;
  }
}

export interface DominantColorOptions {
  mergeThreshold?: number;
  maxColors?: number;
  whiteMinRatio?: number;
}

export function shouldSkipNearWhitePixel(
  r: number,
  g: number,
  b: number,
  options: {
    hasWhiteThread: boolean;
    preserveOpaqueNearWhite: boolean;
    threshold?: number;
  },
): boolean {
  const threshold = options.threshold ?? 240;
  if (options.hasWhiteThread || options.preserveOpaqueNearWhite) return false;
  return r > threshold && g > threshold && b > threshold;
}

export function smoothShadedColorAssignment(
  assignment: Uint8Array,
  width: number,
  height: number,
  colorCount: number,
  radius: number,
): Uint8Array {
  const smoothed = new Uint8Array(assignment);
  const radiusSq = radius * radius;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (assignment[idx] === 255) continue;

      const votes = new Array<number>(colorCount).fill(0);
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(height - 1, y + radius);
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);

      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          const dx = nx - x;
          const dy = ny - y;
          if (dx * dx + dy * dy > radiusSq) continue;
          const color = assignment[ny * width + nx];
          if (color === 255) continue;
          votes[color]++;
        }
      }

      let bestColor = assignment[idx];
      let bestVotes = 0;
      for (let c = 0; c < colorCount; c++) {
        if (votes[c] > bestVotes) {
          bestVotes = votes[c];
          bestColor = c;
        }
      }
      smoothed[idx] = bestColor;
    }
  }

  return smoothed;
}

export function smoothFlatCartoonColorAssignment(
  assignment: Uint8Array,
  width: number,
  height: number,
  colorCount: number,
  radius: number,
  preserveColor: readonly boolean[],
): Uint8Array {
  const smoothed = smoothShadedColorAssignment(assignment, width, height, colorCount, radius);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const color = assignment[idx];
      if (color === 255 || !preserveColor[color]) continue;

      let hasConnectedOutline = false;
      for (let dy = -1; dy <= 1 && !hasConnectedOutline; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          if (assignment[ny * width + nx] === color) {
            hasConnectedOutline = true;
            break;
          }
        }
      }

      if (hasConnectedOutline) {
        smoothed[idx] = color;
      }
    }
  }

  return smoothed;
}

function hasSameColorNeighbor(
  assignment: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  color: number,
): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= height) continue;
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      if (nx < 0 || nx >= width) continue;
      if (assignment[ny * width + nx] === color) return true;
    }
  }

  return false;
}

export function smoothFlatGraphicColorAssignment(
  assignment: Uint8Array,
  width: number,
  height: number,
  colorCount: number,
  radius: number,
): Uint8Array {
  const smoothed = smoothShadedColorAssignment(assignment, width, height, colorCount, radius);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const color = assignment[idx];
      if (color === 255) continue;
      if (hasSameColorNeighbor(assignment, width, height, x, y, color)) {
        smoothed[idx] = color;
      }
    }
  }

  return smoothed;
}

export function smoothCartoonRenderColorAssignment(
  assignment: Uint8Array,
  width: number,
  height: number,
  colorCount: number,
  radius: number,
  preserveColor: readonly boolean[],
): Uint8Array {
  const smoothed = smoothShadedColorAssignment(assignment, width, height, colorCount, radius);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const color = assignment[idx];
      if (color === 255 || !preserveColor[color]) continue;
      if (hasSameColorNeighbor(assignment, width, height, x, y, color)) {
        smoothed[idx] = color;
      }
    }
  }

  return smoothed;
}

export function medianCut(pixels: number[][], depth: number): number[][] {
  if (depth === 0 || pixels.length < 2) {
    const avg = [0, 0, 0];
    for (const p of pixels) { avg[0] += p[0]; avg[1] += p[1]; avg[2] += p[2]; }
    const n = pixels.length || 1;
    return [[Math.round(avg[0] / n), Math.round(avg[1] / n), Math.round(avg[2] / n)]];
  }
  let maxRange = 0, splitCh = 0;
  for (let ch = 0; ch < 3; ch++) {
    let lo = 255, hi = 0;
    for (const p of pixels) { if (p[ch] < lo) lo = p[ch]; if (p[ch] > hi) hi = p[ch]; }
    if (hi - lo > maxRange) { maxRange = hi - lo; splitCh = ch; }
  }
  pixels.sort((a, b) => a[splitCh] - b[splitCh]);
  const mid = Math.floor(pixels.length / 2);
  return [...medianCut(pixels.slice(0, mid), depth - 1), ...medianCut(pixels.slice(mid), depth - 1)];
}

export function detectEdgeBackground(pixels: Uint8Array, w: number, h: number, threshold = 230): Uint8Array {
  const bg = new Uint8Array(w * h);
  const queue: number[] = [];

  const seed = (x: number, y: number) => {
    const i = y * w + x;
    if (bg[i]) return;
    const r = pixels[i * 3], g = pixels[i * 3 + 1], b = pixels[i * 3 + 2];
    if (r > threshold && g > threshold && b > threshold) {
      bg[i] = 1;
      queue.push(i);
    }
  };

  for (let x = 0; x < w; x++) { seed(x, 0); seed(x, h - 1); }
  for (let y = 1; y < h - 1; y++) { seed(0, y); seed(w - 1, y); }

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
      const ni = ny * w + nx;
      if (bg[ni]) continue;
      const r = pixels[ni * 3], g = pixels[ni * 3 + 1], b = pixels[ni * 3 + 2];
      if (r > threshold && g > threshold && b > threshold) {
        bg[ni] = 1;
        queue.push(ni);
      }
    }
  }

  return bg;
}

export function extractDominantColors(
  pixels: Uint8Array,
  totalPixels: number,
  alphaMask?: Uint8Array,
  options: DominantColorOptions = {},
): string[] {
  const mergeThreshold = options.mergeThreshold ?? 15000;
  const maxColors = options.maxColors ?? 12;
  const whiteMinRatio = options.whiteMinRatio ?? 0.05;
  const chromaticPixels: number[][] = [];
  const achromaticPixels: number[][] = [];
  let whiteCount = 0;

  for (let i = 0; i < totalPixels; i++) {
    if (alphaMask && alphaMask[i] < 128) continue;

    const r = pixels[i * 3], g = pixels[i * 3 + 1], b = pixels[i * 3 + 2];
    if (r > 230 && g > 230 && b > 230) {
      whiteCount++;
      continue;
    }
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const saturation = mx > 0 ? (mx - mn) / mx : 0;

    if (saturation > 0.15) {
      chromaticPixels.push([r, g, b]);
    } else {
      achromaticPixels.push([r, g, b]);
    }
  }

  if (chromaticPixels.length === 0 && achromaticPixels.length === 0) return ['#111827'];

  const achroPalette = achromaticPixels.length >= 2
    ? medianCut(achromaticPixels, 2)
    : achromaticPixels.length === 1 ? [achromaticPixels[0]] : [];
  const chromaPalette = chromaticPixels.length >= 2
    ? medianCut(chromaticPixels, 3)
    : chromaticPixels.length === 1 ? [chromaticPixels[0]] : [];

  const rawPalette = [...achroPalette, ...chromaPalette];

  const merged: number[][] = [];
  for (const color of rawPalette) {
    let found = false;
    for (const existing of merged) {
      if (colorDistanceSq(color[0], color[1], color[2], existing[0], existing[1], existing[2]) < mergeThreshold) {
        found = true;
        break;
      }
    }
    if (!found) merged.push(color);
  }

  merged.sort((a, b) => (0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2]) - (0.299 * b[0] + 0.587 * b[1] + 0.114 * b[2]));

  const opaquePixels = chromaticPixels.length + achromaticPixels.length + whiteCount;
  if (opaquePixels > 0 && whiteCount / opaquePixels > whiteMinRatio) {
    merged.push([255, 255, 255]);
  }

  while (merged.length > maxColors) {
    let minDist = Infinity;
    let mergeB = 1;
    for (let i = 0; i < merged.length; i++) {
      for (let j = i + 1; j < merged.length; j++) {
        const d = colorDistanceSq(merged[i][0], merged[i][1], merged[i][2], merged[j][0], merged[j][1], merged[j][2]);
        if (d < minDist) { minDist = d; mergeB = j; }
      }
    }
    merged.splice(mergeB, 1);
  }

  return merged.map(c => rgbToHex(c[0], c[1], c[2]));
}
