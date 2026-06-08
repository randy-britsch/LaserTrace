/**
 * Botanical detector — pure-JS first implementation (M-perc-4).
 *
 * Pipeline:
 *   1. RGBA → HSV.
 *   2. Saturated-color mask (chromatic pixels, ignoring background).
 *   3. Connected components on the mask.
 *   4. Each component's hue mode determines its kind:
 *        - Yellow / orange (centerHueRange) → flower-center candidate.
 *        - Green (leafHueRange) → leaf candidate.
 *        - Anything else → petal candidate.
 *   5. The largest yellow/orange component (or, lacking one, the most-
 *      compact saturated component near the image centroid) is picked
 *      as the flower center. Petal candidates whose centroids are within
 *      `petalRadiusFraction × imageDiagonal` of the center are accepted.
 *
 * This is the minimum-viable botanical detector. Works on clean,
 * high-contrast designs with a yellow center and uniformly-colored
 * petals. Real-world photographic flowers will likely fall through to
 * "insufficient-petals" via the validation gate, which the orchestrator
 * can fall back from.
 */

import type {
  Feature,
  FeatureRecord,
  FlowerCenterFeature,
  LeafFeature,
  PetalFeature,
  PolygonWithHoles,
  Vec2,
} from '../../types/feature-record';
import type { Detector, NormalizedImage } from '../../types/detector';
import type { ThresholdProfile } from '../../config/thresholds';
import type { HueRange } from '../../cv/hsv';
import { rgbaToHsv } from '../../cv/hsv';
import { hueRangeMask, saturatedMask } from '../../cv/color-mask';
import {
  connectedComponents,
  type ComponentStats,
} from '../../cv/connected-components';
import { extractColorRegions } from '../../cv/extract-color-regions';

const DETECTOR_ID = 'botanical@pure-js-v1';

const DEFAULTS = Object.freeze<ThresholdProfile>({
  minSaturation: 0.25,
  minValue: 0.2,
  // Hue ranges (degrees, [from, to]). Yellow/orange covers most flower
  // centers; green covers leaves. Everything else saturated → petal.
  centerHueFrom: 35,
  centerHueTo: 70,
  leafHueFrom: 80,
  leafHueTo: 160,
  // Component must have at least this many pixels to be considered.
  minComponentArea: 12,
  // Petals must lie within this fraction of the image diagonal from the
  // detected center. 0.5 → roughly upper-half-of-image.
  petalRadiusFraction: 0.6,
  // Petals must form a ring around the center, not a cluster. Coefficient
  // of variation (stddev / mean) for petal distances must be ≤ this.
  // Real flowers: ~0–0.3 (uniform petals). Cartoon mascots: 0.6+ (body
  // parts at varied distances). Default 0.55 chosen from M-perc-7 triage
  // (synthetic flowers + 094126 real flower image are well under; knuckles
  // / BYU-Cougars mascots are well over).
  maxPetalDistanceCV: 0.55,
  // Petals must occupy at least this many of 8 angular sectors (45° each)
  // around the center. Three covers the minimum visual "fan" pattern
  // (think trillium or triple bloom); below that we're looking at a
  // lopsided cluster, not a radial bloom.
  minPetalAngularSectors: 3,
});

export class BotanicalDetector implements Detector {
  readonly category = 'botanical' as const;
  readonly id = DETECTOR_ID;
  readonly cvTechniques: readonly string[] = ['hsv', 'hue-range-mask', 'connected-components'];
  readonly defaultThresholds: ThresholdProfile = DEFAULTS;

  async detect(image: NormalizedImage, thresholds: ThresholdProfile): Promise<FeatureRecord> {
    const warnings: string[] = [];
    const minS = num(thresholds.minSaturation, 0.25);
    const minV = num(thresholds.minValue, 0.2);
    const centerRange: HueRange = {
      from: num(thresholds.centerHueFrom, 35),
      to: num(thresholds.centerHueTo, 70),
    };
    const leafRange: HueRange = {
      from: num(thresholds.leafHueFrom, 80),
      to: num(thresholds.leafHueTo, 160),
    };
    const minArea = num(thresholds.minComponentArea, 12);
    const petalRadiusFraction = num(thresholds.petalRadiusFraction, 0.6);
    const maxPetalDistanceCV = num(thresholds.maxPetalDistanceCV, 0.55);
    const minPetalAngularSectors = num(thresholds.minPetalAngularSectors, 3);

    const hsv = rgbaToHsv(image.rgba, image.widthPx, image.heightPx);
    const sat = saturatedMask(hsv, { minSaturation: minS, minValue: minV });
    const cc = connectedComponents(sat);

    // Discard tiny noise components up front.
    const candidates = cc.components.filter((c) => c.area >= minArea);

    if (candidates.length === 0) {
      warnings.push('no saturated connected components met the area floor');
      return finalize(image, [], warnings, 0.1, thresholds);
    }

    // Tag each component with its dominant hue category.
    const tagged = candidates.map((c) => ({
      cc: c,
      tag: classifyByHue(c, hsv, centerRange, leafRange),
    }));

    // Pick a flower center. Strategy: largest yellow/orange CC; if none,
    // the most-compact saturated CC closest to the image center is used
    // as a fallback (still recorded as flower-center because the
    // validation rule cares about presence, not hue).
    const yellowCenters = tagged
      .filter((t) => t.tag === 'center')
      .sort((a, b) => b.cc.area - a.cc.area);

    const cx = image.widthPx / 2;
    const cy = image.heightPx / 2;

    let centerCC: ComponentStats | null = yellowCenters[0]?.cc ?? null;
    if (!centerCC) {
      // Fallback: closest-to-center, most-circular candidate.
      let best: { cc: ComponentStats; score: number } | null = null;
      for (const t of tagged) {
        const dist = Math.hypot(t.cc.centroid.x - cx, t.cc.centroid.y - cy);
        const compact = t.cc.area / Math.max(1, t.cc.bbox.width * t.cc.bbox.height);
        const score = compact - dist / Math.max(image.widthPx, image.heightPx);
        if (!best || score > best.score) best = { cc: t.cc, score };
      }
      centerCC = best?.cc ?? null;
      if (centerCC) warnings.push('no yellow/orange center detected; falling back to nearest-compact saturated blob');
    }

    if (!centerCC) {
      warnings.push('no flower-center candidate found');
      return finalize(image, [], warnings, 0.2, thresholds);
    }

    const features: Feature[] = [];

    const center: FlowerCenterFeature = {
      kind: 'flower-center',
      circle: {
        cx: centerCC.centroid.x,
        cy: centerCC.centroid.y,
        r: ccRadius(centerCC),
      },
    };
    features.push(center);

    // Petals: saturated, non-leaf, near the center.
    const diag = Math.hypot(image.widthPx, image.heightPx);
    const maxPetalDist = diag * petalRadiusFraction;

    // Collect petal candidates with their geometry so we can apply the
    // radial-arrangement gate before promoting them to features.
    const petalCandidates: Array<{ cc: ComponentStats; dist: number; angle: number }> = [];
    for (const t of tagged) {
      if (t.cc.label === centerCC.label) continue;
      if (t.tag === 'leaf') continue;
      const dx = t.cc.centroid.x - centerCC.centroid.x;
      const dy = t.cc.centroid.y - centerCC.centroid.y;
      const d = Math.hypot(dx, dy);
      if (d > maxPetalDist) continue;
      petalCandidates.push({ cc: t.cc, dist: d, angle: Math.atan2(dy, dx) });
    }

    // Radial-arrangement gates: real flower petals form a ring around
    // the center. Reject cluster-of-blobs arrangements (cartoon mascot
    // body parts) by requiring (a) tight distance distribution (low
    // coefficient of variation) and (b) angular spread across at least
    // `minPetalAngularSectors` of 8 sectors. If either fails, the
    // candidates are dropped — petal count falls to zero and the
    // confidence collapse + validation rule surface the failure.
    let radialOk = true;
    if (petalCandidates.length >= 2) {
      const mean = petalCandidates.reduce((s, p) => s + p.dist, 0) / petalCandidates.length;
      const variance =
        petalCandidates.reduce((s, p) => s + (p.dist - mean) ** 2, 0) / petalCandidates.length;
      const cv = mean > 0 ? Math.sqrt(variance) / mean : 0;
      const sectors = new Set(
        petalCandidates.map((p) => Math.floor(((p.angle + Math.PI) / (2 * Math.PI)) * 8) % 8),
      );
      if (cv > maxPetalDistanceCV) {
        warnings.push(
          `petal distance CV ${cv.toFixed(2)} exceeds maxPetalDistanceCV=${maxPetalDistanceCV} — candidates are clustered, not radiating`,
        );
        radialOk = false;
      }
      if (sectors.size < minPetalAngularSectors) {
        warnings.push(
          `petals span only ${sectors.size} of 8 angular sectors (need ${minPetalAngularSectors}) — not a radial bloom`,
        );
        radialOk = false;
      }
    }

    let petalIndex = 0;
    if (radialOk) {
      for (const p of petalCandidates) {
        const petal: PetalFeature = {
          kind: 'petal',
          siblingGroup: 'bloom-1',
          polygon: bboxToPolygon(p.cc),
        };
        features.push(petal);
        petalIndex++;
      }
    }

    if (petalIndex < 3) {
      warnings.push(`only ${petalIndex} petal candidates passed proximity gate (need 3)`);
    }

    // Leaves: any green CC, anywhere in the image (leaves often sit far
    // from the bloom — no proximity gate).
    for (const t of tagged) {
      if (t.cc.label === centerCC.label) continue;
      if (t.tag !== 'leaf') continue;
      const leaf: LeafFeature = { kind: 'leaf', polygon: bboxToPolygon(t.cc) };
      features.push(leaf);
    }

    let confidence = 1.0;
    if (petalIndex < 3) confidence = Math.min(confidence, 0.4);
    if (yellowCenters.length === 0) confidence = Math.min(confidence, 0.6);

    return finalize(image, features, warnings, confidence, thresholds);
  }
}

type Tag = 'center' | 'leaf' | 'petal';

function classifyByHue(
  c: ComponentStats,
  hsv: ReturnType<typeof rgbaToHsv>,
  center: HueRange,
  leaf: HueRange,
): Tag {
  // Bin hues into 12 buckets (30° each); pick the dominant bucket as
  // the component's color. Sampling all pixels of the CC is overkill —
  // we walk a 1-in-N stride for components larger than 256 px.
  const stride = c.area > 256 ? Math.max(1, Math.floor(c.area / 256)) : 1;
  const bins = new Float32Array(12);
  let count = 0;
  let seen = 0;

  // Walk only the bbox; check label-equivalence via mask coordinates.
  const x0 = c.bbox.x;
  const y0 = c.bbox.y;
  const x1 = x0 + c.bbox.width;
  const y1 = y0 + c.bbox.height;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * hsv.width + x;
      // We don't have direct access to the CC label image here; rely on
      // saturation as a strong-enough proxy (the CC came from the
      // saturated mask, so any saturated pixel inside the bbox belongs
      // to it with very high probability when components are
      // well-separated — which is the regime this detector targets).
      if (hsv.saturation[i] < 0.2) continue;
      seen++;
      if (seen % stride !== 0) continue;
      const bin = Math.floor(hsv.hue[i] / 30) % 12;
      bins[bin]++;
      count++;
    }
  }
  if (count === 0) return 'petal';

  let bestBin = 0;
  let bestVal = bins[0];
  for (let b = 1; b < 12; b++) {
    if (bins[b] > bestVal) {
      bestBin = b;
      bestVal = bins[b];
    }
  }
  // Bucket center hue (15° offset to land mid-bin).
  const dominantHue = bestBin * 30 + 15;
  if (inHueRangeStrict(dominantHue, center)) return 'center';
  if (inHueRangeStrict(dominantHue, leaf)) return 'leaf';
  return 'petal';
}

function inHueRangeStrict(h: number, r: HueRange): boolean {
  if (r.from <= r.to) return h >= r.from && h <= r.to;
  return h >= r.from || h <= r.to;
}

function bboxToPolygon(c: ComponentStats): PolygonWithHoles {
  const { x, y, width, height } = c.bbox;
  const outer: Vec2[] = [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
  return { outer, holes: [] };
}

function ccRadius(c: ComponentStats): number {
  return Math.sqrt(c.area / Math.PI);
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
  // Same pixel-faithful k-means color-region trace cartoon / figure /
  // architecture all use. This must hold up not only for actual
  // flowers but also for non-flowers misrouted through the botanical
  // detector (Floyd-as-cartoon-without-LLM). The earlier k=10,
  // maxRegionsPerCluster=3, minAreaFraction=0.005 left huge gaps on
  // smoothly-shaded subjects — Floyd's light-blue skin gradient
  // shattered into many small CCs that got filtered out, so most of
  // the body was missing from the output.
  //
  // Bumped to:
  //   - k=12: matches cartoon's verified-good tuning, separates more
  //     shades of skin / hair / body.
  //   - maxRegionsPerCluster=6: catches scattered same-colour CCs
  //     (arms, hands, legs all from the body cluster).
  //   - minAreaFraction=0.002: ~0.2% of the image — keeps small
  //     details (Floyd's hand, foot) while still filtering noise.
  let colorRegions: FeatureRecord['colorRegions'];
  try {
    // Emit every CC ≥ ~50 pixels (the extract-color-regions floor)
    // for every non-background cluster. The previous maxRegionsPerCluster
    // limit dropped small CCs — hair-tip strands, eye details, the
    // gaps between feathered hair strokes — leaving white holes where
    // those subject pixels should have rendered. For a misrouted-
    // cartoon use case (Floyd-without-LLM) we want full coverage; the
    // resulting region count is higher (~50-100 layers) but the
    // output actually looks like the source.
    colorRegions = extractColorRegions(image.rgba, image.widthPx, image.heightPx, {
      k: 16,
      // Low threshold lets the eye iris, mouth, and other small face
      // features survive. emitSilhouetteBase fills white quantisation
      // gaps inside the subject — only safe for subjects with a real
      // fill (cartoons, painted figures); line-art subjects route
      // through architecture, not here.
      minAreaFraction: 0.00008,
      contourTolerance: 8.0,
      smoothingIterations: 0,
      maxRegionsPerCluster: 150,
      emitSilhouetteBase: true,
    });
  } catch (err) {
    warnings.push(`color-region extraction failed: ${(err as Error)?.message ?? err}`);
  }
  return {
    schemaVersion: 1,
    category: 'botanical',
    imageMeta: {
      widthPx: image.widthPx,
      heightPx: image.heightPx,
      physicalMm: image.physicalMm,
    },
    features,
    ...(colorRegions && colorRegions.length > 0 ? { colorRegions } : {}),
    provenance: {
      detectorId: DETECTOR_ID,
      cvTechniques: ['hsv', 'hue-range-mask', 'connected-components', 'k-means-quantize', 'contour-trace'],
      thresholds: { ...thresholds },
    },
    diagnostics: { confidence, warnings },
  };
}
