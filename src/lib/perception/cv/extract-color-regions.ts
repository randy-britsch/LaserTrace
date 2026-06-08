/**
 * Deterministic color-region extraction.
 *
 * Quantize the image to a small palette (k-means), assign every pixel to
 * its nearest centroid, then for each non-background cluster: build a
 * binary mask, run connected components, take the largest CC(s), and
 * trace the contour. Result: a list of pixel-accurate ColorRegion[]
 * with the centroid RGB as the region's thread color.
 *
 * This is what produces the actual character fills — pink hair, skin
 * tone, body color — that make a cartoon output recognizable as the
 * source character. It's deterministic CV, not LLM, because LLM
 * polygons are too coarse for pixel-faithful regions.
 */

import type { BinaryImage } from './threshold';
import type { ColorRegion, PolygonWithHoles } from '../types/feature-record';
import { quantizePalette } from './palette';
import { connectedComponents } from './connected-components';
import { traceComponentContour, simplifyContour, smoothContour, traceCCWithHoles } from './contours';

export interface ColorRegionExtractionOptions {
  /** Target palette size for k-means. Default 8. */
  k?: number;
  /** Pixel stride for k-means sampling. Default 4. */
  sampleStride?: number;
  /**
   * Minimum CC area as a fraction of total image pixels for a region to
   * be emitted. Filters out tiny noise blobs. Default 0.005 (0.5%).
   */
  minAreaFraction?: number;
  /**
   * Max regions to emit per cluster. Most clusters have one large CC
   * that captures the region; some (e.g. a checkered shirt across two
   * separated body parts) have multiple. Default 2.
   */
  maxRegionsPerCluster?: number;
  /** Douglas-Peucker simplification tolerance, in pixels. Default 2.0. */
  contourTolerance?: number;
  /**
   * Chaikin corner-cutting iterations applied AFTER simplification.
   * 0 leaves the polygon pixel-aligned (stair-step diagonals); 2-3
   * produces a visibly smooth curve while still hugging the source
   * shape. Default 0 — opt-in to preserve historical behaviour.
   */
  smoothingIterations?: number;
  /**
   * Pixels to dilate the subject silhouette outward (each vertex
   * moves along its outward normal). Lets the silhouette polygon
   * extend past every per-CC region so the visible outer edge is
   * the silhouette's smooth bezier curve, not the noisy union of
   * many small CCs. Default 0 (no dilation).
   */
  silhouetteDilation?: number;
  /**
   * When true, emit a 'subject_silhouette' region as a base layer
   * (mean foreground colour, traced from the union of all non-bg
   * pixels). Fills white quantisation gaps inside subjects with
   * solid fills (cartoons, painted figures). DO NOT enable for
   * line-art inputs where the foreground is just the outline ink —
   * the silhouette base then paints the line-art mass as a solid
   * dark blob, hiding the actual line work. Default false.
   */
  emitSilhouetteBase?: boolean;
  /**
   * Alpha threshold; pixels below this are treated as background and
   * excluded from both the palette sample and the region masks.
   * Default 16 (matches quantizePalette default).
   */
  alphaThreshold?: number;
}

/** Assign every pixel to its nearest centroid. Returns labels[width*height]. */
function assignPixels(
  rgba: Buffer,
  width: number,
  height: number,
  centroids: readonly [number, number, number][],
  alphaMin: number,
): Int32Array {
  const labels = new Int32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const i = p * 4;
      if (rgba[i + 3] < alphaMin) {
        labels[p] = -1;       // transparent → no cluster
        continue;
      }
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      let bestK = 0;
      let bestD = Infinity;
      for (let c = 0; c < centroids.length; c++) {
        const dr = r - centroids[c][0];
        const dg = g - centroids[c][1];
        const db = b - centroids[c][2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) { bestD = d; bestK = c; }
      }
      labels[p] = bestK;
    }
  }
  return labels;
}

/**
 * Identify which cluster owns the image corners — that cluster is the
 * background. Sampled at 4 corners + 4 edge midpoints; the cluster
 * with the most votes wins. Returns -1 if no cluster has a clear
 * majority (which means the image probably doesn't have a single
 * background color and we shouldn't skip anything).
 */
function identifyBackgroundCluster(
  labels: Int32Array,
  width: number,
  height: number,
  numClusters: number,
): number {
  const samples: number[] = [
    labels[0],
    labels[width - 1],
    labels[(height - 1) * width],
    labels[(height - 1) * width + (width - 1)],
    labels[Math.floor(width / 2)],                              // top edge mid
    labels[(height - 1) * width + Math.floor(width / 2)],       // bottom edge mid
    labels[Math.floor(height / 2) * width],                     // left edge mid
    labels[Math.floor(height / 2) * width + (width - 1)],       // right edge mid
  ].filter((l) => l >= 0);
  if (samples.length === 0) return -1;
  const tally = new Int32Array(numClusters);
  for (const s of samples) tally[s]++;
  let bestIdx = -1;
  let bestVal = 0;
  for (let i = 0; i < numClusters; i++) {
    if (tally[i] > bestVal) { bestVal = tally[i]; bestIdx = i; }
  }
  // Require a majority (≥5 of 8 sample points) for confident identification.
  return bestVal >= 5 ? bestIdx : -1;
}

/**
 * Move each vertex along its outward normal by `pixels`. The outward
 * normal at vertex i is the bisector of edges (i-1,i) and (i,i+1),
 * rotated 90° so it points away from the polygon centroid. Used to
 * grow the silhouette so it extends past per-CC regions, giving the
 * SVG output a single smooth outer boundary instead of the noisy
 * union of many small CC polygons.
 */
function dilateRing(ring: readonly { x: number; y: number }[], pixels: number): { x: number; y: number }[] {
  if (ring.length < 3 || pixels === 0) return [...ring];
  let cx = 0, cy = 0;
  for (const p of ring) { cx += p.x; cy += p.y; }
  cx /= ring.length;
  cy /= ring.length;
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const dx = p.x - cx;
    const dy = p.y - cy;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len === 0) { out.push(p); continue; }
    out.push({ x: p.x + (dx / len) * pixels, y: p.y + (dy / len) * pixels });
  }
  return out;
}

/** Build a 0/1 binary mask for pixels assigned to the target cluster. */
function buildMaskForCluster(
  labels: Int32Array,
  clusterIdx: number,
  width: number,
  height: number,
): BinaryImage {
  const data = new Uint8Array(width * height);
  for (let p = 0; p < labels.length; p++) {
    data[p] = labels[p] === clusterIdx ? 1 : 0;
  }
  return { data, width, height };
}

export function extractColorRegions(
  rgba: Buffer,
  width: number,
  height: number,
  options: ColorRegionExtractionOptions = {},
): ColorRegion[] {
  const k = options.k ?? 8;
  const minAreaFraction = options.minAreaFraction ?? 0.005;
  const maxRegionsPerCluster = options.maxRegionsPerCluster ?? 2;
  const contourTolerance = options.contourTolerance ?? 2.0;
  const smoothingIterations = options.smoothingIterations ?? 0;
  const silhouetteDilation = options.silhouetteDilation ?? 0;
  const emitSilhouetteBase = options.emitSilhouetteBase ?? false;
  const alphaMin = options.alphaThreshold ?? 16;

  const palette = quantizePalette(rgba, width, height, {
    k,
    sampleStride: options.sampleStride ?? 4,
    alphaThreshold: alphaMin,
  });
  if (palette.centroids.length === 0) return [];

  const labels = assignPixels(rgba, width, height, palette.centroids, alphaMin);
  const bgCluster = identifyBackgroundCluster(labels, width, height, palette.centroids.length);

  const totalPixels = width * height;
  const minArea = Math.max(50, Math.round(totalPixels * minAreaFraction));

  const out: ColorRegion[] = [];

  // Subject silhouette base layer. Without this, any pixel that
  // k-means quantises to the background colour but lies inside the
  // subject (hair anti-alias edges, eye sclera, gradient gaps) shows
  // through as white because there's no region painted there. With
  // this, the silhouette covers every foreground pixel using the
  // mean foreground cluster colour; per-cluster regions paint on
  // top. Opt-in: harmful for line-art inputs where the foreground
  // is just outline ink (the silhouette base would render that ink
  // as a solid dark blob, hiding the line work).
  if (emitSilhouetteBase && bgCluster >= 0) {
    const fgMask = new Uint8Array(width * height);
    let fgPixelCount = 0;
    let sumR = 0, sumG = 0, sumB = 0;
    for (let p = 0; p < labels.length; p++) {
      const lab = labels[p];
      if (lab >= 0 && lab !== bgCluster) {
        fgMask[p] = 1;
        fgPixelCount++;
        sumR += palette.centroids[lab][0];
        sumG += palette.centroids[lab][1];
        sumB += palette.centroids[lab][2];
      }
    }
    if (fgPixelCount > 0) {
      // Mean foreground colour, NOT the dominant cluster's. Using the
      // dominant cluster paints a halo of one specific colour (Floyd's
      // magenta hair colour) around the whole subject — wrong wherever
      // the body is a different colour. The mean is closer to a neutral
      // middle-ground and reads as a soft edge instead of a coloured
      // halo. Cast to int per channel.
      const fgRgb: [number, number, number] = [
        Math.round(sumR / fgPixelCount),
        Math.round(sumG / fgPixelCount),
        Math.round(sumB / fgPixelCount),
      ];
      const fgCc = connectedComponents({ data: fgMask, width, height });
      const main = fgCc.components[0];
      if (main && main.area >= minArea) {
        const rawSil = traceComponentContour(fgCc, main.label);
        const simplifiedSil = simplifyContour(rawSil, contourTolerance);
        let sil = smoothingIterations > 0
          ? smoothContour(simplifiedSil, smoothingIterations)
          : simplifiedSil;
        if (silhouetteDilation > 0 && sil.length >= 3) {
          sil = dilateRing(sil, silhouetteDilation);
        }
        if (sil.length >= 3) {
          out.push({
            id: 'subject_silhouette',
            rgb: fgRgb,
            polygon: { outer: sil, holes: [] },
          });
        }
      }
    }
  }

  for (let c = 0; c < palette.centroids.length; c++) {
    const mask = buildMaskForCluster(labels, c, width, height);
    const cc = connectedComponents(mask);
    if (cc.components.length === 0) continue;

    // For the identified background cluster: if we're emitting a
    // silhouette base layer for subject coverage, also keep the
    // smaller BG-coloured CCs inside the subject (highlight islands
    // — anti-alias halos in hair, eye sclera, etc.). Otherwise drop
    // the whole BG cluster (line-art inputs would otherwise render
    // background-coloured noise inside the subject).
    let candidates = [...cc.components].sort((a, b) => b.area - a.area);
    if (c === bgCluster) {
      candidates = emitSilhouetteBase ? candidates.slice(1) : [];
    }
    const sorted = candidates.slice(0, maxRegionsPerCluster);
    let regionIdx = 0;
    for (const comp of sorted) {
      if (comp.area < minArea) continue;
      // Detect outline-mesh CCs: foreground pixels form a thin
      // perimeter enclosing a big bbox. fillRatio <20% AND bbox
      // covers >20% of the image AND the colour is unsaturated
      // grayscale (line-art ink, regardless of darkness — black ink,
      // pencil mid-gray, faded sepia all qualify). The saturation
      // gate stops saturated subject colours (hibiscus's coral
      // surrounding a darker inner red) from being tagged as ink.
      const bboxArea = comp.bbox.width * comp.bbox.height;
      const fillRatio = bboxArea > 0 ? comp.area / bboxArea : 0;
      const bboxCoverage = bboxArea / totalPixels;
      const cR = palette.centroids[c][0];
      const cG = palette.centroids[c][1];
      const cB = palette.centroids[c][2];
      const saturation = Math.max(cR, cG, cB) - Math.min(cR, cG, cB);
      // Threshold raised to 0.25 so slc-temple ink (21.6% fill) is caught
      // while cartoon/figure solid fills (typically 50-90%) are unaffected.
      const isOutlineMesh = fillRatio < 0.25 && bboxCoverage > 0.2 && saturation < 30;

      // Per-CC adaptive tolerance for non-outline regions.
      const perimeterScale = Math.sqrt(comp.area) / 16;
      const effectiveTolerance = Math.min(contourTolerance, Math.max(0.5, perimeterScale));

      // Outline-mesh CCs (line-art ink, pencil strokes) get hole tracing so
      // interior cutouts (windows, arches, gaps) survive via evenodd fill-rule.
      // Solid fill CCs (cartoon hair, skin, petals) use outer-only tracing —
      // applying traceCCWithHoles to them cuts Swiss-cheese holes wherever
      // an adjacent cluster's pixels fall inside the bbox.
      let polygon: PolygonWithHoles;
      if (isOutlineMesh) {
        polygon = traceCCWithHoles(cc, comp, effectiveTolerance, 32);
        if (polygon.outer.length < 3) continue;
      } else {
        const raw = traceComponentContour(cc, comp.label);
        const simplified = simplifyContour(raw, effectiveTolerance);
        if (simplified.length < 3) continue;
        const smoothed = smoothingIterations > 0 ? smoothContour(simplified, smoothingIterations) : simplified;
        polygon = { outer: smoothed, holes: [] };
      }
      const id = regionIdx === 0 ? `cluster_${c}` : `cluster_${c}_${regionIdx + 1}`;
      regionIdx += 1;
      // Outline-mesh strokes get a high-contrast version of the
      // cluster colour. Source pencil sketches (Saratoga Springs
      // temple) often quantise as mid-grey ~(150,150,150); rendering
      // that pale grey as a stroke is barely visible. Force the
      // darker channel-min for outline meshes — black for true ink,
      // dark grey for pencil. Real fills keep their original colour.
      const strokeRgb: [number, number, number] = (() => {
        if (!isOutlineMesh) return [cR, cG, cB];
        const minCh = Math.min(cR, cG, cB);
        const darkened = Math.min(minCh, 60);
        return [darkened, darkened, darkened];
      })();
      out.push({
        id,
        rgb: strokeRgb,
        polygon,
        renderAs: isOutlineMesh ? 'stroke' : 'fill',
      });
    }
  }

  // Sort by area descending so larger regions (hair, body) get stitch
  // order priority. CartoonBuilder uses the array order for stitchOrder.
  out.sort((a, b) => {
    const aArea = a.polygon.outer.reduce((s, p, i, arr) => {
      const j = (i + 1) % arr.length;
      return s + (arr[i].x * arr[j].y - arr[j].x * arr[i].y);
    }, 0);
    const bArea = b.polygon.outer.reduce((s, p, i, arr) => {
      const j = (i + 1) % arr.length;
      return s + (arr[i].x * arr[j].y - arr[j].x * arr[i].y);
    }, 0);
    return Math.abs(bArea) - Math.abs(aArea);
  });

  return out;
}
