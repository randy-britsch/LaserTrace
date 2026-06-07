/**
 * Pixel sampling helpers for thread-color derivation.
 *
 * Median over a 5×5 patch (patchRadius=2). Single-pixel sampling on
 * antialiased edges gives garbage thread colors; the patch median is
 * the cheapest defense and what the spec specifies.
 */

import sharp from 'sharp';
import type { Vec2 } from '../../types/feature-record';

export interface RgbaImage {
  rgba: Buffer;
  width: number;
  height: number;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export async function decodeImageToRgba(png: Buffer): Promise<RgbaImage> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { rgba: data, width: info.width, height: info.height };
}

/**
 * Median RGB over a (2*patchRadius+1)^2 patch centered on `point`.
 * Patch is clamped to image bounds. Alpha is ignored.
 */
export function sampleMedianRgb(image: RgbaImage, point: Vec2, patchRadius = 2): Rgb {
  const { rgba, width, height } = image;
  const cx = Math.max(0, Math.min(width - 1, Math.round(point.x)));
  const cy = Math.max(0, Math.min(height - 1, Math.round(point.y)));
  const x0 = Math.max(0, cx - patchRadius);
  const x1 = Math.min(width - 1, cx + patchRadius);
  const y0 = Math.max(0, cy - patchRadius);
  const y1 = Math.min(height - 1, cy + patchRadius);

  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = (y * width + x) * 4;
      rs.push(rgba[i]);
      gs.push(rgba[i + 1]);
      bs.push(rgba[i + 2]);
    }
  }
  return { r: median(rs), g: median(gs), b: median(bs) };
}

function median(xs: number[]): number {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const hh = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${hh(r)}${hh(g)}${hh(b)}`;
}
