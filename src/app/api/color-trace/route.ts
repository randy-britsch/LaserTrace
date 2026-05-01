/**
 * POST /api/color-trace
 *
 * Color-aware tracing for embroidery.
 * Quantizes the image to the provided thread colors, then traces each
 * color region separately with Potrace. Returns a multi-color SVG
 * where each path group has the corresponding thread color.
 */

import { NextRequest, NextResponse } from 'next/server';

export const maxDuration = 30;

const MAX_BODY_SIZE = 10 * 1024 * 1024;

interface ColorTraceRequest {
  imageData: string;        // base64-encoded image
  threadColors: string[];   // hex colors e.g. ['#dc2626', '#16a34a']
  hoopWidth: number;        // mm
  hoopHeight: number;       // mm
}

/**
 * Parse hex color to [r, g, b].
 */
function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.substring(0, 2), 16),
    parseInt(h.substring(2, 4), 16),
    parseInt(h.substring(4, 6), 16),
  ];
}

/**
 * Squared Euclidean distance between two RGB colors.
 * Weighted by perceptual importance (red-mean approximation).
 */
function colorDistanceSq(
  r1: number, g1: number, b1: number,
  r2: number, g2: number, b2: number,
): number {
  const rmean = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  // Weighted Euclidean (redmean approximation)
  return (2 + rmean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rmean) / 256) * db * db;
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
    const { imageData, threadColors, hoopWidth, hoopHeight } = body;

    if (!imageData || !threadColors || threadColors.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Missing imageData or threadColors.' },
        { status: 400 },
      );
    }

    const sharp = (await import('sharp')).default;
    const potrace = await import('potrace');

    // Decode and resize for manageable tracing
    const base64Data = imageData.replace(/^data:image\/\w+;base64,/, '');
    const imageBuffer = Buffer.from(base64Data, 'base64');

    // Get original dimensions, resize long edge to max 800px for speed
    const meta = await sharp(imageBuffer).metadata();
    const origW = meta.width ?? 400;
    const origH = meta.height ?? 400;
    const maxDim = 800;
    const scaleFactor = Math.min(1, maxDim / Math.max(origW, origH));
    const w = Math.round(origW * scaleFactor);
    const h = Math.round(origH * scaleFactor);

    // Get raw RGBA pixels
    const { data: rawData } = await sharp(imageBuffer)
      .resize(w, h, { fit: 'fill' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const pixels = new Uint8Array(rawData);
    const palette = threadColors.map(hexToRgb);

    // For each thread color, create a binary mask of nearest-color pixels
    const pathGroups: string[] = [];

    // Classify every pixel to its nearest thread color
    const assignment = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const r = pixels[i * 3];
      const g = pixels[i * 3 + 1];
      const b = pixels[i * 3 + 2];

      // Check if pixel is near-white (background) — skip it
      if (r > 240 && g > 240 && b > 240) {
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

    // Trace each color mask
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

      // Convert mask to PNG for Potrace
      const maskPng = await sharp(mask, { raw: { width: w, height: h, channels: 1 } })
        .png()
        .toBuffer();

      // Trace with Potrace
      const svg: string = await new Promise((resolve, reject) => {
        potrace.trace(maskPng, {
          turdSize: 15,  // suppress small speckles
          alphaMax: 1.0,
          optTolerance: 0.3,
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
        const coloredPaths = paths.map(p => {
          // Ensure fill is set to the thread color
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

    return NextResponse.json({
      success: true,
      svg,
      colorCount: pathGroups.length,
    });
  } catch (error) {
    console.error('Color trace error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Color tracing failed.' },
      { status: 500 },
    );
  }
}
