/**
 * Merge LLM-detected features into a FeatureRecord.
 *
 * The LLM returns features in NORMALIZED [0,1] coordinates because it
 * doesn't see the FeatureRecord's image dimensions. This module:
 *
 *   1. Converts each normalized bbox to pixel space using `imageMeta`.
 *   2. Synthesizes a kind-appropriate Feature (eye, eyebrow, mouth, …)
 *      from the bbox geometry. EyeFeature/EyebrowFeature/etc. need
 *      more than a bbox — they need a sclera polygon, pupil circle,
 *      polyline, etc. We synthesize the simplest reasonable version:
 *      sclera = bbox-as-polygon, pupil = inscribed circle.
 *   3. Returns a new Feature[] (does not mutate the input).
 *
 * The merge is additive: existing CV-detected features are preserved
 * and the LLM-detected ones are appended. Duplicates (e.g. CV found a
 * left eye, LLM also found a left eye) are NOT de-duplicated here;
 * builders are responsible for handling overlaps via their layer logic
 * (typically the LLM bbox wins when CV failed to find facial features,
 * which is the common case — Floyd has 0 CV-detected eyes).
 */

import type {
  Feature,
  FeatureRecord,
  EyeFeature,
  EyebrowFeature,
  MouthFeature,
  FaceFeature,
  SpireFeature,
  ColumnFeature,
  RooflineFeature,
  PetalFeature,
  LeafFeature,
  StemFeature,
  FlowerCenterFeature,
  SubFeature,
  LogoMarkFeature,
  ColorRegion,
  PolygonWithHoles,
  Vec2,
  BBox,
} from '../types/feature-record';
import type {
  DetectedFeature,
  NormalizedBBox,
  NormalizedPoint,
} from './types';

function denormalize(bbox: NormalizedBBox, widthPx: number, heightPx: number): BBox {
  return {
    x: Math.round(bbox.x * widthPx),
    y: Math.round(bbox.y * heightPx),
    width: Math.max(1, Math.round(bbox.width * widthPx)),
    height: Math.max(1, Math.round(bbox.height * heightPx)),
  };
}

function denormalizePoints(pts: readonly NormalizedPoint[], widthPx: number, heightPx: number): Vec2[] {
  return pts.map((p) => ({
    x: Math.round(p.x * widthPx),
    y: Math.round(p.y * heightPx),
  }));
}

function bboxToPolygon(b: BBox): PolygonWithHoles {
  const outer: Vec2[] = [
    { x: b.x, y: b.y },
    { x: b.x + b.width, y: b.y },
    { x: b.x + b.width, y: b.y + b.height },
    { x: b.x, y: b.y + b.height },
  ];
  return { outer, holes: [] };
}

function bboxToPolyline(b: BBox): Vec2[] {
  const midY = b.y + Math.round(b.height / 2);
  return [
    { x: b.x, y: midY },
    { x: b.x + b.width, y: midY },
  ];
}

function bboxToCircle(b: BBox): { cx: number; cy: number; r: number } {
  return {
    cx: b.x + Math.round(b.width / 2),
    cy: b.y + Math.round(b.height / 2),
    r: Math.max(1, Math.round(Math.min(b.width, b.height) / 2)),
  };
}

/**
 * Get the best polygon for a filled feature: prefer LLM-provided polygon
 * when present, fall back to bbox-as-rectangle.
 */
function pickPolygon(d: DetectedFeature, bbox: BBox, widthPx: number, heightPx: number): PolygonWithHoles {
  if (d.polygon && d.polygon.length >= 3) {
    return { outer: denormalizePoints(d.polygon, widthPx, heightPx), holes: [] };
  }
  return bboxToPolygon(bbox);
}

/**
 * Get the best polyline for a stroke feature: prefer LLM-provided polyline,
 * fall back to a 2-point horizontal line across the bbox.
 */
function pickPolyline(d: DetectedFeature, bbox: BBox, widthPx: number, heightPx: number): Vec2[] {
  if (d.polyline && d.polyline.length >= 2) {
    return denormalizePoints(d.polyline, widthPx, heightPx);
  }
  return bboxToPolyline(bbox);
}

/**
 * Synthesize a Feature from a single DetectedFeature. Returns null when
 * the kind doesn't have a useful FeatureRecord representation (or when
 * required fields are missing — e.g. eye/eyebrow without a `side`).
 */
function synthFeature(d: DetectedFeature, widthPx: number, heightPx: number): Feature | null {
  const bbox = denormalize(d.bbox, widthPx, heightPx);
  switch (d.kind) {
    case 'eye': {
      if (d.side !== 'left' && d.side !== 'right') return null;
      // Inset the pupil to roughly 35% of the eye bbox.
      const pupilInset = 0.325;
      const pupilB: BBox = {
        x: bbox.x + Math.round(bbox.width * pupilInset),
        y: bbox.y + Math.round(bbox.height * pupilInset),
        width: Math.max(1, Math.round(bbox.width * (1 - 2 * pupilInset))),
        height: Math.max(1, Math.round(bbox.height * (1 - 2 * pupilInset))),
      };
      const feature: EyeFeature = {
        kind: 'eye',
        side: d.side,
        bbox,
        // Prefer the LLM's polygon (almond/oval shape); fall back to bbox rect.
        sclera: pickPolygon(d, bbox, widthPx, heightPx),
        pupil: bboxToCircle(pupilB),
      };
      return feature;
    }
    case 'eyebrow': {
      if (d.side !== 'left' && d.side !== 'right') return null;
      const feature: EyebrowFeature = {
        kind: 'eyebrow',
        side: d.side,
        polyline: pickPolyline(d, bbox, widthPx, heightPx),
      };
      return feature;
    }
    case 'mouth': {
      const feature: MouthFeature = {
        kind: 'mouth',
        polyline: pickPolyline(d, bbox, widthPx, heightPx),
      };
      return feature;
    }
    case 'pupil': {
      // Pupils are typically modeled inside an EyeFeature; emitting one
      // standalone is unusual but harmless — return null to avoid
      // double-counting when an `eye` was also provided.
      return null;
    }
    case 'face': {
      const feature: FaceFeature = {
        kind: 'face',
        bbox,
        landmarks: [],
        confidence: d.confidence,
      };
      return feature;
    }
    case 'spire': {
      const feature: SpireFeature = {
        kind: 'spire',
        baseline: { x: bbox.x + Math.round(bbox.width / 2), y: bbox.y + bbox.height },
        apex: { x: bbox.x + Math.round(bbox.width / 2), y: bbox.y },
      };
      return feature;
    }
    case 'column': {
      const feature: ColumnFeature = {
        kind: 'column',
        bbox,
        verticality: 1.0,
      };
      return feature;
    }
    case 'roofline': {
      const feature: RooflineFeature = {
        kind: 'roofline',
        polyline: pickPolyline(d, bbox, widthPx, heightPx),
      };
      return feature;
    }
    case 'petal': {
      const feature: PetalFeature = {
        kind: 'petal',
        polygon: pickPolygon(d, bbox, widthPx, heightPx),
      };
      return feature;
    }
    case 'leaf': {
      const feature: LeafFeature = {
        kind: 'leaf',
        polygon: pickPolygon(d, bbox, widthPx, heightPx),
      };
      return feature;
    }
    case 'stem': {
      const feature: StemFeature = {
        kind: 'stem',
        polyline: pickPolyline(d, bbox, widthPx, heightPx),
      };
      return feature;
    }
    case 'flower-center': {
      // If the LLM provided a polygon, use it; otherwise inscribe a circle in the bbox.
      const feature: FlowerCenterFeature = d.polygon && d.polygon.length >= 3
        ? {
            kind: 'flower-center',
            circle: bboxToCircle(bbox),
            polygon: pickPolygon(d, bbox, widthPx, heightPx),
          }
        : {
            kind: 'flower-center',
            circle: bboxToCircle(bbox),
          };
      return feature;
    }
    case 'sub-feature': {
      const feature: SubFeature = {
        kind: 'sub-feature',
        name: (d.name ?? 'unnamed').toLowerCase(),
        geom: { kind: 'bbox', bbox },
      };
      return feature;
    }
    case 'logo-mark': {
      const polygon = pickPolygon(d, bbox, widthPx, heightPx);
      const feature: LogoMarkFeature = {
        kind: 'logo-mark',
        bbox,
        polygon,
        rgb: [0, 0, 0],
        areaPx: bbox.width * bbox.height,
      };
      return feature;
    }
    default:
      return null;
  }
}

/**
 * Returns a new FeatureRecord with LLM-detected features appended.
 * The original record is not mutated.
 */
export function mergeDetectedFeatures(
  record: FeatureRecord,
  detected: readonly DetectedFeature[] | undefined,
): FeatureRecord {
  if (!detected || detected.length === 0) return record;
  const { widthPx, heightPx } = record.imageMeta;
  const additions: Feature[] = [];
  for (const d of detected) {
    const f = synthFeature(d, widthPx, heightPx);
    if (f) additions.push(f);
  }
  if (additions.length === 0) return record;
  return {
    ...record,
    features: [...record.features, ...additions],
  };
}
