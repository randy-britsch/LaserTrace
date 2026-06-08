/**
 * Architecture detector — pure-JS first implementation (M-perc-5).
 *
 * Pipeline:
 *   1. Grayscale + Otsu → dark mask (the building).
 *   2. Connected components on the dark mask.
 *   3. Per-CC shape classification:
 *        - Sample top-25% width vs bottom-25% width.
 *        - Tall (h/w ≥ tallAspect) + top << bottom → spire.
 *        - Tall + top ≈ bottom → column.
 *        - Wide (w/h ≥ wideAspect) → roofline (single polyline along the
 *          long axis of the bbox).
 *   4. Sobel edges + Hough → pick the strongest near-vertical line whose
 *      rho lies near the building's horizontal center as the
 *      symmetry-axis (info-level signal for hoop centering).
 *
 * Status: M-perc-5. Real-world buildings/temples will need silhouette
 * extraction + perspective correction; the interface is set up so a
 * better detector can drop in behind the same `Detector` contract.
 */

import type {
  ColumnFeature,
  Feature,
  FeatureRecord,
  RooflineFeature,
  SpireFeature,
  SymmetryAxisFeature,
  Vec2,
} from '../../types/feature-record';
import type { Detector, NormalizedImage } from '../../types/detector';
import type { ThresholdProfile } from '../../config/thresholds';
import { rgbaToGray } from '../../cv/grayscale';
import { otsuThreshold, thresholdBinary } from '../../cv/threshold';
import {
  connectedComponents,
  type ComponentStats,
  type ConnectedComponentsResult,
} from '../../cv/connected-components';
import { extractColorRegions } from '../../cv/extract-color-regions';
import { sobelEdges } from '../../cv/edges';
import { houghLines } from '../../cv/hough-lines';

const DETECTOR_ID = 'architecture@pure-js-v1';

const DEFAULTS = Object.freeze<ThresholdProfile>({
  // CC must be at least this many pixels to be classified.
  minComponentArea: 30,
  // Spire/column tall-aspect floor (height / width).
  tallAspect: 1.8,
  // Roofline wide-aspect floor (width / height).
  wideAspect: 2.5,
  // Spire taper ratio: top-25% width must be ≤ this fraction of
  // bottom-25% width to qualify as a spire.
  maxSpireTopRatio: 0.55,
  // Skyline-based spire detection (M-perc-8). The per-CC taper gate
  // misses real temples whose silhouette is one large CC (multiple
  // spires + body fused). Instead, scan the topmost foreground pixel
  // per column and find prominent local minima as additional spire
  // candidates. A peak is "prominent" when its y is at least
  // `skylinePeakProminence` pixels above the nearest valley within
  // `skylinePeakWindowFraction` of image width.
  skylinePeakProminence: 40,
  skylinePeakWindowFraction: 0.035,
  // Per-peak taper gate: real building spires sit on a wider body.
  // Measure silhouette width at a small offset below the apex (the
  // spire shaft) vs. width at half-relief below the apex (the body).
  // Require width_body / width_apex ≥ this ratio. Cartoon/flower
  // silhouettes peak gently with similar widths above and below,
  // failing this gate; temple spires have ≥3× ratios.
  skylinePeakMinTaperRatio: 2.5,
  // Column-continuity gate (M-perc-9). Taper-ratio alone passes script
  // lettering: descenders at the body sample row span the entire word
  // width, so bodyWidth/apexWidth can hit 70×. Real building spires
  // sit on a continuous vertical structure (spire shaft → roof →
  // body), so the column at the peak's x is densely-filled from apex
  // to the body sample y. Script ascenders are isolated 1–2 letter-
  // height strokes above white space — the peak column drops to ~0%
  // foreground past the ascender. Require this fraction of the column
  // segment to be foreground.
  //
  // Set conservatively (0.20): real building columns measure 0.18–0.70
  // across the corpus (windows, roof gaps, parapets); aggressive
  // thresholds (0.5+) reject Saratoga Springs / Provo temples. False
  // positives from script wordmarks are now better handled by the
  // user-supplied perception category hint (M-perc-9 follow-up).
  skylinePeakMinColumnContinuity: 0.20,
  // Wordmark gate: real building silhouettes have substantial vertical
  // relief (spires above body above ground). Wordmarks like NiCE-logo
  // (peaks span 0..65 px on a 269-tall canvas) and westlake-logo
  // (peaks span 0..34 px on a 175-tall canvas) have flat tops. Require
  // the skyline range to be at least this fraction of image height
  // before promoting skyline peaks to spires.
  minSkylineReliefFraction: 0.35,
  // Sobel edge threshold (gradient magnitude).
  edgeThreshold: 80,
  // Hough min votes for the symmetry-axis search.
  symmetryMinVotes: 20,
  // Symmetry axis must lie within this fraction of the building's
  // bbox width from its horizontal center.
  symmetryRhoTolerance: 0.15,
  // Symmetry axis theta tolerance from vertical (radians).
  symmetryThetaTolerance: 0.2,
});

export class ArchitectureDetector implements Detector {
  readonly category = 'architecture' as const;
  readonly id = DETECTOR_ID;
  readonly cvTechniques: readonly string[] = [
    'grayscale',
    'otsu',
    'connected-components',
    'sobel',
    'hough-lines',
  ];
  readonly defaultThresholds: ThresholdProfile = DEFAULTS;

  async detect(image: NormalizedImage, thresholds: ThresholdProfile): Promise<FeatureRecord> {
    const warnings: string[] = [];
    const minArea = num(thresholds.minComponentArea, 30);
    const tallAspect = num(thresholds.tallAspect, 1.8);
    const wideAspect = num(thresholds.wideAspect, 2.5);
    const maxSpireTopRatio = num(thresholds.maxSpireTopRatio, 0.55);
    const skylinePeakProminence = num(thresholds.skylinePeakProminence, 40);
    const skylinePeakWindowFraction = num(thresholds.skylinePeakWindowFraction, 0.035);
    const skylinePeakMinTaperRatio = num(thresholds.skylinePeakMinTaperRatio, 2.5);
    const skylinePeakMinColumnContinuity = num(thresholds.skylinePeakMinColumnContinuity, 0.20);
    const minSkylineReliefFraction = num(thresholds.minSkylineReliefFraction, 0.35);
    const edgeThreshold = num(thresholds.edgeThreshold, 80);
    const symMinVotes = num(thresholds.symmetryMinVotes, 20);
    const symRhoTol = num(thresholds.symmetryRhoTolerance, 0.15);
    const symThetaTol = num(thresholds.symmetryThetaTolerance, 0.2);

    const gray = rgbaToGray(image.rgba, image.widthPx, image.heightPx);
    const t = otsuThreshold(gray);
    const mask = thresholdBinary(gray, t);
    const cc = connectedComponents(mask);

    const allCandidates = cc.components.filter((c) => c.area >= minArea);
    if (allCandidates.length === 0) {
      warnings.push('no connected components met minComponentArea');
      return finalize(image, [], warnings, 0.1, thresholds);
    }

    // The largest CC is the main structure (temple, building, etc.).
    // Reject features built from CCs that sit in a clear vertical gap
    // below it — those are text captions, watermarks, signatures, or
    // other annotations. Use a margin of max(20px, 5% of image
    // height) so adjacent building features (columns flush against
    // the roofline, base elements abutting walls) aren't mistakenly
    // filtered while a captioned image's text rows ARE.
    const sortedByArea = [...allCandidates].sort((a, b) => b.area - a.area);
    const main = sortedByArea[0];
    const mainBottom = main.bbox.y + main.bbox.height;
    const captionGap = Math.max(15, Math.round(image.heightPx * 0.025));
    const candidates = allCandidates.filter((c) => c.bbox.y <= mainBottom + captionGap);

    const features: Feature[] = [];
    let spireCount = 0;
    let columnCount = 0;
    let rooflineCount = 0;

    for (const c of candidates) {
      const aspect = c.bbox.height / Math.max(1, c.bbox.width);
      const wide = c.bbox.width / Math.max(1, c.bbox.height);

      if (aspect >= tallAspect) {
        // Per-CC spire detection was previously emitted here. It produced
        // false positives on cartoon outlines, flower stems, and tall
        // letters in wordmark logos — anything tall-and-tapered passed,
        // including thousands of non-architectural shapes. Spires are
        // now emitted exclusively by skyline-peak analysis below, which
        // requires the silhouette to actually rise above its surroundings
        // (a structural property of buildings, not of cartoon characters).
        //
        // Tall CCs are still recorded as columns so the structural-detail
        // signal stays available to the validation gate and downstream
        // consumers.
        const { topWidth, bottomWidth } = sampleTopBottomWidths(cc, c);
        const column: ColumnFeature = {
          kind: 'column',
          bbox: c.bbox,
          verticality: clamp01(1 - ratioDeviation(topWidth, bottomWidth)),
        };
        features.push(column);
        columnCount++;
      } else if (wide >= wideAspect) {
        // Roofline: polyline along the bbox's longer diagonal axis. We
        // don't try to recover the slope from pixels here — the bbox
        // gives a stable visible footprint that the validation gate +
        // downstream consumers can use.
        const polyline: Vec2[] = [
          { x: c.bbox.x, y: c.bbox.y + c.bbox.height / 2 },
          { x: c.bbox.x + c.bbox.width, y: c.bbox.y + c.bbox.height / 2 },
        ];
        const roofline: RooflineFeature = { kind: 'roofline', polyline };
        features.push(roofline);
        rooflineCount++;
      }
      // CCs that are neither tall nor wide enough are ignored — likely
      // building bodies or noise. Validation rule only requires spires.
    }

    // Skyline-based spire detection: for each column find the topmost
    // foreground pixel y, then locate prominent local minima. Real
    // temples often produce a single large CC where per-CC tapering
    // doesn't recognise the embedded spires; the skyline operates on
    // the union mask and recovers them. Wordmarks are rejected by the
    // relief gate (flat tops = no spires).
    const skyline = computeSkyline(mask, image.widthPx, image.heightPx);
    const reliefPx = skyline.maxY > 0 ? skyline.maxY - skyline.minY : 0;
    const minRelief = image.heightPx * minSkylineReliefFraction;
    if (process.env.PERCEPTION_DEBUG === '1') {
      console.error(`[arch] skyline: minY=${skyline.minY} maxY=${skyline.maxY} relief=${reliefPx} minRelief=${minRelief} hasFg=${skyline.hasForeground}`);
    }
    if (skyline.hasForeground && reliefPx >= minRelief) {
      const windowRadius = Math.max(3, Math.floor(image.widthPx * skylinePeakWindowFraction));
      const peaks = findSkylinePeaks(skyline.tops, image.widthPx, image.heightPx, windowRadius);
      if (process.env.PERCEPTION_DEBUG === '1') {
        console.error(`[arch] windowRadius=${windowRadius} peaks=${peaks.length}`);
        for (const p of peaks.slice(0, 10)) console.error(`  peak x=${p.x} y=${p.y} prom=${p.prominence}`);
      }
      const prominentPeaks = peaks.filter((p) => p.prominence >= skylinePeakProminence);
      // Pass 1: measure apex/body widths for every prominent peak.
      type PeakWithGeom = {
        peak: SkylinePeak;
        apexWidth: number;
        bodyWidth: number;
        columnContinuity: number;
        taperRatio: number;
      };
      const measured: PeakWithGeom[] = [];
      for (const peak of prominentPeaks) {
        // Sample the spire shaft a few pixels below the apex (small
        // absolute offset, not relief-scaled — a 5%-of-relief offset
        // can already be inside the body for tall images). Sample the
        // body partway down the relief.
        const apexSampleY = peak.y + Math.max(2, Math.floor(reliefPx * 0.02));
        const bodySampleY = Math.min(peak.y + Math.floor(reliefPx * 0.5), image.heightPx - 1);
        const apexWidth = measureMaskRowWidth(
          mask,
          image.widthPx,
          apexSampleY,
          peak.x,
          windowRadius,
        );
        const bodyWidth = measureMaskRowWidth(
          mask,
          image.widthPx,
          bodySampleY,
          peak.x,
          Math.floor(image.widthPx / 4),
        );
        const columnContinuity = measureColumnContinuity(
          mask,
          image.widthPx,
          peak.x,
          peak.y,
          bodySampleY,
        );
        const taperRatio = bodyWidth / Math.max(1, apexWidth);
        if (process.env.PERCEPTION_DEBUG === '1') {
          console.error(
            `  peak x=${peak.x} apexW=${apexWidth} bodyW=${bodyWidth} colCont=${columnContinuity.toFixed(2)} taper=${taperRatio.toFixed(2)}`,
          );
        }
        measured.push({
          peak,
          apexWidth,
          bodyWidth,
          columnContinuity,
          taperRatio,
        });
      }

      // Pass 2: apply the building-shape gates.
      //
      //   Gate A (multi-peak): real building silhouettes typically have
      //   multiple prominent skyline peaks (spires + side towers + dome
      //   pinnacles). Require at least 2 peaks that pass the taper ratio.
      //
      //   Gate B (single tall spire): some temples (Laie, side-on Salt
      //   Lake) photograph as a single tall central spire. Allow a
      //   single prominent peak through ONLY when the apex is very
      //   narrow in absolute terms — a building spire tip is usually
      //   ≤ ~5% of image width; cartoon heads, flower bulbs, and figure
      //   skulls are wider.
      //
      //   Gate C (column-continuity, M-perc-9): every accepted peak
      //   must sit on a continuous vertical structure down to the body
      //   sample row. Wordmarks like "Eternal Family" pass the taper
      //   extent check because descenders span the full word width,
      //   but the peak column drops to ~30% foreground past the
      //   ascender stroke. Real temples measure ≥0.95 column
      //   continuity (spire shaft → roof → body all connected).
      const taperPassed = measured.filter(
        (m) =>
          m.taperRatio >= skylinePeakMinTaperRatio &&
          m.columnContinuity >= skylinePeakMinColumnContinuity,
      );
      const taperRatioOnly = measured.filter((m) => m.taperRatio >= skylinePeakMinTaperRatio);
      const sparseColumnRejected = taperRatioOnly.length - taperPassed.length;
      const narrowApexMax = Math.max(8, Math.floor(image.widthPx * 0.045));
      let acceptedSkylinePeaks = 0;
      if (taperPassed.length >= 2) {
        for (const m of taperPassed) {
          const baselineY = findSkylineBaselineY(skyline.tops, m.peak.x, image.heightPx, windowRadius);
          const apex: Vec2 = { x: m.peak.x, y: m.peak.y };
          const baseline: Vec2 = { x: m.peak.x, y: baselineY };
          features.push({ kind: 'spire', baseline, apex } satisfies SpireFeature);
          spireCount++;
          acceptedSkylinePeaks++;
        }
      } else if (taperPassed.length === 1) {
        const m = taperPassed[0];
        if (m.apexWidth <= narrowApexMax) {
          const baselineY = findSkylineBaselineY(skyline.tops, m.peak.x, image.heightPx, windowRadius);
          const apex: Vec2 = { x: m.peak.x, y: m.peak.y };
          const baseline: Vec2 = { x: m.peak.x, y: baselineY };
          features.push({ kind: 'spire', baseline, apex } satisfies SpireFeature);
          spireCount++;
          acceptedSkylinePeaks++;
        } else {
          warnings.push(
            `single prominent skyline peak has wide apex (${m.apexWidth}px > ${narrowApexMax}px); silhouette is blob-shaped, not spire-shaped`,
          );
        }
      } else if (prominentPeaks.length > 0) {
        warnings.push(
          `${prominentPeaks.length} prominent skyline peak(s) found but none had building-like taper (bodyWidth/apexWidth ≥ ${skylinePeakMinTaperRatio})`,
        );
      }
      if (sparseColumnRejected > 0) {
        warnings.push(
          `${sparseColumnRejected} taper-passing skyline peak(s) rejected for sparse vertical column (continuity < ${skylinePeakMinColumnContinuity}); silhouette is wordmark/script, not a continuous building structure`,
        );
      }
      if (process.env.PERCEPTION_DEBUG === '1') {
        console.error(
          `[arch] taperPassed=${taperPassed.length} sparseColumnRejected=${sparseColumnRejected} accepted=${acceptedSkylinePeaks} narrowApexMax=${narrowApexMax}`,
        );
      }
    } else if (skyline.hasForeground && reliefPx < minRelief) {
      warnings.push(
        `skyline relief ${reliefPx}px below minSkylineReliefFraction × height (${minRelief.toFixed(0)}px); silhouette has no vertical structure — likely a wordmark, not a building`,
      );
    }

    // Symmetry axis: strongest near-vertical Hough line near the
    // overall building's horizontal center.
    const overallBBox = unionBBox(candidates.map((c) => c.bbox));
    const centerX = overallBBox.x + overallBBox.width / 2;
    const edges = sobelEdges(gray, { threshold: edgeThreshold });
    const lines = houghLines(edges, {
      minVotes: symMinVotes,
      maxPeaks: 16,
      thetaBins: 180,
    });
    const symAxis = pickSymmetryAxis(lines, centerX, overallBBox.width * symRhoTol, symThetaTol);
    if (symAxis) {
      const sym: SymmetryAxisFeature = {
        kind: 'symmetry-axis',
        line: {
          a: { x: symAxis.x, y: overallBBox.y },
          b: { x: symAxis.x, y: overallBBox.y + overallBBox.height },
        },
      };
      features.push(sym);
    }

    let confidence = 1.0;
    if (spireCount === 0) confidence = Math.min(confidence, 0.4);
    if (columnCount === 0 && rooflineCount === 0) confidence = Math.min(confidence, 0.7);

    if (spireCount === 0) warnings.push('no spire candidate matched the tapered-aspect gate');
    return finalize(image, features, warnings, confidence, thresholds);
  }
}

/**
 * Sample the foreground width of CC `c` in the top 25% and bottom 25%
 * of its bbox by counting label-matching pixels per row.
 *
 * `topWidth` is the minimum positive row width within the top band —
 * the apex of a spire is just a few rows of the top band, so the
 * median washes out the narrow tip on real-world silhouettes where
 * the rest of the top band is filled by the wider roofline. The
 * minimum captures the true apex regardless of what sits below it.
 *
 * `bottomWidth` stays as the median so a single anomalously wide
 * pediment row at the very base doesn't inflate the ratio's denominator.
 */
function sampleTopBottomWidths(cc: ConnectedComponentsResult, c: ComponentStats): { topWidth: number; bottomWidth: number } {
  const topBand = Math.max(1, Math.floor(c.bbox.height * 0.25));
  const bottomBand = topBand;
  const topRows: number[] = [];
  const bottomRows: number[] = [];

  for (let dy = 0; dy < topBand; dy++) {
    const y = c.bbox.y + dy;
    let count = 0;
    for (let x = c.bbox.x; x < c.bbox.x + c.bbox.width; x++) {
      if (cc.labels[y * cc.width + x] === c.label) count++;
    }
    topRows.push(count);
  }
  for (let dy = 0; dy < bottomBand; dy++) {
    const y = c.bbox.y + c.bbox.height - 1 - dy;
    let count = 0;
    for (let x = c.bbox.x; x < c.bbox.x + c.bbox.width; x++) {
      if (cc.labels[y * cc.width + x] === c.label) count++;
    }
    bottomRows.push(count);
  }
  return { topWidth: minPositive(topRows), bottomWidth: median(bottomRows) };
}

function minPositive(values: number[]): number {
  let min = Infinity;
  for (const v of values) {
    if (v > 0 && v < min) min = v;
  }
  return min === Infinity ? 0 : min;
}

interface SkylineInfo {
  tops: Int32Array;
  minY: number;
  maxY: number;
  hasForeground: boolean;
}

/**
 * Measure the silhouette extent on a single row centered around `centerX`.
 * Returns the distance between the leftmost and rightmost foreground
 * pixels found within `maxRadius` of `centerX` (inclusive of the
 * boundary pixels). Unlike a contiguous-from-center measurement, this
 * tolerates thin spires whose shaft does not pass through `centerX`
 * exactly (anti-aliasing, slight curvature, off-by-one peak location).
 * Returns 0 when no foreground is found in the window.
 */
function measureMaskRowWidth(
  mask: { data: Uint8Array; width: number; height: number },
  width: number,
  y: number,
  centerX: number,
  maxRadius: number,
): number {
  if (y < 0 || y >= mask.height) return 0;
  const row = y * width;
  const lo = Math.max(0, centerX - maxRadius);
  const hi = Math.min(width - 1, centerX + maxRadius);
  let leftmost = -1;
  let rightmost = -1;
  for (let x = lo; x <= hi; x++) {
    if (mask.data[row + x] === 1) {
      if (leftmost === -1) leftmost = x;
      rightmost = x;
    }
  }
  if (leftmost === -1) return 0;
  return rightmost - leftmost + 1;
}

/**
 * Like `measureMaskRowWidth`, but for a vertical column slice. Returns
 * the fraction of `[yTop, yBottom]` rows (inclusive) where the pixel at
 * column `x` is foreground. Used to discriminate real temple spires
 * (column is dense — spire shaft + roof + body — from apex to body
 * sample row) from script ascenders (isolated stroke above empty space).
 */
function measureColumnContinuity(
  mask: { data: Uint8Array; width: number; height: number },
  width: number,
  x: number,
  yTop: number,
  yBottom: number,
): number {
  if (x < 0 || x >= width) return 0;
  const lo = Math.max(0, Math.min(yTop, yBottom));
  const hi = Math.min(mask.height - 1, Math.max(yTop, yBottom));
  if (lo >= hi) return 0;
  let count = 0;
  for (let y = lo; y <= hi; y++) {
    if (mask.data[y * width + x] === 1) count++;
  }
  return count / (hi - lo + 1);
}

/**
 * Per-column skyline: `tops[x]` is the topmost foreground pixel y, or
 * `height` when the column contains no foreground. `minY` / `maxY` are
 * taken over columns that have any foreground; an entirely-empty image
 * sets `hasForeground = false`.
 */
function computeSkyline(
  mask: { data: Uint8Array; width: number; height: number },
  width: number,
  height: number,
): SkylineInfo {
  const tops = new Int32Array(width);
  let minY = height;
  let maxY = -1;
  let hasFg = false;
  for (let x = 0; x < width; x++) {
    let top = height;
    for (let y = 0; y < height; y++) {
      if (mask.data[y * width + x] === 1) {
        top = y;
        break;
      }
    }
    tops[x] = top;
    if (top < height) {
      hasFg = true;
      if (top < minY) minY = top;
      if (top > maxY) maxY = top;
    }
  }
  return { tops, minY, maxY, hasForeground: hasFg };
}

interface SkylinePeak {
  x: number;
  y: number;
  prominence: number;
}

/**
 * Find prominent local minima in the skyline (= apex points = the
 * highest pixels in the silhouette).
 *
 * A column is a "peak" candidate when its y is the minimum within
 * `radius` columns on both sides (treating ties as part of a plateau
 * by requiring the column to be the leftmost cell of a plateau, so a
 * flat-topped roof only emits one candidate, not one per column).
 *
 * Prominence is measured topographically: walk outward in both
 * directions until the skyline rises above the peak's y (or hits the
 * edge); the deepest valley along the shorter walk is the "key col".
 * Prominence = key col's y \u2212 peak y. This catches multi-spire
 * silhouettes whose peaks sit on a shared elevated plateau (e.g. Laie
 * temple) by valleying through the dips *between* spires.
 */
function findSkylinePeaks(
  tops: Int32Array,
  width: number,
  height: number,
  radius: number,
): SkylinePeak[] {
  const peaks: SkylinePeak[] = [];
  for (let x = 0; x < width; x++) {
    const y = tops[x];
    if (y >= height) continue;
    // Leftmost-of-plateau: skip if predecessor has same y (already part
    // of an emerging plateau) — avoids one peak per column on flat tops.
    if (x > 0 && tops[x - 1] === y) continue;
    // Must be the minimum (= topmost = smallest y) within `radius` window.
    let isLocalMin = true;
    for (let d = 1; d <= radius; d++) {
      const xl = x - d;
      const xr = x + d;
      if (xl >= 0 && tops[xl] < y) {
        isLocalMin = false;
        break;
      }
      if (xr < width && tops[xr] < y) {
        isLocalMin = false;
        break;
      }
    }
    if (!isLocalMin) continue;

    // Topographic prominence: walk left and right until skyline rises
    // strictly above y (a higher neighbouring peak) or column hits edge
    // (or sky — y === height). Track deepest valley along each walk.
    let leftValley = y;
    for (let xl = x - 1; xl >= 0; xl--) {
      const yl = tops[xl];
      if (yl < y) break;
      if (yl > leftValley) leftValley = yl;
      if (yl >= height) break;
    }
    let rightValley = y;
    for (let xr = x + 1; xr < width; xr++) {
      const yr = tops[xr];
      if (yr < y) break;
      if (yr > rightValley) rightValley = yr;
      if (yr >= height) break;
    }
    // Prominence is the shorter of the two flank drops: a peak with a
    // higher neighbour on either side gets credit only for the smaller
    // drop, which is the standard topographic definition.
    const prominence = Math.min(leftValley, rightValley) - y;
    if (prominence <= 0) continue;
    peaks.push({ x, y, prominence });
  }
  return peaks;
}

/**
 * Find the y where the silhouette below a peak column widens enough to
 * be considered the spire's base. Walks downward from the peak; the
 * first row where the local skyline width exceeds 4× the peak's flank
 * width (or the image bottom, whichever comes first) is the baseline.
 */
function findSkylineBaselineY(tops: Int32Array, peakX: number, height: number, radius: number): number {
  // Use the median top across the surrounding window — that's roughly
  // the building's roof level, which is where the spire shaft meets
  // the body. Without this baseline, spire features render as a line
  // from the peak all the way down to the image bottom (the previous
  // stub returned `height`), producing a long vertical line under
  // the temple. The window radius is fixed in callers (~the body's
  // half-width); we just clamp to image bounds.
  if (tops.length === 0) return height;
  const x0 = Math.max(0, peakX - radius);
  const x1 = Math.min(tops.length - 1, peakX + radius);
  const samples: number[] = [];
  for (let x = x0; x <= x1; x++) {
    const t = tops[x];
    if (t >= 0 && t < height) samples.push(t);
  }
  if (samples.length === 0) return height;
  samples.sort((a, b) => a - b);
  return samples[samples.length >> 1];
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function unionBBox(boxes: { x: number; y: number; width: number; height: number }[]) {
  if (boxes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let x0 = boxes[0].x;
  let y0 = boxes[0].y;
  let x1 = boxes[0].x + boxes[0].width;
  let y1 = boxes[0].y + boxes[0].height;
  for (const b of boxes) {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.width);
    y1 = Math.max(y1, b.y + b.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * Pick the highest-vote line that is "vertical" (theta near 0 or near π)
 * AND whose perpendicular distance from origin places it within
 * `rhoTolerance` of the center x-coordinate. For a vertical line
 * (theta = 0), `rho = x*cos(0) + y*sin(0) = x`, so `rho` is the line's
 * x-position when theta is exactly zero; we accept a small theta band
 * around it.
 */
function pickSymmetryAxis(
  lines: { rho: number; theta: number; votes: number }[],
  centerX: number,
  rhoTolerance: number,
  thetaTolerance: number,
): { x: number } | null {
  for (const line of lines) {
    const verticalish =
      line.theta < thetaTolerance || line.theta > Math.PI - thetaTolerance;
    if (!verticalish) continue;
    // For near-vertical lines, rho ≈ x.
    const x = line.rho;
    if (Math.abs(x - centerX) <= rhoTolerance) return { x };
  }
  return null;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

function ratioDeviation(a: number, b: number): number {
  const min = Math.min(a, b);
  const max = Math.max(a, b);
  if (max === 0) return 1;
  return 1 - min / max;
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function finalize(
  image: NormalizedImage,
  features: Feature[],
  warnings: string[],
  confidence: number,
  thresholds: ThresholdProfile,
): FeatureRecord {
  // Color-region trace for architecture too — useful for painted/photo
  // buildings (the sunset temple painting). Line-art-only inputs produce
  // few regions, which the builder handles fine.
  let colorRegions: FeatureRecord['colorRegions'];
  try {
    colorRegions = extractColorRegions(image.rgba, image.widthPx, image.heightPx, {
      // 1%-minArea + maxRegions=2 was tuned for painted/photo subjects
      // with a few large color regions (sky, walls). Pen-and-ink
      // line drawings (Salt Lake Temple line art) fragment into many
      // small CCs, none individually reaching 1% — so they produced
      // blank output. Loosened to match the figure detector's tuning
      // so detailed line work survives. Painted subjects still
      // produce the same few big regions (their tiny CCs were
      // dropped before and still aren't visually important).
      k: 12,
      minAreaFraction: 0.0002,
      contourTolerance: 1.5,
      maxRegionsPerCluster: 100,
    });
  } catch (err) {
    warnings.push(`color-region extraction failed: ${(err as Error)?.message ?? err}`);
  }
  return {
    schemaVersion: 1,
    category: 'architecture',
    imageMeta: {
      widthPx: image.widthPx,
      heightPx: image.heightPx,
      physicalMm: image.physicalMm,
    },
    features,
    ...(colorRegions && colorRegions.length > 0 ? { colorRegions } : {}),
    provenance: {
      detectorId: DETECTOR_ID,
      cvTechniques: ['grayscale', 'otsu', 'connected-components', 'sobel', 'hough-lines', 'k-means-quantize', 'contour-trace'],
      thresholds: { ...thresholds },
    },
    diagnostics: { confidence, warnings },
  };
}
