/**
 * POST /api/color-trace
 *
 * Color-aware tracing for embroidery.
 * Auto-detects dominant colors from the image via median-cut quantization,
 * then traces each color region separately with Potrace.
 * Returns a multi-color SVG plus the detected palette.
 */

import { NextRequest, NextResponse } from 'next/server';
import type { OverlayOptions } from 'sharp';
import {
  absorbGreyNearBlackPixels,
  getGreyNearBlackAbsorptionMask,
} from '@/lib/color-trace-cleanup';
import {
  hexToRgb,
  colorDistanceSq,
  detectEdgeBackground,
  extractDominantColors,
  shouldSkipNearWhitePixel,
  smoothShadedColorAssignment,
} from '@/lib/color-quantization';

export const maxDuration = 30;

const MAX_BODY_SIZE = 10 * 1024 * 1024;
const PHOTO_COLOR_MERGE_THRESHOLD = 6000;
const PHOTO_WHITE_MIN_RATIO = 0.005;
const SHADED_TRACE_SMOOTH_RADIUS = 7;

interface TextMask {
  x: number;
  y: number;
  width: number;
  height: number;
  padding?: number;
}

interface ColorTraceRequest {
  imageData: string;
  threadColors?: string[];   // optional override — auto-detects if empty/absent
  hoopWidth: number;
  hoopHeight: number;
  textMasks?: TextMask[];    // regions to white out before tracing (text replacement)
}

function splitCompoundPath(pathElement: string): string[] {
  const dMatch = pathElement.match(/\bd="([^"]*)"/i);
  if (!dMatch) return [pathElement];

  const subpaths = dMatch[1]
    .match(/[Mm][^Mm]*/g)
    ?.map(subpath => subpath.trim())
    .filter(Boolean) ?? [];

  if (subpaths.length <= 1) return [pathElement];

  return subpaths.map(subpath =>
    pathElement.replace(/\bd="[^"]*"/i, `d="${subpath}"`),
  );
}

function colorizePath(pathElement: string, color: string, fillMode?: 'solid'): string {
  let next = pathElement;
  if (next.includes('fill=')) {
    next = next.replace(/fill="[^"]*"/, `fill="${color}"`);
  } else {
    next = next.replace('<path', `<path fill="${color}"`);
  }

  if (fillMode === 'solid' && !/\bdata-fill-mode\s*=/.test(next)) {
    next = next.replace('<path', '<path data-fill-mode="solid"');
  }

  return next;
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
    const { imageData } = body;

    if (!imageData) {
      return NextResponse.json(
        { success: false, error: 'Missing imageData.' },
        { status: 400 },
      );
    }

    const sharp = (await import('sharp')).default;
    const potrace = await import('potrace');

    const base64Data = imageData.replace(/^data:image\/\w+;base64,/, '');
    let imageBuffer: Buffer = Buffer.from(base64Data, 'base64');

    // Keep the (possibly padded) text-mask rects in original-image space so we
    // can re-apply them as alpha-zero exclusions after the resize+RGBA step.
    // Painting white pixels alone isn't enough: the color quantizer would
    // promote that white block to a thread color and potrace would emit its
    // rectangular perimeter, which then shows up as a strange border around
    // the text overlay when outlineOnly is enabled.
    const origMaskRects: { x: number; y: number; w: number; h: number }[] = [];

    // Apply text masks BEFORE quantization so the original lettering does not
    // contribute pixels (otherwise the trace re-emits it underneath the
    // user-provided text overlay).
    if (Array.isArray(body.textMasks) && body.textMasks.length > 0) {
      const srcMeta = await sharp(imageBuffer).metadata();
      const imgW = srcMeta.width ?? 0;
      const imgH = srcMeta.height ?? 0;
      const composites: OverlayOptions[] = [];
      for (const mask of body.textMasks) {
        const pad = mask.padding || 0;
        const mx = Math.max(0, Math.round(mask.x - pad));
        const my = Math.max(0, Math.round(mask.y - pad));
        const mw = Math.min(imgW - mx, Math.round(mask.width + pad * 2));
        const mh = Math.min(imgH - my, Math.round(mask.height + pad * 2));
        if (mw <= 0 || mh <= 0) continue;
        const whiteBlock = await sharp({
          create: { width: mw, height: mh, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
        }).png().toBuffer();
        composites.push({ input: whiteBlock, left: mx, top: my });
        origMaskRects.push({ x: mx, y: my, w: mw, h: mh });
      }
      if (composites.length > 0) {
        imageBuffer = await sharp(imageBuffer).composite(composites).toBuffer();
      }
    }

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

    // Zero the alpha mask inside each text-mask rect so the pipeline treats
    // those pixels as background (no color group, no traced rectangle).
    if (origMaskRects.length > 0) {
      for (const rect of origMaskRects) {
        const rx0 = Math.max(0, Math.floor(rect.x * scaleFactor));
        const ry0 = Math.max(0, Math.floor(rect.y * scaleFactor));
        const rx1 = Math.min(w, Math.ceil((rect.x + rect.w) * scaleFactor));
        const ry1 = Math.min(h, Math.ceil((rect.y + rect.h) * scaleFactor));
        for (let yy = ry0; yy < ry1; yy++) {
          for (let xx = rx0; xx < rx1; xx++) {
            alphaMask[yy * w + xx] = 0;
          }
        }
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
    const detectedColors = extractDominantColors(pixels, w * h, alphaMask, {
      mergeThreshold: PHOTO_COLOR_MERGE_THRESHOLD,
      whiteMinRatio: PHOTO_WHITE_MIN_RATIO,
      maxColors: 12,
    });
    const usingProvidedColors = !!(providedColors && providedColors.length >= 2);
    const threadColors = usingProvidedColors ? providedColors : detectedColors;
    const palette = threadColors.map(hexToRgb);

    // Check if white is in the palette (don't skip white pixels if so)
    const hasWhiteThread = palette.some(([r, g, b]) => r > 240 && g > 240 && b > 240);

    // Pre-compute which palette entries are dark-and-achromatic (black/near-black).
    // Used during pixel classification to bias chromatic pixels away from these
    // entries — otherwise dark-red-shadow pixels (e.g. rgb(50,5,5)) land closer
    // to pure black than to bright red by raw RGB distance, ballooning the
    // "black" region in cartoon-style images (Knuckles is the canonical case:
    // black wins 60%+ of pixels and overdraws the bright body color).
    const isDarkAchromaticPaletteIdx = palette.map(([r, g, b]) => {
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      return lum < 60 && sat < 0.2;
    });

    // Dominant-channel identity for each palette entry. RGB-distance-only
    // matching breaks when comparing dark colours of different hues — dark
    // red rgb(80,10,10) is numerically closer to dark green (41,79,31) than
    // to bright red (229,16,20), because the green channel weight dominates
    // the distance for both candidates. Bucketing by dominant channel keeps
    // shadowed reds with the red family instead of leaking into green/blue.
    // Returns 0=R, 1=G, 2=B, -1=achromatic (no clear dominant channel).
    const paletteDominant = palette.map(([r, g, b]) => {
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      if (sat < 0.15) return -1;
      if (r >= g && r >= b) return 0;
      if (g >= b) return 1;
      return 2;
    });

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

      // Edge/native alpha detection has already removed true background.
      // Preserve remaining opaque near-white pixels so eyes, highlights, and
      // pale subject regions do not become holes in shaded embroidery traces.
      if (shouldSkipNearWhitePixel(r, g, b, {
        hasWhiteThread,
        preserveOpaqueNearWhite: hasSignificantTransparency,
      })) {
        assignment[i] = 255; // background sentinel
        continue;
      }

      // Bias chromatic pixels (saturation > 0.2) away from dark-achromatic
      // palette entries, and prefer palette entries that share the pixel's
      // dominant colour channel. Raw RGB distance is heavily biased toward
      // black for dark-but-saturated pixels — e.g. rgb(50,5,5) is closer to
      // (0,0,0) and to (41,79,31) than to bright red (229,16,20). Bucketing
      // by dominant channel forces a dark-red shadow into the red family.
      const pxMx = Math.max(r, g, b);
      const pxMn = Math.min(r, g, b);
      const pxSat = pxMx > 0 ? (pxMx - pxMn) / pxMx : 0;
      const isChromaticPixel = pxSat > 0.2;
      const pxDominant = isChromaticPixel
        ? (r >= g && r >= b ? 0 : g >= b ? 1 : 2)
        : -1;

      let bestSameHueIdx = -1;
      let bestSameHueDist = Infinity;
      let bestChromaticIdx = -1;
      let bestChromaticDist = Infinity;
      let bestAnyIdx = 0;
      let bestAnyDist = Infinity;
      for (let c = 0; c < palette.length; c++) {
        const dist = colorDistanceSq(r, g, b, palette[c][0], palette[c][1], palette[c][2]);
        if (dist < bestAnyDist) {
          bestAnyDist = dist;
          bestAnyIdx = c;
        }
        if (!isDarkAchromaticPaletteIdx[c] && dist < bestChromaticDist) {
          bestChromaticDist = dist;
          bestChromaticIdx = c;
        }
        if (
          isChromaticPixel
          && paletteDominant[c] === pxDominant
          && dist < bestSameHueDist
        ) {
          bestSameHueDist = dist;
          bestSameHueIdx = c;
        }
      }

      // Priority for chromatic pixels: same-hue chromatic > any chromatic >
      // dark-achromatic. Achromatic pixels just take the nearest overall.
      assignment[i] = isChromaticPixel
        ? (bestSameHueIdx !== -1
          ? bestSameHueIdx
          : bestChromaticIdx !== -1
            ? bestChromaticIdx
            : bestAnyIdx)
        : bestAnyIdx;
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
      return sat < 0.12 && chromaSpread < 20;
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
    let totalGreyPixels = 0;
    let blackPixelCount = 0;
    const greyPixelCounts = new Array(palette.length).fill(0);
    for (let i = 0; i < w * h; i++) {
      if (assignment[i] === 255) continue;
      totalOpaque++;
      if (isGreyIdx[assignment[i]]) {
        greyPixelCounts[assignment[i]]++;
        totalGreyPixels++;
      }
      if (isBlackIdx[assignment[i]]) {
        blackPixelCount++;
      }
    }

    // Line art detection: black is the primary design content (>30% of opaque)
    // For line art, grey is always anti-aliasing of the black lines — keep it
    // marked for cleanup regardless of coverage.
    const isLineArt = totalOpaque > 0 && blackPixelCount / totalOpaque > 0.3;

    if (isLineArt) {
      // Line art: grey is anti-aliasing, keep all grey marked for cleanup
    } else if (totalOpaque > 0 && totalGreyPixels / totalOpaque > 0.15) {
      // If grey covers >15% of the image, it's intentional (greyscale art,
      // architectural drawings) — skip cleanup entirely.
      for (let c = 0; c < palette.length; c++) isGreyIdx[c] = false;
    } else {
      for (let c = 0; c < palette.length; c++) {
        if (isGreyIdx[c] && totalOpaque > 0 && greyPixelCounts[c] / totalOpaque > 0.005) {
          isGreyIdx[c] = false;
        }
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
    // Only absorb grey colors already identified as anti-alias fringe.
    // Real grey thread colors, including user-provided greys and grey
    // regions with meaningful coverage, must remain grey.
    const absorbGreyNearBlackIdx = getGreyNearBlackAbsorptionMask(
      palette,
      isGreyIdx,
      usingProvidedColors,
    );
    absorbGreyNearBlackPixels({
      assignment,
      width: w,
      height: h,
      isBlackIdx,
      absorbGreyIdx: absorbGreyNearBlackIdx,
    });

    const traceAssignment = isLineArt
      ? assignment
      : smoothShadedColorAssignment(assignment, w, h, palette.length, SHADED_TRACE_SMOOTH_RADIUS);

    // Trace each color mask
    const activeColorIndices: number[] = [];
    for (let c = 0; c < palette.length; c++) {
      // Build a grayscale mask: 0 (black) where this color, 255 (white) elsewhere
      const mask = Buffer.alloc(w * h);
      let hasPixels = false;
      for (let i = 0; i < w * h; i++) {
        if (traceAssignment[i] === c) {
          mask[i] = 0;   // traced region
          hasPixels = true;
        } else {
          mask[i] = 255;  // background
        }
      }

      if (!hasPixels) continue;

      // Clear outer 2px border to eliminate edge artifacts (spurious vertical/horizontal lines)
      const EDGE_CLEAR = 2;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (x < EDGE_CLEAR || x >= w - EDGE_CLEAR || y < EDGE_CLEAR || y >= h - EDGE_CLEAR) {
            mask[y * w + x] = 255;
          }
        }
      }

      const erosionPasses = isLineArt && isGreyIdx[c] ? 2 : 0;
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
            if (traceAssignment[idx] !== 255 && traceAssignment[idx] !== c) continue;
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

      const turdSize = isLineArt ? 2 : 0;

      // Trace with Potrace
      const svg: string = await new Promise((resolve, reject) => {
        potrace.trace(maskPng, {
          turdSize,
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
        const coloredPaths = paths
          .flatMap(path => isLineArt ? [path] : splitCompoundPath(path))
          .map(path => colorizePath(path, threadColors[c], isLineArt ? undefined : 'solid'));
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
