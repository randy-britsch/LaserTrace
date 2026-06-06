/**
 * Standard Hough line transform.
 *
 * For each foreground pixel `(x, y)` in the edge mask, increments the
 * accumulator at every `(theta, rho = x*cos(theta) + y*sin(theta))`
 * cell. Returns the top-K peaks above a vote floor, with non-maximum
 * suppression in (rho, theta) neighborhood.
 *
 * Theta is in radians, range [0, π). Rho is in pixels, range
 * [-diag, +diag] mapped to [0, 2*diag] for indexing.
 *
 * Status: M-perc-5.
 */

import type { BinaryImage } from './threshold';

export interface HoughLine {
  /** Angle in radians; 0 = vertical line, π/2 = horizontal line. */
  theta: number;
  /** Signed perpendicular distance from origin (top-left), in pixels. */
  rho: number;
  /** Vote count in the accumulator. */
  votes: number;
}

export interface HoughOptions {
  /** Number of theta bins across [0, π). Default 180 (1° resolution). */
  thetaBins?: number;
  /** Rho resolution in pixels. Default 1. */
  rhoStep?: number;
  /** Minimum vote count for a peak to be returned. Default 30. */
  minVotes?: number;
  /** Maximum number of peaks to return. Default 32. */
  maxPeaks?: number;
  /** NMS half-window in theta bins. Default 2. */
  nmsTheta?: number;
  /** NMS half-window in rho bins. Default 4. */
  nmsRho?: number;
}

export function houghLines(mask: BinaryImage, options: HoughOptions = {}): HoughLine[] {
  const thetaBins = options.thetaBins ?? 180;
  const rhoStep = options.rhoStep ?? 1;
  const minVotes = options.minVotes ?? 30;
  const maxPeaks = options.maxPeaks ?? 32;
  const nmsTheta = options.nmsTheta ?? 2;
  const nmsRho = options.nmsRho ?? 4;

  const { data, width, height } = mask;
  const diag = Math.ceil(Math.hypot(width, height));
  const rhoBins = Math.ceil((2 * diag) / rhoStep) + 1;

  const cosT = new Float32Array(thetaBins);
  const sinT = new Float32Array(thetaBins);
  for (let t = 0; t < thetaBins; t++) {
    const theta = (Math.PI * t) / thetaBins;
    cosT[t] = Math.cos(theta);
    sinT[t] = Math.sin(theta);
  }

  // Accumulator indexed [theta][rhoBin].
  const acc = new Uint32Array(thetaBins * rhoBins);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[y * width + x] === 0) continue;
      for (let t = 0; t < thetaBins; t++) {
        const r = x * cosT[t] + y * sinT[t];
        const rb = Math.round((r + diag) / rhoStep);
        if (rb < 0 || rb >= rhoBins) continue;
        acc[t * rhoBins + rb]++;
      }
    }
  }

  // Collect candidates, sort by votes desc, NMS-filter.
  type Candidate = { t: number; rb: number; votes: number };
  const candidates: Candidate[] = [];
  for (let t = 0; t < thetaBins; t++) {
    for (let rb = 0; rb < rhoBins; rb++) {
      const v = acc[t * rhoBins + rb];
      if (v >= minVotes) candidates.push({ t, rb, votes: v });
    }
  }
  candidates.sort((a, b) => b.votes - a.votes);

  const peaks: HoughLine[] = [];
  const taken = new Uint8Array(thetaBins * rhoBins);
  for (const c of candidates) {
    if (peaks.length >= maxPeaks) break;
    if (taken[c.t * rhoBins + c.rb]) continue;
    peaks.push({
      theta: (Math.PI * c.t) / thetaBins,
      rho: c.rb * rhoStep - diag,
      votes: c.votes,
    });
    for (let dt = -nmsTheta; dt <= nmsTheta; dt++) {
      const tt = c.t + dt;
      if (tt < 0 || tt >= thetaBins) continue;
      for (let dr = -nmsRho; dr <= nmsRho; dr++) {
        const rr = c.rb + dr;
        if (rr < 0 || rr >= rhoBins) continue;
        taken[tt * rhoBins + rr] = 1;
      }
    }
  }
  return peaks;
}
