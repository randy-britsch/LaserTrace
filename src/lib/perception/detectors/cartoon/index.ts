/**
 * Cartoon detector — pure-JS first implementation (M-perc-2).
 *
 * Pipeline:
 *   1. Grayscale + Otsu threshold → dark mask.
 *   2. Connected-component labeling on the mask.
 *   3. Largest CC = outline candidate; its bbox = face bbox.
 *   4. Within the upper half of the face bbox, the two smallest
 *      compact CCs above a minimum area = eye candidates.
 *   5. Within the lower half, a single roughly-horizontal CC = mouth.
 *
 * This is the minimum-viable cartoon detector. It works on clean,
 * high-contrast cartoon-style images (smiley faces, simple line-art
 * portraits) and intentionally fails closed on photographs — the
 * validation gate will surface "missing-eyes" or similar, which the
 * orchestrator can fall back from. Higher-accuracy detection (Haar
 * cascades, MediaPipe) lands behind the same `Detector` interface in
 * a later milestone.
 */

import type {
  BBox,
  EyeFeature,
  FaceFeature,
  Feature,
  FeatureRecord,
  MouthFeature,
  OutlineFeature,
  PolygonWithHoles,
  Vec2,
} from '../../types/feature-record';
import type { Detector, NormalizedImage } from '../../types/detector';
import type { ThresholdProfile } from '../../config/thresholds';
import { rgbaToGray } from '../../cv/grayscale';
import { otsuThreshold, thresholdBinary } from '../../cv/threshold';
import {
  connectedComponents,
  type ComponentStats,
} from '../../cv/connected-components';
import { traceComponentContour, simplifyContour } from '../../cv/contours';
import { extractColorRegions } from '../../cv/extract-color-regions';

const DETECTOR_ID = 'cartoon@pure-js-v1';

const DEFAULTS = Object.freeze<ThresholdProfile>({
  // Floor on outline candidate area (px). Tuned to accept thin perimeters
  // on small (64×64) test fixtures while still rejecting flecks of noise
  // on real-world images. Callers with much larger images should raise
  // this via the threshold profile.
  minOutlineArea: 100,
  // Eye candidates must be at least this many px and at most this fraction
  // of the face bbox area.
  minEyeArea: 8,
  maxEyeAreaFraction: 0.05,
  // Mouth candidate must be at least this many px.
  minMouthArea: 8,
  // Mouth aspect-ratio gate (width/height ≥ this). Pure-JS detector relies
  // on cartoon mouths being wider than they are tall.
  minMouthAspect: 1.2,
  // Face bbox aspect ratio gate: cartoon faces are roughly square
  // (typically 0.5..2.0 h/w). Architectural silhouettes — temples,
  // spires, towers — are tall (h/w ≈ 2..4); rejecting them here
  // prevents temple windows from being read as eyes by downstream
  // shape checks. Default 2.5 keeps some headroom for tall character
  // faces (full-body cartoons with head-only outline).
  maxFaceAspectRatio: 2.5,
  // Phantom-face gate: cartoon faces have *either* a solid silhouette
  // (filled character body, compactness ≥ ~0.30) *or* horizontally-
  // aligned eyes (Δy / face_height ≤ ~0.10). Phantom face detections
  // inside hollow non-character shapes (flowers, building outlines)
  // fail BOTH — sparse silhouette with diagonal accidental dark blobs.
  // We only reject when both signals fail; either signal passing is
  // enough to keep the candidate.
  //
  // Empirical separation (June 2026 corpus):
  //   plumeria    comp=0.19  Δy=0.188  → reject (both fail)
  //   sstemple    comp=0.21  Δy=0.137  → reject (both fail)
  //   Floyd       comp=0.55  Δy=0.135  → pass (solid silhouette)
  //   knuckles    comp=0.45  Δy=n/a    → pass (solid silhouette)
  //   BYU cougar  comp=0.30  Δy=0.011  → pass (aligned eyes)
  minOutlineCompactnessForSolid: 0.3,
  maxEyeYDeltaFraction: 0.1,
  // Noisy-background gate: cap on number of small dark CCs in the
  // upper half of the face bbox (the eye candidate pool). Real cartoon
  // faces have a small set of features in the upper region (≤5–12
  // typical — Floyd 11, BYU 11, knuckles 1). Phantom faces inside
  // sparse outlines have dozens of speckle CCs (sstemple-current-white
  // 51, sstemple 31); the picker happens to find two horizontally-
  // aligned ones by chance. Reject once the candidate pool grows so
  // large that picking aligned pairs is statistically inevitable.
  maxUpperEyeCandidates: 20,
  // If non-empty, override Otsu and use this fixed dark threshold (0..255).
  fixedThreshold: '',
});

function bboxToPolygon(bbox: BBox): PolygonWithHoles {
  const { x, y, width, height } = bbox;
  const outer: Vec2[] = [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
  return { outer, holes: [] };
}

/**
 * If the binary threshold landed with corners on the foreground side
 * (the image has a dark/colored background), invert. Borders are
 * assumed to be background. Same trick as the figure detector — keeps
 * the largest CC pointed at the subject, not the backdrop.
 */
function ensureForegroundIsSubject(mask: { data: Uint8Array; width: number; height: number }) {
  const { data, width, height } = mask;
  const corners = [
    data[0],
    data[width - 1],
    data[(height - 1) * width],
    data[(height - 1) * width + (width - 1)],
  ];
  const sum = corners.reduce((a: number, b: number) => a + b, 0);
  if (sum >= 3) {
    const inv = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) inv[i] = data[i] ? 0 : 1;
    return { data: inv, width, height };
  }
  return mask;
}

function compactness(c: ComponentStats): number {
  // Area / bbox-area ∈ (0, 1]. Round/filled blobs → ~1, thin spikes → small.
  return c.area / Math.max(1, c.bbox.width * c.bbox.height);
}

export class CartoonDetector implements Detector {
  readonly category = 'cartoon' as const;
  readonly id = DETECTOR_ID;
  readonly cvTechniques: readonly string[] = ['grayscale', 'otsu', 'connected-components'];
  readonly defaultThresholds: ThresholdProfile = DEFAULTS;

  async detect(image: NormalizedImage, thresholds: ThresholdProfile): Promise<FeatureRecord> {
    const warnings: string[] = [];
    const minOutlineArea = num(thresholds.minOutlineArea, 100);
    const minEyeArea = num(thresholds.minEyeArea, 8);
    const maxEyeAreaFraction = num(thresholds.maxEyeAreaFraction, 0.05);
    const minMouthArea = num(thresholds.minMouthArea, 8);
    const minMouthAspect = num(thresholds.minMouthAspect, 1.2);
    const maxFaceAspectRatio = num(thresholds.maxFaceAspectRatio, 2.5);
    const minOutlineCompactnessForSolid = num(thresholds.minOutlineCompactnessForSolid, 0.3);
    const maxEyeYDeltaFraction = num(thresholds.maxEyeYDeltaFraction, 0.1);
    const maxUpperEyeCandidates = num(thresholds.maxUpperEyeCandidates, 20);
    const fixedThresholdStr = String(thresholds.fixedThreshold ?? '');

    const gray = rgbaToGray(image.rgba, image.widthPx, image.heightPx);
    const t = fixedThresholdStr.length > 0
      ? Math.max(0, Math.min(255, Number(fixedThresholdStr)))
      : otsuThreshold(gray);
    let mask = thresholdBinary(gray, t);
    // Polarity check: if the corners land on the foreground side, the
    // image has a dark/colored background and the threshold picked the
    // wrong polarity. Invert so the FIGURE (not the background) is
    // foreground. Same trick the figure detector uses. Without this,
    // dark-background cartoons (e.g. Floyd's solid-black background)
    // get classified as "the largest CC is the whole-image background"
    // and the outline collapses to the image's bounding box.
    mask = ensureForegroundIsSubject(mask);
    const cc = connectedComponents(mask);

    const features: Feature[] = [];
    const landmarks: { name: string; point: Vec2 }[] = [];
    let confidence = 1.0;

    const outlineCandidate = cc.components.find((c) => c.area >= minOutlineArea);
    if (!outlineCandidate) {
      warnings.push(
        `no connected component ≥ minOutlineArea=${minOutlineArea} px`,
      );
      confidence = 0.1;
      return finalize(image, features, warnings, confidence, thresholds);
    }

    const faceBBox = outlineCandidate.bbox;
    // Aspect-ratio gate: cartoon faces are roughly square. Tall
    // architectural silhouettes (temples, towers) reach this branch
    // when their dark CC dominates the image; without the gate, dark
    // windows in the upper half pass the eye check and dark arches in
    // the lower half pass the mouth check, producing a false-positive
    // cartoon classification.
    const aspectRatio = Math.max(
      faceBBox.height / Math.max(1, faceBBox.width),
      faceBBox.width / Math.max(1, faceBBox.height),
    );
    if (aspectRatio > maxFaceAspectRatio) {
      warnings.push(
        `outline bbox aspect ratio ${aspectRatio.toFixed(2)} exceeds maxFaceAspectRatio=${maxFaceAspectRatio} — not a face-shaped silhouette`,
      );
      confidence = 0.1;
      return finalize(image, features, warnings, confidence, thresholds);
    }

    // Hollowness gate moved to a combined phantom-face gate below
    // (after eye detection) so we can require BOTH low compactness AND
    // misaligned eyes before rejecting — solid character bodies (Floyd,
    // knuckles) have high compactness; logo-style faces (BYU cougar)
    // have well-aligned eyes; only phantom faces in flowers/buildings
    // fail both signals.
    const outlineCompactness = outlineCandidate.area / Math.max(1, faceBBox.width * faceBBox.height);

    // Real contour trace, not a bounding-box rectangle. Moore-neighbor
    // boundary tracing on the outline component, then Douglas-Peucker
    // simplification to keep the vertex count manageable. Tolerance ~1.5px
    // produces clean silhouettes on 1000px-wide images with a few hundred
    // vertices — good for embroidery/laser tracing.
    const rawContour = traceComponentContour(cc, outlineCandidate.label);
    const simplified = simplifyContour(rawContour, 1.5);
    const outline: OutlineFeature = {
      kind: 'outline',
      polygon: simplified.length >= 3
        ? { outer: simplified, holes: [] }
        : bboxToPolygon(faceBBox),  // fallback for degenerate cases
    };
    features.push(outline);

    // Eyes: blobs strictly inside the upper half of the face bbox,
    // excluding the outline itself.
    const faceArea = faceBBox.width * faceBBox.height;
    const eyeMax = Math.max(minEyeArea + 1, faceArea * maxEyeAreaFraction);
    const upperLimitY = faceBBox.y + faceBBox.height / 2;

    const eyeCandidates = cc.components
      .filter(
        (c) =>
          c.label !== outlineCandidate.label &&
          c.area >= minEyeArea &&
          c.area <= eyeMax &&
          bboxInside(c.bbox, faceBBox) &&
          c.centroid.y < upperLimitY,
      )
      .sort((a, b) => compactness(b) - compactness(a));

    // Noisy-background gate: too many candidate dark blobs in the
    // upper face region means the "eyes" we'd pick are just two random
    // aligned speckles. See `maxUpperEyeCandidates` doc above.
    if (eyeCandidates.length > maxUpperEyeCandidates) {
      warnings.push(
        `upper-region eye candidate count ${eyeCandidates.length} exceeds maxUpperEyeCandidates=${maxUpperEyeCandidates} — noisy background, picked "eyes" likely phantom`,
      );
      confidence = 0.1;
      return finalize(image, features, warnings, confidence, thresholds);
    }

    // Pick the two most compact, then re-order by x so left/right is stable.
    const eyePicks = eyeCandidates.slice(0, 2).sort((a, b) => a.centroid.x - b.centroid.x);

    if (eyePicks.length === 2) {
      const [leftCC, rightCC] = eyePicks;

      // Combined phantom-face gate: reject only when BOTH the
      // silhouette is sparse (low compactness) AND the eyes are
      // misaligned. Either signal passing is enough to admit the
      // candidate — solid character bodies have high compactness even
      // when the CC picker chooses imperfect eye blobs, and logo-style
      // faces have well-aligned eyes even when the outline is sparse.
      const eyeYDelta = Math.abs(leftCC.centroid.y - rightCC.centroid.y);
      const eyeYDeltaFraction = eyeYDelta / Math.max(1, faceBBox.height);
      const silhouetteIsSparse = outlineCompactness < minOutlineCompactnessForSolid;
      const eyesAreMisaligned = eyeYDeltaFraction > maxEyeYDeltaFraction;
      if (silhouetteIsSparse && eyesAreMisaligned) {
        warnings.push(
          `phantom-face gate: outline compactness ${outlineCompactness.toFixed(2)} < ${minOutlineCompactnessForSolid} AND eye Y-delta ${eyeYDeltaFraction.toFixed(3)} > ${maxEyeYDeltaFraction} — sparse silhouette with misaligned eye blobs (likely flower/building, not a face)`,
        );
        confidence = 0.1;
        return finalize(image, features, warnings, confidence, thresholds);
      }

      const leftEye: EyeFeature = {
        kind: 'eye',
        side: 'left',
        bbox: leftCC.bbox,
        pupil: { cx: leftCC.centroid.x, cy: leftCC.centroid.y, r: ccRadius(leftCC) },
      };
      const rightEye: EyeFeature = {
        kind: 'eye',
        side: 'right',
        bbox: rightCC.bbox,
        pupil: { cx: rightCC.centroid.x, cy: rightCC.centroid.y, r: ccRadius(rightCC) },
      };
      features.push(leftEye, rightEye);
      landmarks.push(
        { name: 'left-eye-center', point: { x: leftCC.centroid.x, y: leftCC.centroid.y } },
        { name: 'right-eye-center', point: { x: rightCC.centroid.x, y: rightCC.centroid.y } },
      );
    } else {
      warnings.push(`expected 2 eye candidates, found ${eyePicks.length}`);
      confidence = Math.min(confidence, 0.4);
    }

    // Mouth: widest CC in the lower half, excluding outline + eye picks,
    // meeting the aspect-ratio gate.
    const eyeLabels = new Set(eyePicks.map((c) => c.label));
    const mouthCandidates = cc.components
      .filter(
        (c) =>
          c.label !== outlineCandidate.label &&
          !eyeLabels.has(c.label) &&
          c.area >= minMouthArea &&
          bboxInside(c.bbox, faceBBox) &&
          c.centroid.y >= upperLimitY &&
          c.bbox.width / Math.max(1, c.bbox.height) >= minMouthAspect,
      )
      .sort((a, b) => b.bbox.width - a.bbox.width);

    if (mouthCandidates.length > 0) {
      const m = mouthCandidates[0];
      const mouth: MouthFeature = {
        kind: 'mouth',
        polyline: [
          { x: m.bbox.x, y: m.centroid.y },
          { x: m.bbox.x + m.bbox.width, y: m.centroid.y },
        ],
        expression: 'smile',
      };
      features.push(mouth);
      landmarks.push({ name: 'mouth-center', point: { x: m.centroid.x, y: m.centroid.y } });
    } else {
      warnings.push('no mouth candidate met the aspect-ratio gate');
      confidence = Math.min(confidence, 0.5);
    }

    const face: FaceFeature = {
      kind: 'face',
      bbox: faceBBox,
      landmarks,
      confidence,
    };
    // Face is inserted at the front so consumers iterating in order see
    // the "anchor" feature first.
    features.unshift(face);

    return finalize(image, features, warnings, confidence, thresholds);
  }
}

function ccRadius(c: ComponentStats): number {
  return Math.sqrt(c.area / Math.PI);
}

function bboxInside(inner: BBox, outer: BBox): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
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
  // Deterministic color regions for cartoon fills. K-means + per-cluster
  // CC + contour trace → pixel-faithful regions of hair / body / shirt /
  // etc. with actual sampled RGB. This is what makes the cartoon output
  // look like the character; LLM polygons can't match this fidelity.
  //
  // Tuning notes from live testing on Floyd:
  //   - k=8: undershoots — hair-shadow lumps with body
  //   - k=12: cleanly separates hair, hair-shadow, body, shorts, shadows
  //   - k=16: starts over-segmenting; similar colors split into noise
  //   - contourTolerance 0.8: crisper region edges, ~3x vertex count
  //   - maxRegionsPerCluster 6: catches separated patches of the same
  //     color (e.g. shoes on a body of the same color as the shirt).
  //     Raised from 3 — Floyd's hair gradient shatters into many small
  //     CCs that got dropped, leaving large gaps.
  //   - minAreaFraction 0.001: lowered from 0.004 — smaller hair/body
  //     fragments now survive, raising foreground coverage ~62%→~80%.
  //   - emitSilhouetteBase: fills quantisation gaps inside the subject
  //     (anti-alias halos, eye sclera, gradient transitions) with the
  //     mean foreground colour. Without it, those pixels render as
  //     white holes. Safe for solid-fill subjects (cartoons, painted
  //     figures); line-art routes through architecture, not here.
  let colorRegions: FeatureRecord['colorRegions'];
  try {
    colorRegions = extractColorRegions(image.rgba, image.widthPx, image.heightPx, {
      k: 12,
      minAreaFraction: 0.001,
      contourTolerance: 0.8,
      maxRegionsPerCluster: 6,
      emitSilhouetteBase: true,
    });
  } catch (err) {
    warnings.push(`color-region extraction failed: ${(err as Error)?.message ?? err}`);
  }
  return {
    schemaVersion: 1,
    category: 'cartoon',
    imageMeta: {
      widthPx: image.widthPx,
      heightPx: image.heightPx,
      physicalMm: image.physicalMm,
    },
    features,
    ...(colorRegions && colorRegions.length > 0 ? { colorRegions } : {}),
    provenance: {
      detectorId: DETECTOR_ID,
      cvTechniques: ['grayscale', 'otsu', 'connected-components', 'k-means-quantize', 'contour-trace'],
      thresholds: { ...thresholds },
    },
    diagnostics: { confidence, warnings },
  };
}
