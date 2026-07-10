import { NextRequest, NextResponse } from 'next/server';
import { createStitchPlan } from '@/lib/embroidery/plan-stitches';
import { buildStitchPlanPreviewSvg } from '@/lib/embroidery/stitch-plan-preview';
import { prepareLogoObjects } from '@/lib/embroidery/logo-object-prep';
import { recoverReviewedLogoRegions } from '@/lib/embroidery/logo-review-recovery';
import {
  classifyEmbroideryObject,
  type EmbroideryObjectClassificationMode,
} from '@/lib/embroidery/object-classifier';
import type {
  EmbroideryDigitizeRequest,
  EmbroideryDigitizeResponse,
} from '@/lib/embroidery/stitch-plan';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

export const maxDuration = 20;

const MAX_BODY_SIZE = 10 * 1024 * 1024;

function sanitizeDimension(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.max(1, Math.min(400, value));
}

function sanitizeTrimDistance(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.min(200, value));
}

function sanitizeClassificationMode(value: unknown): EmbroideryObjectClassificationMode | undefined {
  if (value === 'generic' || value === 'logo-fill' || value === 'line-running' || value === 'patch-simplified') {
    return value;
  }
  return undefined;
}

function isEmbroideryObject(value: unknown): value is EmbroideryObject {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Partial<EmbroideryObject>;
  return (
    typeof obj.id === 'string'
    && typeof obj.role === 'string'
    && !!obj.source
    && !!obj.color
    && !!obj.geometry
    && !!obj.geometry.bounds
  );
}

export async function POST(request: NextRequest) {
  try {
    const contentLength = request.headers.get('content-length');
    if (contentLength && parseInt(contentLength, 10) > MAX_BODY_SIZE) {
      return NextResponse.json(
        { success: false, error: 'Payload too large. Maximum size is 10 MB.' },
        { status: 413 },
      );
    }

    const body = await request.json() as EmbroideryDigitizeRequest;
    if (!Array.isArray(body.objects)) {
      return NextResponse.json(
        { success: false, error: 'objects must be an array.' },
        { status: 400 },
      );
    }

    if (!body.objects.every((item) => isEmbroideryObject(item))) {
      return NextResponse.json(
        { success: false, error: 'objects array contains invalid entries.' },
        { status: 400 },
      );
    }

    const options = {
      widthMm: sanitizeDimension(body.options?.widthMm),
      heightMm: sanitizeDimension(body.options?.heightMm),
      trimDistanceMm: sanitizeTrimDistance(body.options?.trimDistanceMm),
      groupByColor: body.options?.groupByColor !== false,
      classificationMode: sanitizeClassificationMode(body.options?.classificationMode),
    };

    const classifiedObjects = options.classificationMode
      ? body.objects.map((object) => classifyEmbroideryObject(object, { mode: options.classificationMode }))
      : body.objects;
    const logoPrep = options.classificationMode === 'logo-fill'
      ? prepareLogoObjects(classifiedObjects)
      : null;
    const logoRecovery = options.classificationMode === 'logo-fill'
      ? recoverReviewedLogoRegions(logoPrep?.objects ?? classifiedObjects)
      : null;
    const logoPreparedObjects = logoRecovery?.objects ?? logoPrep?.objects ?? classifiedObjects;

    const plan = createStitchPlan(logoPreparedObjects, options);
    const response: EmbroideryDigitizeResponse = {
      plan,
      previewSvg: buildStitchPlanPreviewSvg(plan),
    };

    return NextResponse.json({
      success: true,
      ...response,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { success: false, error: `Embroidery digitize failed: ${message}` },
      { status: 500 },
    );
  }
}
