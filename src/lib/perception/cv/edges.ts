/**
 * Sobel edge detection.
 *
 * Computes Gx/Gy gradients with the standard 3×3 Sobel kernels, then
 * thresholds the gradient magnitude into a binary edge mask. Pixels at
 * the image border are always 0 (kernel can't be applied there).
 *
 * Output is `BinaryImage` so the result composes with `connectedComponents`,
 * `houghLines`, and the rest of `cv/`.
 *
 * Status: M-perc-5.
 */

import type { GrayImage } from './grayscale';
import type { BinaryImage } from './threshold';

export interface SobelOptions {
  /** Magnitude threshold (0..1020). Default 64 catches strong line edges. */
  threshold?: number;
}

export function sobelEdges(gray: GrayImage, options: SobelOptions = {}): BinaryImage {
  const t = options.threshold ?? 64;
  const { data, width, height } = gray;
  const out = new Uint8Array(width * height);

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const tl = data[i - width - 1];
      const tc = data[i - width];
      const tr = data[i - width + 1];
      const ml = data[i - 1];
      const mr = data[i + 1];
      const bl = data[i + width - 1];
      const bc = data[i + width];
      const br = data[i + width + 1];

      const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const mag = Math.abs(gx) + Math.abs(gy);
      out[i] = mag >= t ? 1 : 0;
    }
  }
  return { data: out, width, height };
}
