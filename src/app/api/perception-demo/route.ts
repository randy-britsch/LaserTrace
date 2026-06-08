/**
 * Perception-demo API route. Accepts a single image upload, runs the
 * full perception → bridge pipeline, and returns the LayeredSVG + the
 * interpreter verdict for the demo page to render.
 *
 * Isolated from the existing /api/color-trace route — that route has
 * substantial uncommitted work and is not the right place to demo this.
 * When integration into the main flow is ready, the pattern shown here
 * (parse multipart → runPerception → buildLayeredSvg → respond JSON)
 * can be copied directly.
 */

import { NextResponse } from 'next/server';
import {
  runPerception,
  buildLayeredSvg,
  installBuiltInBuilders,
  type LayeredSVG,
  type InterpretationResult,
  type ClassificationCandidate,
  type CategoryOverride,
} from '@/lib/perception';

export const runtime = 'nodejs';

export interface PerceptionDemoResponse {
  layered: LayeredSVG;
  interpretation: InterpretationResult;
  candidates: Array<Pick<ClassificationCandidate, 'category' | 'confidence' | 'score' | 'featureCount'>>;
  finalCategory: string;
  /** Echoed back when the caller forced a specific category. `null` for auto-classify. */
  forcedCategory: string | null;
  durationMs: number;
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

/**
 * Built-in categories the demo route accepts as a forced override. `auto`
 * (or omitted) routes through the auto-classifier. Any other value is rejected
 * with HTTP 400 — open `Category` strings are still permitted at the pipeline
 * layer but exposing them to anonymous form posts is YAGNI.
 */
const ALLOWED_FORCE_CATEGORIES: ReadonlySet<string> = new Set([
  'cartoon',
  'architecture',
  'botanical',
  'figure',
  'logo',
  'unknown',
]);

export async function POST(request: Request): Promise<Response> {
  const start = Date.now();
  try {
    const form = await request.formData();
    const file = form.get('image');
    if (!(file instanceof Blob)) {
      return NextResponse.json({ error: 'expected "image" multipart field' }, { status: 400 });
    }
    if (file.size === 0) {
      return NextResponse.json({ error: 'empty file' }, { status: 400 });
    }
    if (file.size > MAX_IMAGE_BYTES) {
      return NextResponse.json(
        { error: `image too large (max ${MAX_IMAGE_BYTES} bytes)` },
        { status: 413 },
      );
    }
    if (file.type && !ALLOWED_MIME.has(file.type)) {
      return NextResponse.json(
        { error: `unsupported content type: ${file.type}` },
        { status: 415 },
      );
    }

    const hoopWidthMm = clampNumber(form.get('hoopWidthMm'), 50, 300, 100);
    const hoopHeightMm = clampNumber(form.get('hoopHeightMm'), 50, 300, 100);

    // Optional `category` form field: when set to one of the built-in
    // categories, bypass the auto-classifier with a force override. `auto`
    // (or omitted) preserves the previous behaviour. Anything else → 400.
    const rawCategory = form.get('category');
    let override: CategoryOverride | undefined;
    let forcedCategory: string | null = null;
    if (typeof rawCategory === 'string' && rawCategory.length > 0 && rawCategory !== 'auto') {
      if (!ALLOWED_FORCE_CATEGORIES.has(rawCategory)) {
        return NextResponse.json(
          {
            error: `unsupported category: ${rawCategory}. Allowed: ${[...ALLOWED_FORCE_CATEGORIES].join(', ')}, auto`,
          },
          { status: 400 },
        );
      }
      override = { kind: 'force', category: rawCategory };
      forcedCategory = rawCategory;
    }

    const buf = Buffer.from(await file.arrayBuffer());
    installBuiltInBuilders();
    const perception = await runPerception({ imageBytes: buf, override });
    const layered = await buildLayeredSvg(
      perception,
      { widthMm: hoopWidthMm, heightMm: hoopHeightMm },
      buf,
    );

    const body: PerceptionDemoResponse = {
      layered,
      interpretation: perception.interpretation,
      candidates: perception.candidates.map((c) => ({
        category: c.category,
        confidence: c.confidence,
        score: c.score,
        featureCount: c.featureCount,
      })),
      finalCategory: perception.featureRecord.category,
      forcedCategory,
      durationMs: Date.now() - start,
    };
    return NextResponse.json(body);
  } catch (err) {
    return NextResponse.json(
      { error: String((err as Error)?.message ?? err) },
      { status: 500 },
    );
  }
}

function clampNumber(raw: FormDataEntryValue | null, min: number, max: number, fallback: number): number {
  if (typeof raw !== 'string') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}
