const SOLID_ALPHA = 245;
const TRACE_ALPHA = 128;

/**
 * Some transparent PNGs contain a flat, opaque design plus many unrelated
 * colors in their partially transparent pixels. Those pixels are not reliable
 * stitch regions: at tracing resolution they become hundreds of tiny islands.
 * Keep ordinary anti-aliased edges unless the translucent colors are much
 * more varied than the opaque artwork.
 */
export function hasNoisyTranslucentFringe(rgba: Uint8Array): boolean {
  const pixelCount = Math.floor(rgba.length / 4);
  let solidPixels = 0;
  let fringePixels = 0;
  const solidColors = new Set<number>();
  const fringeColors = new Set<number>();

  for (let i = 0; i < pixelCount * 4; i += 4) {
    const alpha = rgba[i + 3];
    if (alpha < TRACE_ALPHA) continue;
    const color = ((rgba[i] >> 4) << 8) | ((rgba[i + 1] >> 4) << 4) | (rgba[i + 2] >> 4);
    if (alpha >= SOLID_ALPHA) {
      solidPixels++;
      solidColors.add(color);
    } else {
      fringePixels++;
      fringeColors.add(color);
    }
  }

  return solidPixels >= Math.max(100, pixelCount * 0.02)
    && fringePixels >= solidPixels * 0.1
    && solidColors.size <= 80
    && fringeColors.size >= 64
    && fringeColors.size >= solidColors.size * 2;
}

/** Returns true when a noisy fringe was removed. Mutates only the supplied RGBA copy. */
export function removeNoisyTranslucentFringe(rgba: Uint8Array): boolean {
  if (!hasNoisyTranslucentFringe(rgba)) return false;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] >= SOLID_ALPHA) continue;
    rgba[i] = 0;
    rgba[i + 1] = 0;
    rgba[i + 2] = 0;
    rgba[i + 3] = 0;
  }
  return true;
}
