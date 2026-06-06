/**
 * Binary thresholding for grayscale images.
 *
 * `thresholdBinary` produces a 0/1 mask where pixels ≤ `threshold` are 1
 * ("dark"). `otsuThreshold` returns the level Otsu's method picks; pass
 * it to `thresholdBinary` for adaptive dark/light separation on cartoon
 * line art.
 *
 * Status: M-perc-2.
 */

import type { GrayImage } from './grayscale';

export interface BinaryImage {
  data: Uint8Array;
  width: number;
  height: number;
}

/**
 * Threshold a grayscale image. Output pixel is 1 when input pixel is
 * "dark" (≤ `threshold`), 0 otherwise.
 */
export function thresholdBinary(gray: GrayImage, threshold: number): BinaryImage {
  const out = new Uint8Array(gray.data.length);
  for (let i = 0; i < gray.data.length; i++) {
    out[i] = gray.data[i] <= threshold ? 1 : 0;
  }
  return { data: out, width: gray.width, height: gray.height };
}

/**
 * Compute Otsu's optimal threshold (0..255) — the level that maximizes
 * between-class variance over the pixel-intensity histogram. When several
 * threshold values tie for the maximum (e.g. a perfectly bimodal image
 * with no intermediate intensities), returns the midpoint of the tied
 * range so callers get a stable, scale-invariant pick.
 */
export function otsuThreshold(gray: GrayImage): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.data.length; i++) hist[gray.data[i]]++;

  const total = gray.data.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let firstBest = 127;
  let lastBest = 127;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;

    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxVar) {
      maxVar = between;
      firstBest = t;
      lastBest = t;
    } else if (between === maxVar) {
      lastBest = t;
    }
  }
  return ((firstBest + lastBest) / 2) | 0;
}
