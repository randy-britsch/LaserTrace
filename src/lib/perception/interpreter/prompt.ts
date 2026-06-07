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
 * Build the Gemini responseSchema from the detector registry.
 * Categories track the registry — adding a new detector tomorrow does
 * not require editing this file.
 */
export function buildResponseSchema(): ResponseSchema {
  const allCategories = listCategories();
  const redirectTargets = allCategories.filter((c) => c !== 'unknown');
  return {
    type: 'object',
    required: ['accepted', 'semanticCategory', 'featureLabels', 'confidence', 'rationale'],
    properties: {
      accepted: { type: 'boolean' },
      semanticCategory: { type: 'string', enum: allCategories },
      featureLabels: {
        type: 'array',
        items: {
          type: 'object',
          required: ['featureId', 'label', 'confidence'],
          properties: {
            featureId: { type: 'string' },
            label: { type: 'string' },
            confidence: { type: 'number' },
          },
        },
      },
      detectedFeatures: {
        type: 'array',
        items: {
          type: 'object',
          required: ['kind', 'bbox', 'confidence'],
          properties: {
            kind: { type: 'string', enum: DETECTED_FEATURE_KINDS },
            side: { type: 'string', enum: ['left', 'right'] },
            name: { type: 'string' },
            bbox: {
              type: 'object',
              required: ['x', 'y', 'width', 'height'],
              properties: {
                x: { type: 'number' },
                y: { type: 'number' },
                width: { type: 'number' },
                height: { type: 'number' },
              },
            },
            confidence: { type: 'number' },
          },
        },
      },
      confidence: { type: 'number' },
      rationale: { type: 'string' },
      suggestedRedirect: { type: 'string', enum: redirectTargets },
    },
  };
}

/** Per-category prompt fragment telling the LLM which feature kinds to detect. */
function detectionGuidanceForCategory(category: Category): string {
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
        head,
        '  - kinds: eye, eyebrow, mouth, pupil, face.',
        '  - For paired features (eye, eyebrow), set side="left" or side="right"',
        '    from the VIEWER\'s perspective (not the character\'s).',
        '  - Pupils only when distinct from the eye whites; otherwise omit.',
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
