/**
 * Palette quantization — pure-JS k-means on RGB pixels.
 *
 * Logos and flat-graphic art are well-described by a small palette. This
 * primitive returns a fixed-size palette that minimizes mean squared
 * RGB distance to a sub-sample of the source pixels. Initialization is
 * deterministic (linear seed sweep across the sample) so test outputs
 * are stable.
 *
 * Output also reports per-cluster pixel coverage and the fraction of
 * total sampled pixels each cluster owns, which lets callers measure
 * "is this image well-described by ≤K colors?" without re-iterating.
 */

import type { GrayImage } from './grayscale';

export interface QuantizedPalette {
  /** Each centroid as `[r, g, b]` integers in [0, 255]. */
  centroids: [number, number, number][];
  /** Pixel count assigned to each centroid (parallel to `centroids`). */
  counts: number[];
  /** counts[i] / total — fraction of the sampled image owned by each centroid. */
  fractions: number[];
  /** Total pixels examined (after `sampleStride`). */
  totalSampled: number;
  /** Iterations actually run (≤ maxIterations). */
  iterations: number;
}

export interface QuantizeOptions {
  /** Target palette size. Defaults to 6. */
  k?: number;
  /** Pixel-stride sub-sampling; 1 = every pixel. Defaults to 4. */
  sampleStride?: number;
  /** Cap on k-means iterations. Defaults to 12. */
  maxIterations?: number;
  /** Treat alpha < this as transparent and skip from the sample. */
  alphaThreshold?: number;
}

/**
 * Quantize an RGBA image to a fixed palette via deterministic k-means.
 *
 * Strategy:
 *   1. Sub-sample pixels at `sampleStride` and collect [r,g,b] vectors,
 *      skipping any pixel whose alpha < `alphaThreshold`.
 *   2. Initialize centroids by linear sweep through the sorted-by-luma
 *      sample (deterministic; no Math.random).
 *   3. Lloyd's algorithm: assign → recompute → repeat until centroids
 *      stop moving or `maxIterations` reached.
 */
export function quantizePalette(
  rgba: Buffer,
  width: number,
  height: number,
  options: QuantizeOptions = {},
): QuantizedPalette {
  const k = Math.max(1, options.k ?? 6);
  const stride = Math.max(1, options.sampleStride ?? 4);
  const maxIter = Math.max(1, options.maxIterations ?? 12);
  const alphaMin = options.alphaThreshold ?? 16;

  // 1. Collect samples.
  const samples: [number, number, number][] = [];
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      const i = (y * width + x) * 4;
      if (rgba[i + 3] < alphaMin) continue;
      samples.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
    }
  }
  if (samples.length === 0) {
    return { centroids: [], counts: [], fractions: [], totalSampled: 0, iterations: 0 };
  }

  // 2. Deterministic centroid init: farthest-point ("k-means++"-style)
  //    seeding. Pick the lowest-luma sample as the first seed (stable),
  //    then for each subsequent seed pick the sample with the largest
  //    minimum squared distance to all chosen seeds. Ties broken by
  //    sample index → fully reproducible.
  const centroids: [number, number, number][] = [];
  let firstIdx = 0;
  let firstLuma = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const l = 0.299 * samples[i][0] + 0.587 * samples[i][1] + 0.114 * samples[i][2];
    if (l < firstLuma) { firstLuma = l; firstIdx = i; }
  }
  centroids.push([samples[firstIdx][0], samples[firstIdx][1], samples[firstIdx][2]]);
  const minDist = new Float64Array(samples.length).fill(Infinity);
  while (centroids.length < k) {
    const last = centroids[centroids.length - 1];
    let bestIdx = -1;
    let bestVal = -1;
    for (let i = 0; i < samples.length; i++) {
      const dr = samples[i][0] - last[0];
      const dg = samples[i][1] - last[1];
      const db = samples[i][2] - last[2];
      const d = dr * dr + dg * dg + db * db;
      if (d < minDist[i]) minDist[i] = d;
      if (minDist[i] > bestVal) { bestVal = minDist[i]; bestIdx = i; }
    }
    if (bestIdx === -1 || bestVal === 0) break; // no more distinct points
    centroids.push([samples[bestIdx][0], samples[bestIdx][1], samples[bestIdx][2]]);
  }

  // 3. Lloyd's algorithm.
  const assign = new Int32Array(samples.length);
  let iterations = 0;
  for (; iterations < maxIter; iterations++) {
    let changed = false;
    // Assign step.
    for (let s = 0; s < samples.length; s++) {
      const sa = samples[s];
      let bestK = 0;
      let bestD = Infinity;
      for (let c = 0; c < centroids.length; c++) {
        const dr = sa[0] - centroids[c][0];
        const dg = sa[1] - centroids[c][1];
        const db = sa[2] - centroids[c][2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) { bestD = d; bestK = c; }
      }
      if (assign[s] !== bestK) {
        assign[s] = bestK;
        changed = true;
      }
    }
    if (!changed && iterations > 0) break;

    // Recompute centroids.
    const sumR = new Float64Array(centroids.length);
    const sumG = new Float64Array(centroids.length);
    const sumB = new Float64Array(centroids.length);
    const cnt = new Int32Array(centroids.length);
    for (let s = 0; s < samples.length; s++) {
      const a = assign[s];
      sumR[a] += samples[s][0];
      sumG[a] += samples[s][1];
      sumB[a] += samples[s][2];
      cnt[a]++;
    }
    for (let c = 0; c < centroids.length; c++) {
      if (cnt[c] === 0) continue; // empty cluster — keep prior centroid
      centroids[c] = [
        Math.round(sumR[c] / cnt[c]),
        Math.round(sumG[c] / cnt[c]),
        Math.round(sumB[c] / cnt[c]),
      ];
    }
  }

  // Final assignment counts.
  const counts: number[] = new Array(centroids.length).fill(0);
  for (let s = 0; s < samples.length; s++) counts[assign[s]]++;
  const fractions = counts.map((n) => n / samples.length);

  return { centroids, counts, fractions, totalSampled: samples.length, iterations };
}

/**
 * Edge-sharpness score for the image. Defined as the fraction of
 * gradient pixels (Sobel magnitude > `edgeThreshold`) whose magnitude
 * is in the upper third of the histogram. High values mean edges are
 * concentrated at hard step boundaries (logos), low values mean
 * gradients spread across many magnitudes (photos, soft renders).
 */
export function edgeSharpnessScore(gray: GrayImage, edgeThreshold = 32): number {
  const { data, width, height } = gray;
  const mags: number[] = [];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const gx =
        -data[i - width - 1] - 2 * data[i - 1] - data[i + width - 1] +
        data[i - width + 1] + 2 * data[i + 1] + data[i + width + 1];
      const gy =
        -data[i - width - 1] - 2 * data[i - width] - data[i - width + 1] +
        data[i + width - 1] + 2 * data[i + width] + data[i + width + 1];
      const m = Math.abs(gx) + Math.abs(gy);
      if (m > edgeThreshold) mags.push(m);
    }
  }
  if (mags.length === 0) return 0;
  // 95th percentile sets the upper-third boundary.
  mags.sort((a, b) => a - b);
  const p95 = mags[Math.floor(mags.length * 0.95)];
  const cutoff = p95 * (2 / 3);
  let strong = 0;
  for (const m of mags) if (m >= cutoff) strong++;
  return strong / mags.length;
}
