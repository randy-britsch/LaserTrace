/**
 * Extract sparse stroke regions for photographic / high-palette inputs.
 *
 * Motivation. `extract-color-regions.ts` quantizes the image to k clusters,
 * then traces each cluster's connected components as filled polygons. That
 * works beautifully on flat illustrated art (logos, cartoons, line-drawn
 * temples) but collapses on photographic architecture: a temple photo
 * decomposes into hundreds of paint-patch regions (sky gradient, shadow
 * tonal bands, etc.) that render as chunky abstract blobs with none of
 * the structural edges that make a building readable.
 *
 * This module takes the dual approach: throw away color information,
 * detect intensity gradients with Sobel, label the resulting edge
 * pixels into connected components, and trace each component as a
 * stroke-only polygon. The output is a small set of dark-line
 * `ColorRegion`s that read as a pen-and-ink rendering of the original.
 *
 * Status: M-perc-EdgeRegions. Architecture builder dispatches here when
 * `palette.colorCount > 64 OR edgeSharpnessScore < 0.35` (photographic
 * input); illustrated temples continue to take the color-region path
 * for their interior detail.
 */

import type { ColorRegion, Ring } from '../types/feature-record';
import { rgbaToGray } from './grayscale';
import { sobelEdges } from './edges';
import { connectedComponents } from './connected-components';
import { traceComponentContour, simplifyContour } from './contours';

export interface EdgeRegionExtractionOptions {
  /**
   * Sobel magnitude threshold (0..1020). Lower picks up softer edges
   * (more clutter on noisy photos); higher rejects everything but
   * the strongest contours. Default 64 mirrors `sobelEdges`.
   */
  edgeThreshold?: number;
  /**
   * Minimum CC pixel area to emit as a region. Filters speckle from
   * JPEG compression noise. Default 20 — small enough to keep window
   * mullions, large enough to drop a single edge pixel.
   */
  minEdgeArea?: number;
  /**
   * Hard cap on the number of regions emitted. The largest CCs by
   * area win. Default 400 — enough for ornate architectural detail
   * without producing a render that bogs the SVG renderer down.
   */
  maxRegions?: number;
  /**
   * Douglas–Peucker tolerance applied to each contour. Default 1.5px
   * keeps the trace tight without exploding the path data.
   */
  contourTolerance?: number;
  /**
   * RGB triple used for every emitted stroke. Default dark gray
   * (#282828) instead of pure black to avoid posterized-looking
   * solid black on a render with no fills.
   */
  strokeRgb?: [number, number, number];
}

/**
 * Detect strong intensity edges in `rgba` and emit each connected edge
 * component as a stroke-only `ColorRegion`. Coords are pixel-space,
 * matching the rest of the perception layer.
 */
export function extractEdgeRegions(
  rgba: Buffer | Uint8Array,
  width: number,
  height: number,
  options: EdgeRegionExtractionOptions = {},
): ColorRegion[] {
  const edgeThreshold = options.edgeThreshold ?? 64;
  const minEdgeArea = options.minEdgeArea ?? 20;
  const maxRegions = options.maxRegions ?? 400;
  const contourTolerance = options.contourTolerance ?? 1.5;
  const strokeRgb: [number, number, number] = options.strokeRgb ?? [40, 40, 40];

  const gray = rgbaToGray(rgba, width, height);
  const edges = sobelEdges(gray, { threshold: edgeThreshold });
  const cc = connectedComponents(edges);

  // Pick components by size descending so the cap keeps the most
  // visually important contours when an image is exceptionally noisy.
  const eligible = cc.components
    .filter((s) => s.area >= minEdgeArea)
    .sort((a, b) => b.area - a.area)
    .slice(0, maxRegions);

  const out: ColorRegion[] = [];
  for (let i = 0; i < eligible.length; i++) {
    const stat = eligible[i];
    const raw = traceComponentContour(cc, stat.label);
    if (raw.length < 2) continue;
    const simplified = contourTolerance > 0
      ? simplifyContour(raw, contourTolerance)
      : [...raw];
    if (simplified.length < 2) continue;
    const outer: Ring = simplified as Ring;
    out.push({
      id: `edge-${i}`,
      rgb: strokeRgb,
      polygon: { outer, holes: [] },
      renderAs: 'stroke',
    });
  }
  return out;
}
