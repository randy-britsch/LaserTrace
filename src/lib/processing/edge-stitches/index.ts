'use client';

import { STITCH, JUMP, TRIM } from '../stitch-pipeline/types';
import type { Stitch } from '../stitch-pipeline/types';
import { imageDataToGrayscale, sobelEdgeDetect } from './sobel-detector';
import { traceEdgeChains } from './chain-tracer';
import { simplifyPath, resamplePath } from './path-simplifier';

const MAX_DIM = 400;
const EDGE_THRESHOLD = 70;
const SIMPLIFY_TOLERANCE = 3.0;
const RESAMPLE_SPACING = 6.0;
const MAX_EDGE_STITCHES = 3000;

export async function generateEdgeStitches(
  imageDataUrl: string,
): Promise<{ stitches: Stitch[]; width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const origW = img.naturalWidth;
      const origH = img.naturalHeight;

      const scale = Math.min(1, MAX_DIM / Math.max(origW, origH));
      const pw = Math.round(origW * scale);
      const ph = Math.round(origH * scale);

      const canvas = document.createElement('canvas');
      canvas.width = pw;
      canvas.height = ph;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, pw, ph);

      const imageData = ctx.getImageData(0, 0, pw, ph);
      const raw = generateEdgeStitchesFromImageData(imageData, pw, ph);

      if (scale !== 1) {
        const inv = 1 / scale;
        for (const s of raw.stitches) { s.x *= inv; s.y *= inv; }
      }

      resolve({ stitches: raw.stitches, width: origW, height: origH });
    };
    img.onerror = () => resolve({ stitches: [], width: 0, height: 0 });
    img.src = imageDataUrl;
  });
}

export function generateEdgeStitchesFromImageData(
  imageData: ImageData,
  width: number,
  height: number,
): { stitches: Stitch[]; width: number; height: number } {
  const grayscale = imageDataToGrayscale(imageData.data, width, height);
  const edgeMag = sobelEdgeDetect(grayscale, width, height);

  // Filter out transparent pixels from the edge map
  const px = imageData.data;
  for (let i = 0; i < width * height; i++) {
    if (px[i * 4 + 3] <= 128) edgeMag[i] = 0;
  }

  const chains = traceEdgeChains(edgeMag, width, height, EDGE_THRESHOLD);

  const processed = chains
    .map(p => simplifyPath(p, SIMPLIFY_TOLERANCE))
    .map(p => resamplePath(p, RESAMPLE_SPACING))
    .filter(p => p.length >= 2);

  const stitches: Stitch[] = [];
  let stitchCount = 0;
  for (const path of processed) {
    if (stitchCount >= MAX_EDGE_STITCHES) break;
    if (stitches.length > 0) {
      stitches.push({ x: path[0].x, y: path[0].y, cmd: TRIM });
    }
    stitches.push({ x: path[0].x, y: path[0].y, cmd: JUMP });
    for (let i = 0; i < path.length; i++) {
      stitches.push({ x: path[i].x, y: path[i].y, cmd: STITCH });
      stitchCount++;
    }
  }

  return { stitches, width, height };
}
