import { listCategories } from '../registry/registry';
import type { Category } from '../types/category';
import type { Feature, FeatureRecord } from '../types/feature-record';
import { deriveFeatureIds } from './feature-id';

export const SYSTEM_INSTRUCTION = [
  'You are a feature-validation auditor for an embroidery image-conversion pipeline.',
  'Deterministic computer vision has detected features in an image and proposed a category.',
  'Your job is NOT to detect features. Validate that the detected features semantically',
  'match the proposed category, label each one, and either accept, reject, or redirect to',
  'a different category. Reply ONLY with JSON matching the supplied schema.',
].join(' ');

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
    confidence: { type: 'number' };
    rationale: { type: 'string' };
    suggestedRedirect: { type: 'string'; enum: readonly string[] };
  };
}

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
      confidence: { type: 'number' },
      rationale: { type: 'string' },
      suggestedRedirect: { type: 'string', enum: redirectTargets },
    },
  };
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
  return [
    `Proposed category: ${args.proposedCategory}`,
    `Detector confidence: ${args.detectorConfidence}`,
    `Registered categories: ${allCategories.join(', ')}`,
    `FeatureRecord (abbreviated):`,
    featureLines || '  (no features)',
    '',
    'Rules:',
    '  - If features match: accepted=true, label each, confidence >= 0.6.',
    '  - If features do not match: accepted=false. Set suggestedRedirect to a category',
    '    that fits the image better, or omit if unsure.',
    '  - Never invent features that are not in the input list.',
  ].join('\n');
}
