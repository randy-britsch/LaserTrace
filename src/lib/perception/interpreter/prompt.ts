import { listCategories } from '../registry/registry';
import type { Category } from '../types/category';
import type { Feature, FeatureRecord } from '../types/feature-record';
import { deriveFeatureIds } from './feature-id';

export const SYSTEM_INSTRUCTION = [
  'You audit an embroidery image-conversion pipeline. Deterministic CV',
  'has detected features in the image and proposed a category. You have',
  'two jobs:',
  '',
  '1) VALIDATE the proposed category against the image. Accept, reject,',
  '   or redirect to a different category.',
  '',
  '2) DETECT features that the CV layer missed (eyes, eyebrows, mouth,',
  '   pupils for cartoons; other category-specific features in future',
  '   versions). Return bounding boxes in NORMALIZED [0,1] image-relative',
  '   coordinates (x=0 left edge, x=1 right edge, y=0 top, y=1 bottom).',
  '   These augment the CV detection — the deterministic side is weak on',
  '   colorful/stylized illustrations.',
  '',
  'Reply ONLY with JSON matching the supplied schema.',
].join('\n');

export interface ResponseSchema {
  type: 'object';
  required: string[];
  properties: {
    accepted: { type: 'boolean' };
    semanticCategory: { type: 'string'; enum: readonly string[] };
    featureLabels: {
      type: 'array';
      items: {
        type: 'object';
        required: string[];
        properties: {
          featureId: { type: 'string' };
          label: { type: 'string' };
          confidence: { type: 'number' };
        };
      };
    };
    detectedFeatures: {
      type: 'array';
      items: {
        type: 'object';
        required: string[];
        properties: {
          kind: { type: 'string'; enum: readonly string[] };
          side: { type: 'string'; enum: readonly string[] };
          name: { type: 'string' };
          bbox: {
            type: 'object';
            required: string[];
            properties: {
              x: { type: 'number' };
              y: { type: 'number' };
              width: { type: 'number' };
              height: { type: 'number' };
            };
          };
          confidence: { type: 'number' };
        };
      };
    };
    confidence: { type: 'number' };
    rationale: { type: 'string' };
    suggestedRedirect: { type: 'string'; enum: readonly string[] };
  };
}

const DETECTED_FEATURE_KINDS = [
  'eye', 'eyebrow', 'mouth', 'pupil', 'face',
  'spire', 'column', 'roofline',
  'petal', 'leaf', 'stem', 'flower-center',
  'sub-feature',
  'logo-mark',
] as const;

/**
 * Categories where the prompt asks the LLM to do feature detection.
 * Adding a category here costs ~3x Gemini call latency on that path
 * (the model spends time finding features in addition to validating
 * the category). Only enable for categories whose builder actually
 * consumes the merged features.
 *
 *   cartoon ON    : CartoonBuilder produces eye_whites + pupils +
 *                   eyebrows + mouth + face_outline from LLM features.
 *   others OFF    : their CV detectors produce enough features for
 *                   their builders. Re-enable per-category as those
 *                   builders evolve to want richer LLM-sourced features.
 */
const DETECTION_ENABLED_CATEGORIES = new Set<Category>(['cartoon']);

export function isFeatureDetectionEnabled(category: Category): boolean {
  return DETECTION_ENABLED_CATEGORIES.has(category);
}

/**
 * Build the Gemini responseSchema from the detector registry.
 * Categories track the registry — adding a new detector tomorrow does
 * not require editing this file. The `detectedFeatures` field is only
 * included for categories where detection is enabled (see
 * DETECTION_ENABLED_CATEGORIES), which keeps latency bounded.
 */
export function buildResponseSchema(proposedCategory?: Category): ResponseSchema {
  const allCategories = listCategories();
  const redirectTargets = allCategories.filter((c) => c !== 'unknown');
  const includeDetection = proposedCategory !== undefined && isFeatureDetectionEnabled(proposedCategory);
  const base = {
    type: 'object' as const,
    required: ['accepted', 'semanticCategory', 'featureLabels', 'confidence', 'rationale'],
    properties: {
      accepted: { type: 'boolean' as const },
      semanticCategory: { type: 'string' as const, enum: allCategories },
      featureLabels: {
        type: 'array' as const,
        items: {
          type: 'object' as const,
          required: ['featureId', 'label', 'confidence'],
          properties: {
            featureId: { type: 'string' as const },
            label: { type: 'string' as const },
            confidence: { type: 'number' as const },
          },
        },
      },
      detectedFeatures: includeDetection
        ? {
            type: 'array' as const,
            items: {
              type: 'object' as const,
              required: ['kind', 'bbox', 'confidence'],
              properties: {
                kind: { type: 'string' as const, enum: DETECTED_FEATURE_KINDS },
                side: { type: 'string' as const, enum: ['left' as const, 'right' as const] },
                name: { type: 'string' as const },
                bbox: {
                  type: 'object' as const,
                  required: ['x', 'y', 'width', 'height'],
                  properties: {
                    x: { type: 'number' as const },
                    y: { type: 'number' as const },
                    width: { type: 'number' as const },
                    height: { type: 'number' as const },
                  },
                },
                polyline: {
                  type: 'array' as const,
                  items: {
                    type: 'object' as const,
                    required: ['x', 'y'],
                    properties: {
                      x: { type: 'number' as const },
                      y: { type: 'number' as const },
                    },
                  },
                },
                polygon: {
                  type: 'array' as const,
                  items: {
                    type: 'object' as const,
                    required: ['x', 'y'],
                    properties: {
                      x: { type: 'number' as const },
                      y: { type: 'number' as const },
                    },
                  },
                },
                confidence: { type: 'number' as const },
              },
            },
          }
        : { type: 'array' as const, items: { type: 'object' as const, required: [], properties: {} } },
      confidence: { type: 'number' as const },
      rationale: { type: 'string' as const },
      suggestedRedirect: { type: 'string' as const, enum: redirectTargets },
    },
  };
  return base as unknown as ResponseSchema;
}

/** Per-category prompt fragment telling the LLM which feature kinds to detect. */
function detectionGuidanceForCategory(category: Category): string {
  if (!isFeatureDetectionEnabled(category)) {
    return [
      'DETECTION:',
      '  - SKIP feature detection for this category. Return an EMPTY',
      '    detectedFeatures array. The deterministic CV layer produces',
      '    sufficient features for the builder downstream; spending',
      '    inference time on visual feature detection here only adds',
      '    latency without changing the output.',
    ].join('\n');
  }
  const head = [
    'DETECTION:',
    '  - Use normalized [0,1] image-relative coordinates throughout.',
    '    x=0 left edge, x=1 right edge, y=0 top, y=1 bottom.',
    '  - Confidence ≥ 0.7 for clearly visible features; 0.4–0.7 for partial.',
    '  - Omit anything not actually present in the image.',
  ].join('\n');
  switch (category) {
    case 'cartoon':
      return [
        'DETECTION — REQUIRED OUTPUT FORMATS:',
        '',
        'Each detected feature MUST be reported with the correct shape representation',
        'for its kind. Returning ONLY a bbox for kinds below that need polyline/polygon',
        'is WRONG and will be discarded downstream. Side annotation (left/right) is',
        'from the VIEWER\'s perspective. All coordinates are normalized [0,1]',
        'image-relative (x=0 left, x=1 right, y=0 top, y=1 bottom).',
        '',
        '  EYE  — required: { kind:"eye", side, bbox, polygon, confidence }',
        '         polygon MUST have 6–12 vertices outlining the sclera as an',
        '         almond/oval shape. Order vertices clockwise starting from',
        '         the inner-corner. NOT four corners of the bbox.',
        '',
        '  EYEBROW — required: { kind:"eyebrow", side, bbox, polyline, confidence }',
        '         polyline MUST have 5–10 vertices sampling the brow curve,',
        '         from inner end (near nose) to outer end. NOT just two',
        '         endpoints. Capture the arch.',
        '',
        '  MOUTH — required: { kind:"mouth", bbox, polyline, confidence }',
        '         polyline MUST have 6–12 vertices tracing the lip line,',
        '         left to right. Capture the smile/frown/open curvature.',
        '         NOT a straight segment.',
        '',
        '  PUPIL — required: { kind:"pupil", side, bbox, confidence }',
        '         bbox only — we render as an inscribed circle.',
        '         Only when visually distinct from the eye whites.',
        '',
        '  FACE  — required: { kind:"face", bbox, confidence }',
        '         bbox only — used for landmark positioning, not drawn.',
        '',
        'Coordinate accuracy MATTERS — these become real embroidery stitches.',
        'Confidence ≥ 0.7 for clearly visible; 0.4–0.7 for partial/ambiguous.',
        'Omit features that are not actually present in the image.',
      ].join('\n');
    case 'architecture':
      return [
        head,
        '  - kinds: spire, column, roofline.',
        '  - Return one bbox per discrete element (each spire separately,',
        '    each visible column separately, each major roofline segment).',
      ].join('\n');
    case 'botanical':
      return [
        head,
        '  - kinds: petal, leaf, stem, flower-center.',
        '  - One bbox per discrete petal/leaf is preferred; if many petals',
        '    cluster, group them as a single bbox covering the cluster.',
      ].join('\n');
    case 'figure':
      return [
        head,
        '  - kinds: sub-feature.',
        '  - Set name to a short, lowercase kebab-case label describing',
        '    the sub-feature ("trumpet", "raised-arm", "robe-fold",',
        '    "halo", "staff", etc.).',
      ].join('\n');
    case 'logo':
      return [
        head,
        '  - kinds: logo-mark.',
        '  - One bbox per discrete glyph or sub-mark (each letter, each',
        '    distinct shape) when the logo decomposes naturally.',
      ].join('\n');
    default:
      return [
        head,
        '  - No category-specific detection wired for this category yet.',
        '  - Returning an empty detectedFeatures array is fine.',
      ].join('\n');
  }
}

function summarizeFeature(f: Feature, id: string): string {
  const bbox = (f as { bbox?: { x: number; y: number; width: number; height: number } }).bbox;
  const bboxStr = bbox ? `bbox=[${bbox.x},${bbox.y},${bbox.width},${bbox.height}]` : '';
  return `  - ${id} kind=${f.kind} ${bboxStr}`.trimEnd();
}

export interface BuildPromptArgs {
  record: FeatureRecord;
  proposedCategory: Category;
  detectorConfidence: number;
}

export function buildPromptText(args: BuildPromptArgs): string {
  const ids = deriveFeatureIds(args.record.features);
  const featureLines = args.record.features.map((f, i) => summarizeFeature(f, ids[i])).join('\n');
  const allCategories = listCategories();
  const detectionGuidance = detectionGuidanceForCategory(args.proposedCategory);

  return [
    `Proposed category: ${args.proposedCategory}`,
    `Detector confidence: ${args.detectorConfidence}`,
    `Registered categories: ${allCategories.join(', ')}`,
    `FeatureRecord (abbreviated):`,
    featureLines || '  (no features)',
    '',
    'VALIDATION:',
    '  - If the CV-detected features semantically match: accepted=true, label each,',
    '    confidence >= 0.6.',
    '  - If they do not match: accepted=false. Set suggestedRedirect to a category',
    '    that fits better, or omit if unsure.',
    '  - Never invent labels for features that are not in the input list.',
    '',
    detectionGuidance,
  ].join('\n');
}
