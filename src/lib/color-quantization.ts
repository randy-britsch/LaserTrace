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

interface PaletteClassifierOptions {
  preferChromaticLowSaturation?: boolean;
  whiteLuminanceThreshold?: number;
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

export function createPaletteClassifier(
  palette: readonly RgbColor[],
  options: PaletteClassifierOptions = {},
): (r: number, g: number, b: number) => number {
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
    const whiteLumThreshold = options.whiteLuminanceThreshold ?? 225;
    if (
      whiteIdx !== -1
      && pixelStats.luminance >= whiteLumThreshold
      && pixelStats.saturation < 0.12
      && pixelStats.chroma < 8
    ) {
      return whiteIdx;
    }

    const isChromaticPixel = hasChromaticIntent(pixelStats);
    const pxDominant = isChromaticPixel ? getPixelDominantChannel(r, g, b) : -1;

    let bestHueIdx = -1;
    let bestHueScore = Infinity;
    let bestHueDist = Infinity;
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
          bestHueDist = dist;
        }
      }
    }

    if (!isChromaticPixel) return bestAnyIdx;
    if (
      pixelStats.luminance >= 64
      && pixelStats.saturation < 0.12
      && bestAchromaticIdx !== -1
      && bestHueIdx !== -1
      && bestAchromaticDist * 2 < bestHueDist
    ) {
      return bestAchromaticIdx;
    }
    if (
      !options.preferChromaticLowSaturation
      && pixelStats.saturation < 0.2
      && pxDominant !== 0
      && bestAchromaticIdx !== -1
    ) {
      return bestAchromaticIdx;
    }
    // Dark-pixel rescue: if the hue-weighted candidate is far from the pixel
    // in raw RGB space and a much closer NEAR-NEUTRAL DARK palette entry
    // exists at similar luminance, prefer that closer entry. Without this,
    // tiny dark-tinted features like Floyd's pupils get pulled into a bright
    // hue cluster (e.g. magenta hair) even when a near-black palette entry
    // is 10–30× closer in RGB space.
    //
    // Constraints — kept narrow so anti-aliased edge pixels between two
    // chromatic regions are NOT rescued (which would fuse them into one
    // black blob):
    //   - chroma > 10 ensures we only rescue genuinely tinted pixels.
    //   - saturation < 0.7 leaves strongly saturated darks (e.g. blood-red
    //     shadows) routed to their hue family.
    //   - bestAnyIdx must point to a near-neutral dark palette entry
    //     (saturation ≤ 0.2 AND luminance < 70), so rescue targets are
    //     genuine pupil/black-ink colors, not other chromatic mid-tones.
    //     This is the key constraint that prevents anti-aliased edge pixels
    //     between two chromatic regions from being rescued — those pixels'
    //     RGB-nearest is usually a chromatic entry, not a near-neutral one.
    //   - luminance similarity (~20) keeps dark-tan muzzles from being
    //     routed to black just because no dark tan exists in the palette.
    const rescueTarget = entries[bestAnyIdx];
    if (
      bestHueIdx !== -1
      && bestHueIdx !== bestAnyIdx
      && pixelStats.luminance < 70
      && pixelStats.chroma > 10
      && pixelStats.saturation < 0.7
      && bestHueDist > 5000
      && bestAnyDist * 6 < bestHueDist
      && Math.abs(rescueTarget.luminance - pixelStats.luminance) < 20
      && rescueTarget.saturation <= 0.4
      && rescueTarget.luminance < 70
    ) {
      return bestAnyIdx;
    }
    if (bestHueIdx !== -1) return bestHueIdx;
    if (
      options.preferChromaticLowSaturation
      && bestChromaticIdx !== -1
      && (bestAchromaticIdx === -1 || bestChromaticDist < bestAchromaticDist * 2.4)
    ) {
      return bestChromaticIdx;
    }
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

function isSignificantSaturatedTonalBand(entry: TracePaletteEntry, representative: TracePaletteEntry): boolean {
  return entry.index !== representative.index
    && entry.ratio >= 0.06
    && entry.saturation >= 0.65
    && entry.chroma >= 72
    && representative.hue !== null
    && entry.hue !== null
    && hueDistance(entry.hue, representative.hue) <= 24
    && representative.luminance - entry.luminance >= 18;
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

export function isLikelySoftRenderedSource(
  pixels: Uint8Array,
  width: number,
  height: number,
  alphaMask?: Uint8Array,
): boolean {
  const totalPixels = width * height;
  if (totalPixels <= 0) return false;

  const sampleStep = Math.max(1, Math.floor(Math.sqrt(totalPixels / 90_000)));
  const colorBuckets = new Set<string>();
  const hueFamilies: number[] = [];
  let opaque = 0;
  let chromatic = 0;
  let comparablePairs = 0;
  let softVariationPairs = 0;

  const addHueFamily = (hue: number) => {
    if (hueFamilies.some(existing => hueDistance(existing, hue) <= 24)) return;
    hueFamilies.push(hue);
  };

  const isComparablePixel = (index: number): boolean => {
    if (alphaMask && alphaMask[index] < 128) return false;
    const r = pixels[index * 3];
    const g = pixels[index * 3 + 1];
    const b = pixels[index * 3 + 2];
    const stats = getColorStats(r, g, b);
    return !(stats.luminance > 245 && stats.saturation < 0.08);
  };

  for (let y = 0; y < height; y += sampleStep) {
    for (let x = 0; x < width; x += sampleStep) {
      const index = y * width + x;
      if (!isComparablePixel(index)) continue;

      const r = pixels[index * 3];
      const g = pixels[index * 3 + 1];
      const b = pixels[index * 3 + 2];
      const stats = getColorStats(r, g, b);
      opaque++;

      if (stats.saturation > 0.12 && stats.chroma > 12 && stats.hue !== null) {
        chromatic++;
        colorBuckets.add(`${r >> 4}:${g >> 4}:${b >> 4}`);
        addHueFamily(stats.hue);
      }

      const neighbors: number[] = [];
      if (x + sampleStep < width) neighbors.push(y * width + x + sampleStep);
      if (y + sampleStep < height) neighbors.push((y + sampleStep) * width + x);

      for (const neighborIndex of neighbors) {
        if (!isComparablePixel(neighborIndex)) continue;
        const nr = pixels[neighborIndex * 3];
        const ng = pixels[neighborIndex * 3 + 1];
        const nb = pixels[neighborIndex * 3 + 2];
        const distance = simpleColorDistanceSq(r, g, b, nr, ng, nb);
        comparablePairs++;
        if (distance >= 2 && distance <= 2800) {
          softVariationPairs++;
        }
      }
    }
  }

  if (opaque < 100) return false;

  const chromaticRatio = chromatic / opaque;
  const softVariationRatio = comparablePairs > 0 ? softVariationPairs / comparablePairs : 0;

  return chromaticRatio >= 0.25
    && colorBuckets.size >= 20
    && hueFamilies.length >= 1
    && hueFamilies.length <= 10
    && softVariationRatio >= 0.08;
}

export function hasLikelyCharacterInk(
  pixels: Uint8Array,
  width: number,
  height: number,
  alphaMask?: Uint8Array,
): boolean {
  const totalPixels = width * height;
  if (totalPixels <= 0) return false;

  const sampleStep = Math.max(1, Math.floor(Math.sqrt(totalPixels / 90_000)));
  let opaque = 0;
  let chromatic = 0;
  let darkNeutral = 0;

  for (let y = 0; y < height; y += sampleStep) {
    for (let x = 0; x < width; x += sampleStep) {
      const index = y * width + x;
      if (alphaMask && alphaMask[index] < 128) continue;

      const r = pixels[index * 3];
      const g = pixels[index * 3 + 1];
      const b = pixels[index * 3 + 2];
      const stats = getColorStats(r, g, b);
      if (stats.luminance > 245 && stats.saturation < 0.08) continue;

      opaque++;
      if (stats.saturation > 0.16 && stats.chroma > 16) chromatic++;
      if (stats.luminance < 78 && stats.saturation < 0.24) darkNeutral++;
    }
  }

  if (opaque < 100) return false;

  const darkNeutralRatio = darkNeutral / opaque;
  const chromaticRatio = chromatic / opaque;
  return darkNeutralRatio >= 0.018 && chromaticRatio >= 0.12;
}

export function isLikelyLineArtSource(
  pixels: Uint8Array,
  width: number,
  height: number,
  alphaMask?: Uint8Array,
): boolean {
  const totalPixels = width * height;
  if (totalPixels <= 0) return false;

  const sampleStep = Math.max(1, Math.floor(Math.sqrt(totalPixels / 90_000)));
  let sampled = 0;
  let neutral = 0;
  let chromatic = 0;
  let darkNeutral = 0;
  let nearWhite = 0;

  for (let y = 0; y < height; y += sampleStep) {
    for (let x = 0; x < width; x += sampleStep) {
      const index = y * width + x;
      if (alphaMask && alphaMask[index] < 128) continue;

      const r = pixels[index * 3];
      const g = pixels[index * 3 + 1];
      const b = pixels[index * 3 + 2];
      const stats = getColorStats(r, g, b);

      sampled++;
      if (stats.saturation < 0.14 && stats.chroma < 24) neutral++;
      if (stats.saturation > 0.16 && stats.chroma > 16) chromatic++;
      if (stats.luminance < 90 && stats.saturation < 0.22) darkNeutral++;
      if (stats.luminance > 220 && stats.saturation < 0.12) nearWhite++;
    }
  }

  if (sampled < 100) return false;

  const neutralRatio = neutral / sampled;
  const chromaticRatio = chromatic / sampled;
  const darkNeutralRatio = darkNeutral / sampled;
  const nearWhiteRatio = nearWhite / sampled;

  return neutralRatio >= 0.9
    && chromaticRatio <= 0.04
    && darkNeutralRatio >= 0.004
    && darkNeutralRatio <= 0.35
    && nearWhiteRatio >= 0.35;
}

export function createCartoonRenderPaletteMap(
  palette: readonly RgbColor[],
  pixelCounts: readonly number[],
  totalOpaque: number,
): number[] {
  const map = palette.map((_, index) => index);
  if (totalOpaque <= 0) return map;

  const entries = getTracePaletteEntries(palette, pixelCounts, totalOpaque);
  const protectedColors = getCartoonRenderProtectedColors(palette, pixelCounts, totalOpaque);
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
      // Only merge colors within the same hue family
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

    const saturatedTonalBands = group.filter(entry => entry.saturation >= 0.5 && entry.chroma >= 48);
    const luminanceValues = saturatedTonalBands.map(entry => entry.luminance);
    const luminanceSpread = luminanceValues.length > 0
      ? Math.max(...luminanceValues) - Math.min(...luminanceValues)
      : 0;
    if (saturatedTonalBands.length >= 3 && luminanceSpread >= 35) continue;

    const totalCount = group.reduce((sum, entry) => sum + entry.count, 0) || 1;
    const commonEntries = group.filter(entry => entry.count / totalCount >= 0.1);
    const candidates = commonEntries.length > 0 ? commonEntries : group;

    let representative = candidates[0];
    for (const entry of candidates) {
      if (
        entry.luminance > representative.luminance
        || (entry.luminance === representative.luminance && entry.count > representative.count)
      ) {
        representative = entry;
      }
    }
    for (const entry of group) {
      if (
        entry.index !== representative.index
        && (protectedColors[entry.index] || isSignificantSaturatedTonalBand(entry, representative))
      ) {
        continue;
      }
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

export function getCartoonRenderProtectedColors(
  palette: readonly RgbColor[],
  pixelCounts: readonly number[],
  totalOpaque: number,
): boolean[] {
  return palette.map(([r, g, b], index) => {
    const stats = getColorStats(r, g, b);
    const count = pixelCounts[index] ?? 0;
    const ratio = totalOpaque > 0 ? count / totalOpaque : 0;
    const isDarkAchromatic = stats.luminance < 65 && stats.saturation < 0.2;
    // Raise thresholds so outlines/pupils on larger images stay protected
    const maxLineDetailPixels = Math.max(8000, Math.round(totalOpaque * 0.03));
    const maxAccentDetailPixels = Math.max(12000, Math.round(totalOpaque * 0.04));

    // Dark outlines, pupils, belts, and shorts are structural character
    // details. Keep them protected even when they cover more pixels than a
    // tiny accent would.
    if (isDarkAchromatic) return true;
    if (r > 240 && g > 240 && b > 240) return true;

    // Only skip protection for very dominant colors (>15% of image)
    if (ratio >= 0.15) return false;

    return (
      count <= maxAccentDetailPixels
      && stats.saturation > 0.22
      && stats.chroma > 28
    ) || (
      count <= maxAccentDetailPixels
      && stats.hue !== null
      && stats.hue >= 20
      && stats.hue <= 75
      && stats.luminance < 220
      && stats.saturation > 0.12
    ) || (
      count <= maxLineDetailPixels
      && stats.luminance < 220
      && stats.saturation < 0.2
      && stats.chroma < 32
    );
  });
}

/**
 * Wider protection for the smoothing step — includes dark chromatic
 * shadow colors that should stay as separate traced regions even if
 * they share a palette entry after merging.
 */
export function getCartoonRenderSmoothingProtection(
  palette: readonly RgbColor[],
  pixelCounts: readonly number[],
  totalOpaque: number,
): boolean[] {
  const mergeProtected = getCartoonRenderProtectedColors(palette, pixelCounts, totalOpaque);
  return palette.map(([r, g, b], index) => {
    const stats = getColorStats(r, g, b);
    const ratio = totalOpaque > 0 ? (pixelCounts[index] ?? 0) / totalOpaque : 0;
    const isDarkAchromatic = stats.luminance < 65 && stats.saturation < 0.2;
    if (mergeProtected[index]) {
      // Large dark clothing/hair regions should remain their own thread color,
      // but very dominant dark regions can be textured renders rather than
      // crisp flat fills. Protect medium dark blocks (belts, shorts, pupils)
      // and only let smoothing simplify dark regions that dominate the source.
      return !(isDarkAchromatic && ratio >= 0.12);
    }
    // Dark chromatic shadow colors (hair/clothing depth) should survive
    // smoothing so their traced boundaries stay crisp, even though they
    // may get palette-merged into a brighter representative.
    const isDarkChromatic = stats.luminance < 100 && stats.saturation >= 0.2;
    return isDarkChromatic && ratio < 0.15;
  });
}

function averageColor(pixels: readonly number[][]): number[] {
  const total = pixels.length || 1;
  const sum = [0, 0, 0];
  for (const pixel of pixels) {
    sum[0] += pixel[0];
    sum[1] += pixel[1];
    sum[2] += pixel[2];
  }

  return sum.map(channel => Math.round(channel / total));
}

function averageMiddleByLuminance(
  pixels: readonly number[][],
  lower = 0.2,
  upper = 0.8,
): number[] {
  if (pixels.length === 0) return [0, 0, 0];
  const sorted = [...pixels].sort((a, b) => {
    return getColorStats(a[0], a[1], a[2]).luminance - getColorStats(b[0], b[1], b[2]).luminance;
  });
  const start = Math.min(sorted.length - 1, Math.floor(sorted.length * lower));
  const end = Math.max(start + 1, Math.floor(sorted.length * upper));
  return averageColor(sorted.slice(start, end));
}

function addBucketedCandidates(
  candidates: number[][],
  buckets: Map<string, number[][]>,
  minCount: number,
  maxCandidates: number,
): void {
  const groups = [...buckets.values()]
    .filter(pixels => pixels.length >= minCount)
    .sort((a, b) => b.length - a.length)
    .slice(0, maxCandidates);

  for (const pixels of groups) {
    candidates.push(averageMiddleByLuminance(pixels));
  }
}

function pushBucket(buckets: Map<string, number[][]>, key: string, pixel: number[]): void {
  const pixels = buckets.get(key);
  if (pixels) {
    pixels.push(pixel);
  } else {
    buckets.set(key, [pixel]);
  }
}

function getCharacterDetailColorCandidates(
  chromaticPixels: readonly number[][],
  achromaticPixels: readonly number[][],
  opaquePixelCount: number,
): number[][] {
  if (opaquePixelCount <= 0) return [];

  const candidates: number[][] = [];
  const saturatedAccents = new Map<string, number[][]>();
  const warmAccents = new Map<string, number[][]>();
  const darkChromaticRegions = new Map<string, number[][]>();
  const darkNeutrals = new Map<string, number[][]>();
  const minTiny = Math.max(12, Math.round(opaquePixelCount * 0.00005));
  const minAccent = Math.max(24, Math.round(opaquePixelCount * 0.00016));
  const minShadow = Math.max(80, Math.round(opaquePixelCount * 0.0005));

  for (const pixel of chromaticPixels) {
    const stats = getColorStats(pixel[0], pixel[1], pixel[2]);
    if (stats.hue === null) continue;

    const hueBucket = Math.round(stats.hue / 18) % 20;
    const luminanceBand = stats.luminance < 80 ? 'd' : stats.luminance > 165 ? 'l' : 'm';

    if (stats.luminance < 90 && stats.saturation > 0.12 && stats.chroma > 12) {
      // Keep very dark ink separate from nearby dark fills. Flat illustrations
      // often use a subtle value shift for their outline, and merging that shade
      // into the fill erases the contour before the stitch tracer sees it.
      const key = `${hueBucket}:${stats.luminance < 48 ? 'outline' : 'shadow'}`;
      pushBucket(darkChromaticRegions, key, pixel);
    }

    if (stats.saturation > 0.28 && stats.chroma > 28) {
      const key = `${hueBucket}:${luminanceBand}`;
      pushBucket(saturatedAccents, key, pixel);
    }

    if (
      stats.hue >= 20
      && stats.hue <= 75
      && stats.luminance >= 35
      && stats.luminance <= 220
      && stats.saturation > 0.12
    ) {
      const key = `${hueBucket}:${luminanceBand}`;
      pushBucket(warmAccents, key, pixel);
    }
  }

  for (const pixel of achromaticPixels) {
    const stats = getColorStats(pixel[0], pixel[1], pixel[2]);
    if (stats.luminance >= 110) continue;
    const luminanceBand = Math.max(0, Math.min(4, Math.floor(stats.luminance / 22)));
    const key = `${luminanceBand}`;
    pushBucket(darkNeutrals, key, pixel);
  }

  addBucketedCandidates(candidates, darkChromaticRegions, minShadow, 4);
  addBucketedCandidates(candidates, saturatedAccents, minAccent, 6);
  addBucketedCandidates(candidates, warmAccents, minTiny, 3);
  addBucketedCandidates(candidates, darkNeutrals, minAccent, 3);

  return candidates;
}

function getBrightBaseColorCandidates(
  chromaticPixels: readonly number[][],
  opaquePixelCount: number,
): number[][] {
  if (chromaticPixels.length === 0 || opaquePixelCount <= 0) return [];

  const buckets = new Map<number, number[][]>();
  for (const pixel of chromaticPixels) {
    const stats = getColorStats(pixel[0], pixel[1], pixel[2]);
    if (stats.hue === null || stats.saturation < 0.18 || stats.chroma < 18) continue;

    const bucket = Math.round(stats.hue / 30) % 12;
    const pixels = buckets.get(bucket);
    if (pixels) {
      pixels.push(pixel);
    } else {
      buckets.set(bucket, [pixel]);
    }
  }

  const minAccentCount = Math.max(30, Math.round(opaquePixelCount * 0.003));
  const minMajorCount = Math.max(80, Math.round(opaquePixelCount * 0.012));

  return [...buckets.values()]
    .filter(pixels => pixels.length >= minAccentCount)
    .sort((a, b) => b.length - a.length)
    .slice(0, 6)
    .map((pixels) => {
      const sorted = [...pixels].sort((a, b) => {
        return getColorStats(a[0], a[1], a[2]).luminance - getColorStats(b[0], b[1], b[2]).luminance;
      });
      const lower = pixels.length >= minMajorCount ? 0.72 : 0.60;
      const upper = pixels.length >= minMajorCount ? 0.95 : 0.90;
      const start = Math.min(sorted.length - 1, Math.floor(sorted.length * lower));
      const end = Math.max(start + 1, Math.floor(sorted.length * upper));
      return averageColor(sorted.slice(start, end));
    });
}

function getLogoAccentColorCandidates(
  chromaticPixels: readonly number[][],
  opaquePixelCount: number,
): number[][] {
  if (chromaticPixels.length === 0 || opaquePixelCount <= 0) return [];

  const buckets = new Map<string, number[][]>();
  for (const pixel of chromaticPixels) {
    const stats = getColorStats(pixel[0], pixel[1], pixel[2]);
    if (stats.hue === null || stats.saturation < 0.18 || stats.chroma < 18) continue;
    if (stats.luminance < 24 || stats.luminance > 232) continue;

    const hueBucket = Math.round(stats.hue / 18) % 20;
    const luminanceBand = stats.luminance < 48
      ? 'outline'
      : stats.luminance < 80 ? 'd' : stats.luminance > 145 ? 'l' : 'm';
    const key = `${hueBucket}:${luminanceBand}`;
    pushBucket(buckets, key, pixel);
  }

  const minPixels = Math.max(28, Math.round(opaquePixelCount * 0.0018));
  return [...buckets.values()]
    .filter(pixels => pixels.length >= minPixels)
    .sort((a, b) => b.length - a.length)
    .slice(0, 7)
    .map((pixels) => {
      const sorted = [...pixels].sort((a, b) => {
        return getColorStats(a[0], a[1], a[2]).luminance - getColorStats(b[0], b[1], b[2]).luminance;
      });
      const start = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.45));
      const end = Math.max(start + 1, Math.floor(sorted.length * 0.92));
      return averageColor(sorted.slice(start, end));
    });
}

export interface DominantColorOptions {
  mergeThreshold?: number;
  maxColors?: number;
  preserveCharacterDetails?: boolean;
  preserveLogoAccents?: boolean;
  preferBrightBaseColors?: boolean;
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
  const smoothed = new Uint8Array(assignment);
  const radiusSq = radius * radius;

  // Single-pass edge-aware smoothing: protected colors are never overwritten,
  // and non-protected pixels only adopt a new color if the vote is decisive.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const original = assignment[idx];
      if (original === 255) continue;

      // Never smooth away protected detail colors
      if (preserveColor[original]) continue;

      const votes = new Array<number>(colorCount).fill(0);
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(height - 1, y + radius);
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);

      let totalVotes = 0;
      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          const dx = nx - x;
          const dy = ny - y;
          if (dx * dx + dy * dy > radiusSq) continue;
          const color = assignment[ny * width + nx];
          if (color === 255) continue;
          votes[color]++;
          totalVotes++;
        }
      }

      if (totalVotes === 0) continue;

      let bestColor = original;
      let bestVotes = 0;
      for (let c = 0; c < colorCount; c++) {
        if (votes[c] > bestVotes) {
          bestVotes = votes[c];
          bestColor = c;
        }
      }

      // Only reassign if the winner has a clear majority (>40%) — otherwise
      // keep the original to preserve boundary detail
      if (bestVotes > totalVotes * 0.4) {
        smoothed[idx] = bestColor;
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
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const saturation = mx > 0 ? (mx - mn) / mx : 0;
    const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
    const isDistinctLightTint = luminance >= 215 && mx - mn >= 8;

    if (
      !isDistinctLightTint
      && (
        (r > 230 && g > 230 && b > 230)
        || (options.preserveCharacterDetails && luminance > 215 && saturation < 0.16)
      )
    ) {
      whiteCount++;
      continue;
    }

    if (saturation > 0.15 || isDistinctLightTint) {
      chromaticPixels.push([r, g, b]);
    } else {
      achromaticPixels.push([r, g, b]);
    }
  }

  if (chromaticPixels.length === 0 && achromaticPixels.length === 0) return ['#111827'];

  const opaquePixels = chromaticPixels.length + achromaticPixels.length + whiteCount;
  const achroPalette = achromaticPixels.length >= 2
    ? medianCut(achromaticPixels, 2)
    : achromaticPixels.length === 1 ? [achromaticPixels[0]] : [];
  const chromaPalette = chromaticPixels.length >= 2
    ? medianCut(chromaticPixels, 3)
    : chromaticPixels.length === 1 ? [chromaticPixels[0]] : [];
  const detailPalette = options.preserveCharacterDetails
    ? getCharacterDetailColorCandidates(chromaticPixels, achromaticPixels, opaquePixels)
    : [];
  const brightBasePalette = options.preferBrightBaseColors
    ? getBrightBaseColorCandidates(chromaticPixels, opaquePixels)
    : [];
  const logoAccentPalette = options.preserveLogoAccents
    ? getLogoAccentColorCandidates(chromaticPixels, opaquePixels)
    : [];

  // Build raw palette with bright base colors FIRST so they win dedup
  // priority over darker median-cut averages. This ensures the palette
  // contains genuinely bright representative colors for the character's
  // visually dominant features (hair, skin, clothing).
  const rawPalette = [
    ...logoAccentPalette,
    ...brightBasePalette,
    ...achroPalette,
    ...chromaPalette,
  ];
  rawPalette.push(...detailPalette);

  const merged: number[][] = [];
  for (const color of rawPalette) {
    let found = false;
    for (const existing of merged) {
      const colorStats = getColorStats(color[0], color[1], color[2]);
      const existingStats = getColorStats(existing[0], existing[1], existing[2]);
      const deepOutlineAndFill = options.preserveLogoAccents
        && colorStats.hue !== null
        && existingStats.hue !== null
        && Math.abs(colorStats.hue - existingStats.hue) <= 12
        && Math.min(colorStats.luminance, existingStats.luminance) < 48
        && Math.max(colorStats.luminance, existingStats.luminance) >= 48
        && Math.max(colorStats.luminance, existingStats.luminance) < 80
        && Math.abs(colorStats.luminance - existingStats.luminance) >= 8;
      if (
        !deepOutlineAndFill
        && colorDistanceSq(color[0], color[1], color[2], existing[0], existing[1], existing[2]) < mergeThreshold
      ) {
        found = true;
        break;
      }
    }
    if (!found) merged.push(color);
  }

  if (options.preserveCharacterDetails) {
    const detailMergeThreshold = Math.min(mergeThreshold, 1800);
    for (const color of detailPalette) {
      const alreadyPresent = merged.some(existing =>
        colorDistanceSq(color[0], color[1], color[2], existing[0], existing[1], existing[2]) < detailMergeThreshold,
      );
      if (!alreadyPresent) merged.push(color);
    }
  }

  if (options.preserveLogoAccents) {
    const accentMergeThreshold = Math.min(mergeThreshold, 2200);
    for (const color of logoAccentPalette) {
      const alreadyPresent = merged.some(existing =>
        colorDistanceSq(color[0], color[1], color[2], existing[0], existing[1], existing[2]) < accentMergeThreshold,
      );
      if (!alreadyPresent) merged.push(color);
    }
  }

  merged.sort((a, b) => (0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2]) - (0.299 * b[0] + 0.587 * b[1] + 0.114 * b[2]));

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
