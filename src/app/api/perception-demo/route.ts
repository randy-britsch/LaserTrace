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
} from '@/lib/perception';

export const runtime = 'nodejs';

export interface PerceptionDemoResponse {
  layered: LayeredSVG;
  interpretation: InterpretationResult;
  candidates: Array<Pick<ClassificationCandidate, 'category' | 'confidence' | 'score' | 'featureCount'>>;
  finalCategory: string;
  durationMs: number;
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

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

    const buf = Buffer.from(await file.arrayBuffer());
    installBuiltInBuilders();
    const perception = await runPerception({ imageBytes: buf });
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
