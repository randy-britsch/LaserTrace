/**
 * Image Preprocessing Module
 *
 * Handles all raster image transformations before vectorization:
 * - Grayscale conversion
 * - Thresholding (binary / adaptive)
 * - Canny edge detection with non-maximum suppression and hysteresis
 *   (ported from Inkscape's trace/filterset.cpp)
 * - Gaussian smoothing / noise reduction
 * - Color inversion
 * - Multi-scan brightness filtering (Inkscape brightness_multi pattern)
 * - Color quantization for banding (Inkscape quant pattern)
 *
 * Uses Sharp for efficient server-side image manipulation.
 */

import sharp from 'sharp';
import type { ConversionSettings, PreprocessResult } from '../types';

export async function preprocessImage(
  imageBuffer: Buffer,
  settings: ConversionSettings,
): Promise<PreprocessResult> {
  // Step 0: Mask text regions with white before any processing
  let inputBuffer = imageBuffer;
  if (settings.textMasks && settings.textMasks.length > 0) {
    const meta = await sharp(imageBuffer).metadata();
    const imgW = meta.width ?? 0;
    const imgH = meta.height ?? 0;

    const composites: sharp.OverlayOptions[] = [];
    for (const mask of settings.textMasks) {
      const pad = mask.padding || 0;
      const x = Math.max(0, Math.round(mask.x - pad));
      const y = Math.max(0, Math.round(mask.y - pad));
      const w = Math.min(imgW - x, Math.round(mask.width + pad * 2));
      const h = Math.min(imgH - y, Math.round(mask.height + pad * 2));
      if (w <= 0 || h <= 0) continue;

      const whiteBlock = await sharp({
        create: { width: w, height: h, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
      }).png().toBuffer();

      composites.push({ input: whiteBlock, left: x, top: y });
    }

    if (composites.length > 0) {
      inputBuffer = await sharp(imageBuffer).composite(composites).toBuffer();
    }
  }

  // Step 1: Decode and convert to single-channel grayscale
  // Flatten transparency onto white so transparent areas become white (background)
  // instead of black (which would be traced as dark content)
  let pipeline = sharp(inputBuffer)
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .grayscale()
    .removeAlpha();

  // Step 2: Contrast enhancement for multi-layer modes
  // Brightness_multi benefits from spreading the full grayscale range across 0–255
  // so that layer thresholds produce distinct, well-separated depth bands.
  // Deep Relief uses the original grayscale distribution — normalize/CLAHE would
  // flatten the histogram and make the fixed layer thresholds less meaningful.
  if (settings.traceType === 'brightness_multi') {
    pipeline = pipeline
      .normalize()                     // stretch min/max to 0–255
      .clahe({ width: 3, height: 3 }); // adaptive local contrast
  }

  // Step 3: Gaussian smoothing / noise reduction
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

  // Step 4: Edge detection (optional – full Canny with hysteresis)
  if (settings.edgeDetection) {
    applyEdgeDetection(
      pixels, width, height,
      settings.cannyLowThreshold,
      settings.cannyHighThreshold,
    );
  }

  // Step 5: Thresholding
  // Skip for multi-scan and deep relief — those modes handle brightness
  // separation in the vectorizer and need the full grayscale range intact.
  if (settings.traceType !== 'brightness_multi' && settings.traceType !== 'deep_relief') {
    if (settings.thresholdMode === 'adaptive') {
      applyAdaptiveThreshold(pixels, width, height, settings.threshold);
    } else {
      applyBinaryThreshold(pixels, settings.threshold);
    }
  }

  // Step 6: Invert if requested (skip for multi-layer modes that need intact grayscale)
  if (settings.invert && settings.traceType !== 'brightness_multi' && settings.traceType !== 'deep_relief') {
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

// ─── Edge Detection (Canny — ported from Inkscape's filterset.cpp) ──────────

/**
 * Full Canny edge detection with:
 * 1. Sobel gradient computation
 * 2. Edge direction quantization
 * 3. Non-maximum suppression
 * 4. Hysteresis thresholding (high/low)
 *
 * This matches Inkscape's grayMapCanny() implementation which produces
 * significantly cleaner edges than a basic Sobel magnitude threshold.
 */
function applyEdgeDetection(
  pixels: Uint8Array,
  width: number,
  height: number,
  lowThreshold = 0.1,
  highThreshold = 0.65,
): void {
  const output = new Uint8Array(pixels.length);

  // Sobel kernels (same as Inkscape)
  const sobelX = [-1, 0, 1, -2, 0, 2, -1, 0, 1];
  const sobelY = [1, 2, 1, 0, 0, 0, -1, -2, -1];

  // Intermediate arrays for gradient magnitude and direction
  const magnitude = new Float64Array(width * height);
  const direction = new Uint8Array(width * height); // 0, 45, 90, 135

  // Step 1: Sobel convolution + edge direction
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      let sumX = 0;
      let sumY = 0;
      let sobelIndex = 0;

      for (let i = y - 1; i <= y + 1; i++) {
        for (let j = x - 1; j <= x + 1; j++) {
          const pixel = pixels[i * width + j];
          sumX += pixel * sobelX[sobelIndex];
          sumY += pixel * sobelY[sobelIndex];
          sobelIndex++;
        }
      }

      const mag = Math.min(255, Math.abs(sumX) + Math.abs(sumY));
      magnitude[y * width + x] = mag;

      // Edge direction quantization (Inkscape's fast method)
      let edgeDirection = 0;
      if (sumX === 0) {
        if (sumY !== 0) edgeDirection = 90;
      } else {
        const slope = (sumY * 1024) / sumX;
        if (slope > 2472 || slope < -2472) {       // tan(67.5°) * 1024
          edgeDirection = 90;
        } else if (slope > 414) {                    // tan(22.5°) * 1024
          edgeDirection = 45;
        } else if (slope < -414) {
          edgeDirection = 135;
        }
      }
      direction[y * width + x] = edgeDirection;
    }
  }

  // Step 2: Non-maximum suppression + hysteresis thresholding
  const highThresh = highThreshold * 255;
  const lowThresh = lowThreshold * 255;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const mag = magnitude[idx];
      const dir = direction[idx];

      // Get adjacent pixels in gradient direction
      let leftPixel: number;
      let rightPixel: number;

      if (dir === 0) {
        leftPixel = magnitude[y * width + (x - 1)];
        rightPixel = magnitude[y * width + (x + 1)];
      } else if (dir === 45) {
        leftPixel = magnitude[(y + 1) * width + (x - 1)];
        rightPixel = magnitude[(y - 1) * width + (x + 1)];
      } else if (dir === 90) {
        leftPixel = magnitude[(y - 1) * width + x];
        rightPixel = magnitude[(y + 1) * width + x];
      } else { // 135
        leftPixel = magnitude[(y - 1) * width + (x - 1)];
        rightPixel = magnitude[(y + 1) * width + (x + 1)];
      }

      // Non-maximum suppression: suppress if not local maximum
      if (mag < leftPixel || mag < rightPixel) {
        output[idx] = 255; // white = no edge
        continue;
      }

      // Hysteresis thresholding
      let isEdge: boolean;
      if (mag >= highThresh) {
        isEdge = true;
      } else if (mag < lowThresh) {
        isEdge = false;
      } else {
        // Check 8-connected neighbors for strong edges
        isEdge =
          magnitude[(y - 1) * width + (x - 1)] > highThresh ||
          magnitude[(y - 1) * width + x] > highThresh ||
          magnitude[(y - 1) * width + (x + 1)] > highThresh ||
          magnitude[y * width + (x - 1)] > highThresh ||
          magnitude[y * width + (x + 1)] > highThresh ||
          magnitude[(y + 1) * width + (x - 1)] > highThresh ||
          magnitude[(y + 1) * width + x] > highThresh ||
          magnitude[(y + 1) * width + (x + 1)] > highThresh;
      }

      output[idx] = isEdge ? 0 : 255;
    }
  }

  pixels.set(output);
}

// ─── Multi-Scan Brightness Filter (Inkscape brightness_multi pattern) ───────

/**
 * Generate a grayscale map filtered at a specific brightness threshold,
 * matching Inkscape's brightness filter with floor support.
 */
export function filterBrightness(
  pixels: Uint8Array,
  width: number,
  height: number,
  brightnessThreshold: number,
  brightnessFloor: number,
): Uint8Array {
  const output = new Uint8Array(width * height);
  const cutoff = brightnessThreshold * 255;
  const floor = brightnessFloor * 255;

  for (let i = 0; i < pixels.length; i++) {
    const brightness = pixels[i];
    const isBlack = brightness >= floor && brightness < cutoff;
    output[i] = isBlack ? 0 : 255;
  }

  return output;
}

// ─── Gaussian Smoothing (5x5 kernel matching Inkscape's filterset.cpp) ──────

/**
 * Apply a 5x5 Gaussian blur matching Inkscape's exact kernel from filterset.cpp.
 * Used for pre-smoothing before quantization/multi-scan operations.
 */
export function applyGaussian5x5(
  pixels: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const kernel = [
    2, 4, 5, 4, 2,
    4, 9, 12, 9, 4,
    5, 12, 15, 12, 5,
    4, 9, 12, 9, 4,
    2, 4, 5, 4, 2,
  ];
  const kernelSum = 159;
  const output = new Uint8Array(pixels.length);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x < 2 || x > width - 3 || y < 2 || y > height - 3) {
        output[y * width + x] = pixels[y * width + x];
        continue;
      }

      let sum = 0;
      let ki = 0;
      for (let ky = -2; ky <= 2; ky++) {
        for (let kx = -2; kx <= 2; kx++) {
          sum += pixels[(y + ky) * width + (x + kx)] * kernel[ki++];
        }
      }
      output[y * width + x] = Math.min(255, Math.floor(sum / kernelSum));
    }
  }

  return output;
}
