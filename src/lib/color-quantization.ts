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
