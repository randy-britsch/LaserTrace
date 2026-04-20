/**
 * Image Preprocessing Module
 *
 * Handles all raster image transformations before vectorization:
 * - Grayscale conversion
 * - Thresholding (binary / adaptive)
 * - Optional edge detection (Sobel-based approximation)
 * - Gaussian smoothing / noise reduction
 * - Color inversion
 *
 * Uses Sharp for efficient server-side image manipulation.
 */

import sharp from 'sharp';
import type { ConversionSettings, PreprocessResult } from '../types';

export async function preprocessImage(
  imageBuffer: Buffer,
  settings: ConversionSettings,
): Promise<PreprocessResult> {
  // Step 1: Decode and convert to single-channel grayscale
  let pipeline = sharp(imageBuffer)
    .grayscale()
    .removeAlpha();

  // Step 2: Gaussian smoothing / noise reduction
  if (settings.smoothing > 0) {
    const sigma = settings.smoothing * 0.5; // map 0-10 → 0-5 sigma
    if (sigma >= 0.3) {
      pipeline = pipeline.blur(sigma);
    }
  }

  // Get raw pixel data for manual processing
  const { data: rawData, info } = await pipeline
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const pixels = new Uint8Array(rawData);

  // Step 3: Edge detection (optional – Sobel approximation)
  if (settings.edgeDetection) {
    applyEdgeDetection(pixels, width, height);
  }

  // Step 4: Thresholding
  if (settings.thresholdMode === 'adaptive') {
    applyAdaptiveThreshold(pixels, width, height, settings.threshold);
  } else {
    applyBinaryThreshold(pixels, settings.threshold);
  }

  // Step 5: Invert if requested
  if (settings.invert) {
    for (let i = 0; i < pixels.length; i++) {
      pixels[i] = pixels[i] === 0 ? 255 : 0;
    }
  }

  // Rebuild image from processed pixels
  const outputBuffer = await sharp(Buffer.from(pixels), {
    raw: { width, height, channels: 1 },
  })
    .png()
    .toBuffer();

  return { buffer: outputBuffer, width, height };
}

// ─── Threshold Helpers ──────────────────────────────────────────────────────

function applyBinaryThreshold(pixels: Uint8Array, threshold: number): void {
  for (let i = 0; i < pixels.length; i++) {
    pixels[i] = pixels[i] >= threshold ? 255 : 0;
  }
}

function applyAdaptiveThreshold(
  pixels: Uint8Array,
  width: number,
  height: number,
  baseThreshold: number,
): void {
  const blockSize = 15;
  const C = 10; // Constant subtracted from mean
  const half = Math.floor(blockSize / 2);
  const output = new Uint8Array(pixels.length);

  // Build integral image for fast mean computation
  const integral = new Float64Array((width + 1) * (height + 1));

  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += pixels[y * width + x];
      integral[(y + 1) * (width + 1) + (x + 1)] =
        rowSum + integral[y * (width + 1) + (x + 1)];
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const x1 = Math.max(0, x - half);
      const y1 = Math.max(0, y - half);
      const x2 = Math.min(width - 1, x + half);
      const y2 = Math.min(height - 1, y + half);

      const count = (x2 - x1 + 1) * (y2 - y1 + 1);
      const sum =
        integral[(y2 + 1) * (width + 1) + (x2 + 1)] -
        integral[y1 * (width + 1) + (x2 + 1)] -
        integral[(y2 + 1) * (width + 1) + x1] +
        integral[y1 * (width + 1) + x1];

      const mean = sum / count;
      // Blend adaptive mean with user threshold
      const adaptiveThreshold = mean - C + (baseThreshold - 128) * 0.5;
      output[y * width + x] = pixels[y * width + x] >= adaptiveThreshold ? 255 : 0;
    }
  }

  pixels.set(output);
}

// ─── Edge Detection (Sobel) ─────────────────────────────────────────────────

function applyEdgeDetection(
  pixels: Uint8Array,
  width: number,
  height: number,
): void {
  const output = new Uint8Array(pixels.length);

  // Sobel kernels
  const gx = [-1, 0, 1, -2, 0, 2, -1, 0, 1];
  const gy = [-1, -2, -1, 0, 0, 0, 1, 2, 1];

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      let sumX = 0;
      let sumY = 0;

      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          const pixel = pixels[(y + ky) * width + (x + kx)];
          const ki = (ky + 1) * 3 + (kx + 1);
          sumX += pixel * gx[ki];
          sumY += pixel * gy[ki];
        }
      }

      const magnitude = Math.min(255, Math.sqrt(sumX * sumX + sumY * sumY));
      output[y * width + x] = magnitude;
    }
  }

  pixels.set(output);
}
