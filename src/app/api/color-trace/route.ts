/**
 * POST /api/color-trace
 *
 * Color-aware tracing for embroidery.
 * Auto-detects dominant colors from the image via median-cut quantization,
 * then traces each color region separately with Potrace.
 * Returns a multi-color SVG plus the detected palette.
 */

import { NextRequest, NextResponse } from 'next/server';

export const maxDuration = 30;

const MAX_BODY_SIZE = 10 * 1024 * 1024;

interface ColorTraceRequest {
  imageData: string;
  threadColors?: string[];   // optional override — auto-detects if empty/absent
  hoopWidth: number;
  hoopHeight: number;
}

/**
 * Flood-fill from image edges to detect contiguous white/near-white background.
 * Returns a mask where 1 = background pixel (connected to edge).
 * Interior white regions (e.g. white gloves on a character) are untouched.
 */
function detectEdgeBackground(pixels: Uint8Array, w: number, h: number, threshold = 230): Uint8Array {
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

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.substring(0, 2), 16),
    parseInt(h.substring(2, 4), 16),
    parseInt(h.substring(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function colorDistanceSq(
  r1: number, g1: number, b1: number,
  r2: number, g2: number, b2: number,
): number {
  const rmean = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return (2 + rmean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rmean) / 256) * db * db;
}

// ─── Median-Cut Color Quantization ──────────────────────────────────────────

function medianCut(pixels: number[][], depth: number): number[][] {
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

function extractDominantColors(pixels: Uint8Array, totalPixels: number, alphaMask?: Uint8Array): string[] {
  // Separate pixels into chromatic (colored) and achromatic (gray) groups
  // so small colored accents don't get overwhelmed by dominant grays
  const chromaticPixels: number[][] = [];
  const achromaticPixels: number[][] = [];
  let whiteCount = 0;

  for (let i = 0; i < totalPixels; i++) {
    // Skip transparent pixels entirely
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

  // Quantize each group separately so minority colors survive
  const achroPalette = achromaticPixels.length >= 2
    ? medianCut(achromaticPixels, 2) // up to 4 gray buckets (black, dark gray, light gray, near-white)
    : achromaticPixels.length === 1 ? [achromaticPixels[0]] : [];
  const chromaPalette = chromaticPixels.length >= 2
    ? medianCut(chromaticPixels, 3)   // up to 8 color buckets
    : chromaticPixels.length === 1 ? [chromaticPixels[0]] : [];

  const rawPalette = [...achroPalette, ...chromaPalette];

  // Deduplicate: merge colors within perceptual distance
  // Very aggressive — anti-aliased edges create shade variants that should be one thread color
  const MERGE_THRESHOLD = 15000;
  const merged: number[][] = [];
  for (const color of rawPalette) {
    let found = false;
    for (const existing of merged) {
      if (colorDistanceSq(color[0], color[1], color[2], existing[0], existing[1], existing[2]) < MERGE_THRESHOLD) {
        found = true;
        break;
      }
    }
    if (!found) merged.push(color);
  }

  // Sort by luminance (dark to light)
  merged.sort((a, b) => (0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2]) - (0.299 * b[0] + 0.587 * b[1] + 0.114 * b[2]));

  // If white/near-white pixels are a significant portion (>5%) of opaque pixels, add white as a thread color
  const opaquePixels = chromaticPixels.length + achromaticPixels.length + whiteCount;
  if (opaquePixels > 0 && whiteCount / opaquePixels > 0.05) {
    merged.push([255, 255, 255]);
  }

  // Cap at 12 colors max — real embroidery designs rarely exceed this
  // Keep the most distinct colors by removing the closest pair iteratively
  while (merged.length > 12) {
    let minDist = Infinity;
    let mergeA = 0, mergeB = 1;
    for (let i = 0; i < merged.length; i++) {
      for (let j = i + 1; j < merged.length; j++) {
        const d = colorDistanceSq(merged[i][0], merged[i][1], merged[i][2], merged[j][0], merged[j][1], merged[j][2]);
        if (d < minDist) { minDist = d; mergeA = i; mergeB = j; }
      }
    }
    // Remove the less luminant of the pair (keep the other)
    merged.splice(mergeB, 1);
  }

  return merged.map(c => rgbToHex(c[0], c[1], c[2]));
}

export async function POST(request: NextRequest) {
  try {
    const contentLength = request.headers.get('content-length');
    if (contentLength && parseInt(contentLength) > MAX_BODY_SIZE) {
      return NextResponse.json(
        { success: false, error: 'Image too large.' },
        { status: 413 },
      );
    }

    const body = await request.json() as ColorTraceRequest;
    const { imageData, hoopWidth, hoopHeight } = body;

    if (!imageData) {
      return NextResponse.json(
        { success: false, error: 'Missing imageData.' },
        { status: 400 },
      );
    }

    const sharp = (await import('sharp')).default;
    const potrace = await import('potrace');

    const base64Data = imageData.replace(/^data:image\/\w+;base64,/, '');
    const imageBuffer = Buffer.from(base64Data, 'base64');

    const meta = await sharp(imageBuffer).metadata();
    const origW = meta.width ?? 400;
    const origH = meta.height ?? 400;
    const hasAlpha = meta.channels === 4 || meta.hasAlpha;
    const maxDim = 1400;
    const scaleFactor = Math.min(1, maxDim / Math.max(origW, origH));
    const w = Math.round(origW * scaleFactor);
    const h = Math.round(origH * scaleFactor);

    // Get RGBA data to preserve transparency info
    const { data: rgbaData } = await sharp(imageBuffer)
      .resize(w, h, { fit: 'fill' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const rgbaPixels = new Uint8Array(rgbaData);

    // Build an alpha mask and an RGB-only buffer (flattened onto white for opaque pixels)
    const alphaMask = new Uint8Array(w * h);
    const pixels = new Uint8Array(w * h * 3);
    const ALPHA_THRESHOLD = 128; // pixels below this are considered transparent

    for (let i = 0; i < w * h; i++) {
      const a = rgbaPixels[i * 4 + 3];
      alphaMask[i] = a;
      if (a < ALPHA_THRESHOLD) {
        // Transparent — set to white (will be skipped as background)
        pixels[i * 3] = 255;
        pixels[i * 3 + 1] = 255;
        pixels[i * 3 + 2] = 255;
      } else {
        // Alpha-blend onto white background for color detection
        const af = a / 255;
        pixels[i * 3]     = Math.round(rgbaPixels[i * 4]     * af + 255 * (1 - af));
        pixels[i * 3 + 1] = Math.round(rgbaPixels[i * 4 + 1] * af + 255 * (1 - af));
        pixels[i * 3 + 2] = Math.round(rgbaPixels[i * 4 + 2] * af + 255 * (1 - af));
      }
    }

    // Detect white background via edge flood-fill (only if image lacks alpha transparency)
    let transparentCount = 0;
    for (let i = 0; i < w * h; i++) {
      if (alphaMask[i] < ALPHA_THRESHOLD) transparentCount++;
    }
    const hasNativeTransparency = hasAlpha && transparentCount / (w * h) > 0.01;

    if (!hasNativeTransparency) {
      const bgMask = detectEdgeBackground(pixels, w, h);
      for (let i = 0; i < w * h; i++) {
        if (bgMask[i]) {
          alphaMask[i] = 0; // mark as transparent so pipeline skips it
          transparentCount++;
        }
      }
    }
    const hasSignificantTransparency = hasNativeTransparency || transparentCount / (w * h) > 0.01;

    // Auto-detect colors from the image, or use provided override
    // Pass alpha mask so transparent pixels are excluded from color detection
    const providedColors = body.threadColors?.filter(c => /^#[0-9a-f]{6}$/i.test(c));
    const detectedColors = extractDominantColors(pixels, w * h, alphaMask);
    const usingProvidedColors = !!(providedColors && providedColors.length >= 2);
    const threadColors = usingProvidedColors ? providedColors : detectedColors;
    const palette = threadColors.map(hexToRgb);

    // Check if white is in the palette (don't skip white pixels if so)
    const hasWhiteThread = palette.some(([r, g, b]) => r > 240 && g > 240 && b > 240);

    // Classify every pixel to its nearest thread color
    const pathGroups: string[] = [];
    const assignment = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      // Transparent pixels are always background (unstitched)
      if (alphaMask[i] < ALPHA_THRESHOLD) {
        assignment[i] = 255;
        continue;
      }

      const r = pixels[i * 3];
      const g = pixels[i * 3 + 1];
      const b = pixels[i * 3 + 2];

      // Skip near-white pixels as background — unless white is a thread color
      if (!hasWhiteThread && r > 240 && g > 240 && b > 240) {
        assignment[i] = 255; // background sentinel
        continue;
      }

      let bestIdx = 0;
      let bestDist = Infinity;
      for (let c = 0; c < palette.length; c++) {
        const dist = colorDistanceSq(r, g, b, palette[c][0], palette[c][1], palette[c][2]);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = c;
        }
      }
      assignment[i] = bestIdx;
    }

    // ── Grey anti-alias cleanup ────────────────────────────────────
    // Anti-aliased edges produce intermediate grey pixels that get
    // their own palette entry. Reassign them to neighboring chromatic
    // colors so they don't trace as visible outline paths.
    // Skip when user provided explicit thread colors — they chose grey
    // deliberately, so respect their palette.

    const isGreyIdx = palette.map(([r, g, b]) => {
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const chromaSpread = mx - mn;
      // Only mid-luminance achromatic colors are anti-alias artifacts.
      // Black (lum<=25) and white (lum>=235) are real thread colors.
      if (lum <= 25 || lum >= 235) return false;
      return sat < 0.22 || chromaSpread < 40;
    });

    const isBlackIdx = palette.map(([r, g, b]) => {
      return (0.299 * r + 0.587 * g + 0.114 * b) < 30;
    });

    if (usingProvidedColors) {
      for (let c = 0; c < palette.length; c++) isGreyIdx[c] = false;
    }

    // Grey entries with significant pixel coverage are real design colors
    // (shoe heels, shadows), not anti-alias artifacts. Exempt them.
    let totalOpaque = 0;
    const greyPixelCounts = new Array(palette.length).fill(0);
    for (let i = 0; i < w * h; i++) {
      if (assignment[i] === 255) continue;
      totalOpaque++;
      if (isGreyIdx[assignment[i]]) greyPixelCounts[assignment[i]]++;
    }
    for (let c = 0; c < palette.length; c++) {
      if (isGreyIdx[c] && totalOpaque > 0 && greyPixelCounts[c] / totalOpaque > 0.01) {
        isGreyIdx[c] = false;
      }
    }

    for (let pass = 0; pass < 12; pass++) {
      let changed = 0;
      const next = new Uint8Array(assignment);

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = y * w + x;
          if (assignment[idx] === 255 || !isGreyIdx[assignment[idx]]) continue;

          const colorVotes: Record<number, number> = {};
          for (let dy = -1; dy <= 1; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= h) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = x + dx;
              if (nx < 0 || nx >= w) continue;
              const nColor = assignment[ny * w + nx];
              if (nColor === 255 || isGreyIdx[nColor] || isBlackIdx[nColor]) continue;
              colorVotes[nColor] = (colorVotes[nColor] || 0) + 1;
            }
          }

          let bestColor = assignment[idx];
          let bestCount = 0;
          for (const [color, count] of Object.entries(colorVotes)) {
            if (count > bestCount) {
              bestCount = count;
              bestColor = parseInt(color);
            }
          }
          if (bestCount > 0) {
            next[idx] = bestColor;
            changed++;
          }
        }
      }

      for (let i = 0; i < w * h; i++) assignment[i] = next[i];
      if (changed === 0) break;
    }

    for (let i = 0; i < w * h; i++) {
      if (assignment[i] === 255) continue;
      if (!isGreyIdx[assignment[i]]) continue;

      const px = i % w;
      const py = (i - px) / w;
      const r = pixels[i * 3], g = pixels[i * 3 + 1], b = pixels[i * 3 + 2];

      // Spatial proximity bias: count non-grey palette colors within 10px radius
      const RADIUS = 10;
      const nearbyVotes: Record<number, number> = {};
      const x0 = Math.max(0, px - RADIUS), x1 = Math.min(w - 1, px + RADIUS);
      const y0 = Math.max(0, py - RADIUS), y1 = Math.min(h - 1, py + RADIUS);
      const r2 = RADIUS * RADIUS;
      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          const dx = nx - px, dy = ny - py;
          if (dx * dx + dy * dy > r2) continue;
          const nc = assignment[ny * w + nx];
          if (nc === 255 || isGreyIdx[nc]) continue;
          nearbyVotes[nc] = (nearbyVotes[nc] || 0) + 1;
        }
      }

      // Prefer spatially near colors; fall back to colorimetric nearest
      let bestIdx = assignment[i];
      let bestScore = Infinity;
      for (let c = 0; c < palette.length; c++) {
        if (isGreyIdx[c]) continue;
        const colorDist = colorDistanceSq(r, g, b, palette[c][0], palette[c][1], palette[c][2]);
        // Nearby colors get a proximity bonus (lower score = better)
        const proximityBonus = nearbyVotes[c] ? nearbyVotes[c] * 500 : 0;
        const score = colorDist - proximityBonus;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = c;
        }
      }
      assignment[i] = bestIdx;
    }

    // ── Boundary white cleanup ──────────────────────────────────
    // White is a legitimate thread color (gloves, eyes) but thin
    // strips of white at anti-aliased edges create visible outline
    // paths. Absorb white pixels mostly surrounded by non-white.
    const isWhiteIdx = palette.map(([r, g, b]) => r > 240 && g > 240 && b > 240);

    if (isWhiteIdx.some(Boolean)) {
      for (let pass = 0; pass < 4; pass++) {
        let changed = 0;
        const next = new Uint8Array(assignment);

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = y * w + x;
            if (assignment[idx] === 255 || !isWhiteIdx[assignment[idx]]) continue;

            let whiteNeighbors = 0;
            let totalNeighbors = 0;
            const colorVotes: Record<number, number> = {};

            for (let dy = -1; dy <= 1; dy++) {
              const ny = y + dy;
              if (ny < 0 || ny >= h) continue;
              for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                const nx = x + dx;
                if (nx < 0 || nx >= w) continue;
                const nColor = assignment[ny * w + nx];
                if (nColor === 255) continue;
                totalNeighbors++;
                if (isWhiteIdx[nColor]) {
                  whiteNeighbors++;
                } else if (!isBlackIdx[nColor]) {
                  colorVotes[nColor] = (colorVotes[nColor] || 0) + 1;
                }
              }
            }

            if (totalNeighbors > 0 && whiteNeighbors < totalNeighbors * 0.4) {
              let bestColor = assignment[idx];
              let bestCount = 0;
              for (const [color, count] of Object.entries(colorVotes)) {
                if (count > bestCount) {
                  bestCount = count;
                  bestColor = parseInt(color);
                }
              }
              if (bestCount > 0) {
                next[idx] = bestColor;
                changed++;
              }
            }
          }
        }

        for (let i = 0; i < w * h; i++) assignment[i] = next[i];
        if (changed === 0) break;
      }
    }

    // ── Grey-near-black absorption ────────────────────────────────
    // Grey pixels adjacent to black are anti-alias fringe from the
    // outline, not real design colors. Reassign them to the nearest
    // chromatic neighbor so they don't trace as a visible inner outline.
    const isGreyLikeIdx = palette.map(([r, g, b]) => {
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      return (mx - mn) < 40 && lum > 25 && lum < 235;
    });

    for (let pass = 0; pass < 8; pass++) {
      let changed = 0;
      const next = new Uint8Array(assignment);

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = y * w + x;
          const c = assignment[idx];
          if (c === 255 || !isGreyLikeIdx[c]) continue;

          let touchesBlack = false;
          const colorVotes: Record<number, number> = {};
          for (let dy = -1; dy <= 1; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= h) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = x + dx;
              if (nx < 0 || nx >= w) continue;
              const nc = assignment[ny * w + nx];
              if (nc === 255) continue;
              if (isBlackIdx[nc]) { touchesBlack = true; continue; }
              if (isGreyLikeIdx[nc]) continue;
              colorVotes[nc] = (colorVotes[nc] || 0) + 1;
            }
          }

          if (!touchesBlack) continue;

          let bestColor = -1;
          let bestCount = 0;
          for (const [color, count] of Object.entries(colorVotes)) {
            if (count > bestCount) {
              bestCount = count;
              bestColor = parseInt(color);
            }
          }
          if (bestColor >= 0) {
            next[idx] = bestColor;
            changed++;
          } else {
            // No chromatic neighbor — absorb into black
            const blackIdx = palette.findIndex((_, i) => isBlackIdx[i]);
            if (blackIdx >= 0) {
              next[idx] = blackIdx;
              changed++;
            }
          }
        }
      }

      for (let i = 0; i < w * h; i++) assignment[i] = next[i];
      if (changed === 0) break;
    }

    // Trace each color mask
    const activeColorIndices: number[] = [];
    for (let c = 0; c < palette.length; c++) {
      // Build a grayscale mask: 0 (black) where this color, 255 (white) elsewhere
      const mask = Buffer.alloc(w * h);
      let hasPixels = false;
      for (let i = 0; i < w * h; i++) {
        if (assignment[i] === c) {
          mask[i] = 0;   // traced region
          hasPixels = true;
        } else {
          mask[i] = 255;  // background
        }
      }

      if (!hasPixels) continue;

      const paletteLum = 0.299 * palette[c][0] + 0.587 * palette[c][1] + 0.114 * palette[c][2];
      const paletteIsGrey = isGreyIdx[c] === false && (() => {
        const mx = Math.max(palette[c][0], palette[c][1], palette[c][2]);
        const mn = Math.min(palette[c][0], palette[c][1], palette[c][2]);
        return (mx - mn) < 40 && paletteLum > 25 && paletteLum < 235;
      })();
      const erosionPasses = paletteLum < 50 ? 2 : paletteIsGrey ? 2 : 0;
      if (erosionPasses > 0) {
        // Erode dark/grey masks to remove thin boundary strips
        for (let pass = 0; pass < erosionPasses; pass++) {
          const eroded = Buffer.from(mask);
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              if (mask[y * w + x] !== 0) continue;
              if ((y > 0 && mask[(y - 1) * w + x] === 255) ||
                  (y < h - 1 && mask[(y + 1) * w + x] === 255) ||
                  (x > 0 && mask[y * w + (x - 1)] === 255) ||
                  (x < w - 1 && mask[y * w + (x + 1)] === 255)) {
                eroded[y * w + x] = 255;
              }
            }
          }
          for (let i = 0; i < w * h; i++) mask[i] = eroded[i];
        }
      } else {
        // Dilate non-black masks by 1px, but only into background pixels —
        // don't expand into pixels owned by another color region.
        const dilated = Buffer.from(mask);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = y * w + x;
            if (mask[idx] === 0) continue; // already traced
            if (assignment[idx] !== 255 && assignment[idx] !== c) continue;
            if ((y > 0 && mask[(y - 1) * w + x] === 0) ||
                (y < h - 1 && mask[(y + 1) * w + x] === 0) ||
                (x > 0 && mask[y * w + (x - 1)] === 0) ||
                (x < w - 1 && mask[y * w + (x + 1)] === 0)) {
              dilated[idx] = 0;
            }
          }
        }
        for (let i = 0; i < w * h; i++) mask[i] = dilated[i];
      }

      // Convert mask to PNG for Potrace
      const maskPng = await sharp(mask, { raw: { width: w, height: h, channels: 1 } })
        .png()
        .toBuffer();

      // Trace with Potrace
      const svg: string = await new Promise((resolve, reject) => {
        potrace.trace(maskPng, {
          turdSize: 2,   // preserve thin features (smiles, outlines)
          alphaMax: 0.7, // tighter corner preservation
          optTolerance: 0.1, // less curve smoothing for detail
          threshold: 128,
          color: threadColors[c],
          background: 'transparent',
          turnPolicy: 'minority' as const,
        }, (err: Error | null, result: string) => {
          if (err) reject(err);
          else resolve(result);
        });
      });

      // Extract <path> elements from Potrace output
      const paths = svg.match(/<path[^>]*\/?\s*>/g) || [];
      if (paths.length > 0) {
        activeColorIndices.push(c);
        const coloredPaths = paths.map(p => {
          if (p.includes('fill=')) {
            return p.replace(/fill="[^"]*"/, `fill="${threadColors[c]}"`);
          }
          return p.replace('<path', `<path fill="${threadColors[c]}"`);
        });
        pathGroups.push(
          `  <g id="color-${c}" data-thread-color="${threadColors[c]}">\n${coloredPaths.join('\n')}\n  </g>`
        );
      }
    }

    if (pathGroups.length === 0) {
      return NextResponse.json(
        { success: false, error: 'No paths traced from the image.' },
        { status: 422 },
      );
    }

    // Build combined multi-color SVG (no fixed width/height so it scales to container)
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg"
     viewBox="0 0 ${w} ${h}">
${pathGroups.join('\n')}
</svg>`;

    const activeColors = activeColorIndices.map(i => threadColors[i]);
    return NextResponse.json({
      success: true,
      svg,
      colorCount: pathGroups.length,
      detectedColors: activeColors,
    });
  } catch (error) {
    console.error('Color trace error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Color tracing failed.' },
      { status: 500 },
    );
  }
}
