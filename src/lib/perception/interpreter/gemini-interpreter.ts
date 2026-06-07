/**
 * Gemini-backed Interpreter.
 *
 * Calls Google AI Studio's Gemini 2.0 Flash with structured-output via
 * `responseSchema`. Every failure mode returns FAIL_OPEN_VERDICT (never throws).
 *
 * Caching: an LRU keyed on (record-hash, proposedCategory, image-hash) — same
 * input returns the cached verdict without a network round-trip.
 */

import {
  GoogleGenerativeAI,
  HarmCategory,
  HarmBlockThreshold,
} from '@google/generative-ai';

import type { Category } from '../types/category';
import type {
  Interpreter,
  InterpreterInput,
  InterpretationResult,
} from './types';
import {
  resolveEffectivePolicy,
  shouldRun,
  loadPolicyEnv,
} from './policy';
import { FAIL_OPEN_VERDICT } from './fail-open';
import { buildResponseSchema, buildPromptText, SYSTEM_INSTRUCTION } from './prompt';
import { computeCacheKey, makeVerdictCache, type VerdictCache } from './cache';
import { emitLog, recordVerdict } from './telemetry';
import { resizeForLlm, DEFAULT_MAX_LLM_IMAGE_DIM } from './resize-for-llm';

const GEMINI_ID = 'gemini-flash@v1';
const DEFAULT_MODEL = 'gemini-2.5-flash';
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_LOW_CONFIDENCE_THRESHOLD = 0.65;
const DEFAULT_CACHE_TTL_MS = 60 * 60 * 1000;
const DEFAULT_CACHE_MAX = 256;

function envNumber(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export class GeminiInterpreter implements Interpreter {
  readonly id = GEMINI_ID;
  private client: GoogleGenerativeAI;
  private cache: VerdictCache;
  private modelName: string;
  private timeoutMs: number;
  private threshold: number;
  private maxImageDim: number;
  private envPolicies = loadPolicyEnv();

  constructor(apiKey: string) {
    this.client = new GoogleGenerativeAI(apiKey);
    this.modelName = process.env.INTERPRETER_MODEL || DEFAULT_MODEL;
    this.timeoutMs = envNumber('INTERPRETER_TIMEOUT_MS', DEFAULT_TIMEOUT_MS);
    this.threshold = envNumber('INTERPRETER_LOW_CONFIDENCE_THRESHOLD', DEFAULT_LOW_CONFIDENCE_THRESHOLD);
    this.maxImageDim = envNumber('INTERPRETER_MAX_IMAGE_DIM', DEFAULT_MAX_LLM_IMAGE_DIM);
    this.cache = makeVerdictCache({
      max: envNumber('INTERPRETER_CACHE_MAX', DEFAULT_CACHE_MAX),
      ttlMs: envNumber('INTERPRETER_CACHE_TTL_SEC', DEFAULT_CACHE_TTL_MS / 1000) * 1000,
    });
  }

  shouldRun(category: Category, detectorConfidence: number): boolean {
    const policy = resolveEffectivePolicy(category, this.envPolicies);
    return shouldRun(policy, detectorConfidence, this.threshold);
  }

  async interpret(input: InterpreterInput): Promise<InterpretationResult> {
    const cacheKey = computeCacheKey(input.record, input.proposedCategory, input.originalImagePng);
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const start = Date.now();
    let verdict: InterpretationResult;
    try {
      verdict = await this.callGemini(input);
    } catch (err: unknown) {
      const code = classifyError(err);
      emitLog(code, { error: String((err as Error)?.message ?? err) });
      verdict = FAIL_OPEN_VERDICT(input, code);
    }
    const duration = Date.now() - start;
    recordVerdict(
      verdict,
      {
        proposedCategory: input.proposedCategory,
        detectorConfidence: input.detectorConfidence,
        featureCount: input.record.features.length,
      },
      duration,
    );
    this.cache.set(cacheKey, verdict);
    return verdict;
  }

  private async callGemini(input: InterpreterInput): Promise<InterpretationResult> {
    // The Gemini SDK accepts a plain JSON-schema object for responseSchema;
    // its exported type name has shifted across SDK versions, so we cast to
    // unknown rather than couple to a specific type alias. The schema is
    // built per-category so detection-enabled categories (cartoon) ask
    // the LLM to find features and others get a thinner schema that
    // keeps latency bounded.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const schema = buildResponseSchema(input.proposedCategory) as any;
    const model = this.client.getGenerativeModel({
      model: this.modelName,
      systemInstruction: SYSTEM_INSTRUCTION,
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: schema,
      },
      safetySettings: [
        { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
      ],
    });

    const promptText = buildPromptText({
      record: input.record,
      proposedCategory: input.proposedCategory,
      detectorConfidence: input.detectorConfidence,
    });

    // Downsize the image before sending to Gemini. Reduces upload bytes
    // and Google-side preprocessing; doesn't affect the CV detector
    // which works off ingestImage's own resize.
    const resizedPng = await resizeForLlm(input.originalImagePng, { maxDim: this.maxImageDim });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const result = await model.generateContent({
        contents: [
          {
            role: 'user',
            parts: [
              { text: promptText },
              { inlineData: { mimeType: 'image/png', data: resizedPng.toString('base64') } },
            ],
          },
        ],
      });
      clearTimeout(timer);
      const text = result.response.text();
      const parsed = parseAndValidate(text);
      return {
        accepted: parsed.accepted,
        semanticCategory: parsed.semanticCategory,
        featureLabels: parsed.featureLabels,
        detectedFeatures: parsed.detectedFeatures,
        confidence: parsed.confidence,
        rationale: parsed.rationale,
        suggestedRedirect: parsed.suggestedRedirect,
        interpreterId: GEMINI_ID,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

interface ParsedResponse {
  accepted: boolean;
  semanticCategory: Category;
  featureLabels: Array<{ featureId: string; label: string; confidence: number }>;
  detectedFeatures: import('./types').DetectedFeature[];
  confidence: number;
  rationale: string;
  suggestedRedirect?: Category;
}

function parsePointArray(raw: unknown): import('./types').NormalizedPoint[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: import('./types').NormalizedPoint[] = [];
  for (const p of raw) {
    if (!p || typeof p !== 'object') continue;
    const po = p as Record<string, unknown>;
    const x = typeof po.x === 'number' ? po.x : NaN;
    const y = typeof po.y === 'number' ? po.y : NaN;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.push({
      x: Math.max(0, Math.min(1, x)),
      y: Math.max(0, Math.min(1, y)),
    });
  }
  return out.length > 0 ? out : undefined;
}

interface ParsedBBox {
  bbox: { x: number; y: number; width: number; height: number };
  confidence: number;
}

function parseBBoxItem(raw: unknown): ParsedBBox | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const bboxRaw = o.bbox;
  if (!bboxRaw || typeof bboxRaw !== 'object') return null;
  const b = bboxRaw as Record<string, unknown>;
  const x = typeof b.x === 'number' ? b.x : NaN;
  const y = typeof b.y === 'number' ? b.y : NaN;
  const width = typeof b.width === 'number' ? b.width : NaN;
  const height = typeof b.height === 'number' ? b.height : NaN;
  if (![x, y, width, height].every((v) => Number.isFinite(v))) return null;
  const cx = Math.max(0, Math.min(1, x));
  const cy = Math.max(0, Math.min(1, y));
  const cw = Math.max(0, Math.min(1 - cx, width));
  const ch = Math.max(0, Math.min(1 - cy, height));
  if (cw === 0 || ch === 0) return null;
  const confidence = typeof o.confidence === 'number' && Number.isFinite(o.confidence)
    ? Math.max(0, Math.min(1, o.confidence))
    : 0.5;
  return { bbox: { x: cx, y: cy, width: cw, height: ch }, confidence };
}

function parseSide(raw: unknown): 'left' | 'right' | undefined {
  return raw === 'left' || raw === 'right' ? raw : undefined;
}

/**
 * Flatten the per-kind bucket structure Gemini returns into the
 * DetectedFeature[] shape the merge step consumes. The bucket structure
 * is what makes the schema enforceable (per-kind item-level required
 * fields); the flat shape is what's easy to merge into FeatureRecord.
 */
function flattenDetectedBuckets(raw: unknown): import('./types').DetectedFeature[] {
  if (!raw || typeof raw !== 'object') return [];
  const o = raw as Record<string, unknown>;
  const out: import('./types').DetectedFeature[] = [];

  // eyes — bbox + polygon required
  for (const item of (Array.isArray(o.eyes) ? o.eyes : [])) {
    const base = parseBBoxItem(item);
    if (!base) continue;
    const it = item as Record<string, unknown>;
    const side = parseSide(it.side);
    if (!side) continue;
    const polygon = parsePointArray(it.polygon);
    if (!polygon || polygon.length < 3) continue;
    out.push({ kind: 'eye', side, bbox: base.bbox, polygon, confidence: base.confidence });
  }

  // eyebrows — bbox + polyline required
  for (const item of (Array.isArray(o.eyebrows) ? o.eyebrows : [])) {
    const base = parseBBoxItem(item);
    if (!base) continue;
    const it = item as Record<string, unknown>;
    const side = parseSide(it.side);
    if (!side) continue;
    const polyline = parsePointArray(it.polyline);
    if (!polyline || polyline.length < 2) continue;
    out.push({ kind: 'eyebrow', side, bbox: base.bbox, polyline, confidence: base.confidence });
  }

  // mouths — bbox + polyline required
  for (const item of (Array.isArray(o.mouths) ? o.mouths : [])) {
    const base = parseBBoxItem(item);
    if (!base) continue;
    const it = item as Record<string, unknown>;
    const polyline = parsePointArray(it.polyline);
    if (!polyline || polyline.length < 2) continue;
    out.push({ kind: 'mouth', bbox: base.bbox, polyline, confidence: base.confidence });
  }

  // pupils — bbox only
  for (const item of (Array.isArray(o.pupils) ? o.pupils : [])) {
    const base = parseBBoxItem(item);
    if (!base) continue;
    const it = item as Record<string, unknown>;
    const side = parseSide(it.side);
    if (!side) continue;
    out.push({ kind: 'pupil', side, bbox: base.bbox, confidence: base.confidence });
  }

  // faces — bbox only
  for (const item of (Array.isArray(o.faces) ? o.faces : [])) {
    const base = parseBBoxItem(item);
    if (!base) continue;
    out.push({ kind: 'face', bbox: base.bbox, confidence: base.confidence });
  }

  return out;
}


function parseAndValidate(text: string): ParsedResponse {
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new MalformedResponseError('JSON.parse failed');
  }
  if (!obj || typeof obj !== 'object') throw new MalformedResponseError('not an object');
  const o = obj as Record<string, unknown>;
  if (typeof o.accepted !== 'boolean') throw new MalformedResponseError('accepted missing');
  if (typeof o.semanticCategory !== 'string') throw new MalformedResponseError('semanticCategory missing');
  if (typeof o.confidence !== 'number') throw new MalformedResponseError('confidence missing');
  if (typeof o.rationale !== 'string') throw new MalformedResponseError('rationale missing');
  if (!Array.isArray(o.featureLabels)) throw new MalformedResponseError('featureLabels missing');
  // detectedFeatures is OPTIONAL and structured. For detection-enabled
  // categories Gemini returns it as an object with per-kind buckets
  // (eyes, eyebrows, mouths, pupils, faces). For others Gemini returns
  // an empty object. flattenDetectedBuckets handles both shapes plus
  // the legacy flat-array shape (if anything still emits it).
  const detectedFeatures = flattenDetectedBuckets(o.detectedFeatures);
  return {
    accepted: o.accepted,
    semanticCategory: o.semanticCategory,
    featureLabels: o.featureLabels as ParsedResponse['featureLabels'],
    detectedFeatures,
    confidence: o.confidence,
    rationale: o.rationale,
    suggestedRedirect: typeof o.suggestedRedirect === 'string' ? o.suggestedRedirect : undefined,
  };
}

class MalformedResponseError extends Error {
  readonly kind = 'malformed';
}

function classifyError(err: unknown): string {
  if (err instanceof MalformedResponseError) return 'interpreter.malformed-response';
  const msg = String((err as Error)?.message ?? err);
  if (/abort/i.test(msg)) return 'interpreter.network-error';
  // Word-boundary anchors prevent false matches like "rate" inside "generateContent".
  if (/\b429\b|\brate[\s-]?limit/i.test(msg)) return 'interpreter.rate-limited';
  if (/\b[45]\d{2}\b/.test(msg)) return 'interpreter.upstream-error';
  return 'interpreter.network-error';
}
