/**
 * POST /api/extract-colors
 *
 * Extracts dominant colors from an uploaded image using median-cut
 * color quantization. Returns a palette of hex colors suitable for
 * embroidery thread assignment.
 */

import { NextRequest, NextResponse } from 'next/server';

export const maxDuration = 10;

const MAX_BODY_SIZE = 10 * 1024 * 1024;

interface ExtractColorsRequest {
  imageData: string;
  maxColors?: number;
}

/**
 * Simple median-cut color quantization.
 * Groups pixels by splitting the color channel with the widest range,
 * recursively halving until we reach the target number of buckets.
 */
function medianCut(pixels: number[][], depth: number): number[][] {
  if (depth === 0 || pixels.length === 0) {
    // Average the bucket
    const avg = [0, 0, 0];
    for (const p of pixels) {
      avg[0] += p[0];
      avg[1] += p[1];
      avg[2] += p[2];
    }
    const n = pixels.length || 1;
    return [[Math.round(avg[0] / n), Math.round(avg[1] / n), Math.round(avg[2] / n)]];
  }

  // Find channel with widest range
  let maxRange = 0;
  let splitChannel = 0;
  for (let ch = 0; ch < 3; ch++) {
    let lo = 255, hi = 0;
    for (const p of pixels) {
      if (p[ch] < lo) lo = p[ch];
      if (p[ch] > hi) hi = p[ch];
    }
    const range = hi - lo;
    if (range > maxRange) {
      maxRange = range;
      splitChannel = ch;
    }
  }

  // Sort by the widest channel and split at median
  pixels.sort((a, b) => a[splitChannel] - b[splitChannel]);
  const mid = Math.floor(pixels.length / 2);

  return [
    ...medianCut(pixels.slice(0, mid), depth - 1),
    ...medianCut(pixels.slice(mid), depth - 1),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}

function colorDistanceSq(
  r1: number, g1: number, b1: number,
  r2: number, g2: number, b2: number,
): number {
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return dr * dr + dg * dg + db * db;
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

    const body = await request.json() as ExtractColorsRequest;
    const { imageData, maxColors = 8 } = body;

    if (!imageData) {
      return NextResponse.json(
        { success: false, error: 'Missing imageData.' },
        { status: 400 },
      );
    }

    const sharp = (await import('sharp')).default;

    const base64Data = imageData.replace(/^data:image\/\w+;base64,/, '');
    const imageBuffer = Buffer.from(base64Data, 'base64');

    // Resize small for speed
    const { data: rawData, info } = await sharp(imageBuffer)
      .resize(150, 150, { fit: 'inside' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const pixels = new Uint8Array(rawData);
    const totalPixels = info.width * info.height;

    // Collect non-white, non-near-white pixels
    const colorPixels: number[][] = [];
    for (let i = 0; i < totalPixels; i++) {
      const r = pixels[i * 3];
      const g = pixels[i * 3 + 1];
      const b = pixels[i * 3 + 2];

      // Skip near-white (background) and near-black (outline — we'll add black separately)
      if (r > 235 && g > 235 && b > 235) continue;

      colorPixels.push([r, g, b]);
    }

    if (colorPixels.length === 0) {
      return NextResponse.json({
        success: true,
        colors: ['#111827'],
      });
    }

    // Median-cut quantization: depth = log2(maxColors)
    const depth = Math.round(Math.log2(Math.max(2, Math.min(16, maxColors))));
    const rawPalette = medianCut(colorPixels, depth);

    // Deduplicate similar colors (merge if distance < threshold)
    const MERGE_THRESHOLD = 2500; // ~50 units in each channel
    const merged: number[][] = [];
    for (const color of rawPalette) {
      let isDuplicate = false;
      for (const existing of merged) {
        if (colorDistanceSq(color[0], color[1], color[2], existing[0], existing[1], existing[2]) < MERGE_THRESHOLD) {
          isDuplicate = true;
          break;
        }
      }
      if (!isDuplicate) {
        merged.push(color);
      }
    }

    // Sort by luminance (dark to light)
    merged.sort((a, b) => {
      const lumA = 0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2];
      const lumB = 0.299 * b[0] + 0.587 * b[1] + 0.114 * b[2];
      return lumA - lumB;
    });

    const colors = merged.map(c => rgbToHex(c[0], c[1], c[2]));

    return NextResponse.json({
      success: true,
      colors,
    });
  } catch (error) {
    console.error('Color extraction error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Color extraction failed.' },
      { status: 500 },
    );
  }
}
