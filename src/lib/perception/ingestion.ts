/**
 * Image ingestion — decode arbitrary image bytes to a `NormalizedImage`.
 *
 * Uses `sharp` (already a transitive dep via Next.js) so we get fast,
 * native PNG/JPEG/WebP decoding without adding a new runtime dep. The
 * output is the raw 8-bit RGBA buffer the detection layer's CV
 * primitives consume directly.
 *
 * Status: M-perc-2.
 */

import sharp from 'sharp';
import type { NormalizedImage } from './types/detector';

export interface IngestOptions {
  /** Optional physical size; passed through to NormalizedImage. */
  physicalMm?: { w: number; h: number };
  /**
   * Optional max dimension cap (px). When set, the longer edge is
   * resized to this value (preserving aspect). Detectors that scale-
   * sensitive thresholds should rely on it to keep latency bounded.
   */
  maxDimension?: number;
}

export async function ingestImage(
  bytes: Buffer,
  opts: IngestOptions = {},
): Promise<NormalizedImage> {
  let pipeline = sharp(bytes).removeAlpha().ensureAlpha();

  if (opts.maxDimension && opts.maxDimension > 0) {
    pipeline = pipeline.resize({
      width: opts.maxDimension,
      height: opts.maxDimension,
      fit: 'inside',
      withoutEnlargement: true,
    });
  }

  const { data, info } = await pipeline
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (info.channels !== 4) {
    throw new Error(
      `ingestImage: expected 4 channels (RGBA), got ${info.channels}`,
    );
  }
  return {
    rgba: data,
    widthPx: info.width,
    heightPx: info.height,
    physicalMm: opts.physicalMm,
  };
}
