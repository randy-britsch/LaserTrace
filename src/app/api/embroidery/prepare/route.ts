import { NextRequest, NextResponse } from 'next/server';
import { analyzeEmbroideryImage } from '@/lib/embroidery/analyze';
import {
  adaptSvgToEmbroideryObjects,
  buildEmbroideryObjectsPreviewSvg,
} from '@/lib/embroidery/object-adapter';
import { prepareLogoObjects } from '@/lib/embroidery/logo-object-prep';
import { recoverReviewedLogoRegions } from '@/lib/embroidery/logo-review-recovery';
import { buildLogoPrepDebug } from '@/lib/embroidery/logo-prep-debug';
import { buildPatchPrepDebug } from '@/lib/embroidery/patch-prep-debug';
import {
  simplifyPatchColors,
  type PatchColorSimplificationOptions,
} from '@/lib/embroidery/patch-color-simplification';
import {
  regularizePatchContours,
  type PatchContourRegularizationOptions,
} from '@/lib/embroidery/patch-contour-regularization';
import { summarizeEmbroideryObjects } from '@/lib/embroidery/stitchability';
import type { EmbroideryPrepareResponse } from '@/lib/embroidery/object-model';
import type { EmbroideryObjectClassificationMode } from '@/lib/embroidery/object-classifier';
import type { EmbroideryPipelineRecommendation } from '@/lib/embroidery/types';

export const maxDuration = 20;

const MAX_BODY_SIZE = 10 * 1024 * 1024;

interface PrepareEmbroideryRequest {
  imageData?: unknown;
  svgContent?: unknown;
  hoopWidthMm?: unknown;
  hoopHeightMm?: unknown;
  includePreviewSvg?: unknown;
  patchSimplification?: unknown;
  patchRegularization?: unknown;
}

function sanitizeHoop(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(20, Math.min(400, value));
}

function toClassificationMode(
  recommendation: EmbroideryPipelineRecommendation,
): EmbroideryObjectClassificationMode {
  if (recommendation === 'logo-fill' || recommendation === 'lettering-graphics') return 'logo-fill';
  if (recommendation === 'line-running') return 'line-running';
  if (recommendation === 'patch-simplified') return 'patch-simplified';
  return 'generic';
}

function shouldIncludePatchPrep(
  recommendation: EmbroideryPipelineRecommendation,
  classificationMode: EmbroideryObjectClassificationMode,
  detectedType: string,
  isMostlyMonochrome: boolean,
): boolean {
  if (classificationMode === 'patch-simplified') return true;
  if (recommendation !== 'manual-review') return false;
  if (detectedType !== 'illustration' && detectedType !== 'photo') return false;
  if (isMostlyMonochrome) return false;
  return true;
}

function parsePatchSimplificationOptions(value: unknown): PatchColorSimplificationOptions {
  if (!value || typeof value !== 'object') {
    return { enabled: false };
  }

  const input = value as Record<string, unknown>;
  const maxColors = typeof input.maxColors === 'number' && Number.isFinite(input.maxColors)
    ? Math.max(5, Math.min(8, Math.round(input.maxColors)))
    : undefined;
  const minRegionAreaMm2 = typeof input.minRegionAreaMm2 === 'number' && Number.isFinite(input.minRegionAreaMm2)
    ? Math.max(0.6, Math.min(20, input.minRegionAreaMm2))
    : undefined;

  return {
    enabled: input.enabled === true,
    maxColors,
    minRegionAreaMm2,
    mergeTinyRegions: typeof input.mergeTinyRegions === 'boolean' ? input.mergeTinyRegions : undefined,
    smoothRegions: typeof input.smoothRegions === 'boolean' ? input.smoothRegions : undefined,
  };
}

function shouldRunPatchSimplification(patchPrepLikelyCauses: string[]): boolean {
  return patchPrepLikelyCauses.includes('too-many-colors')
    || patchPrepLikelyCauses.includes('gradient-or-high-color-complexity');
}

function parsePatchRegularizationOptions(value: unknown): PatchContourRegularizationOptions {
  if (!value || typeof value !== 'object') {
    return { enabled: false };
  }

  const input = value as Record<string, unknown>;
  const maxEndpointGapMm = typeof input.maxEndpointGapMm === 'number' && Number.isFinite(input.maxEndpointGapMm)
    ? Math.max(0.1, Math.min(20, input.maxEndpointGapMm))
    : undefined;
  const minClosedAreaMm2 = typeof input.minClosedAreaMm2 === 'number' && Number.isFinite(input.minClosedAreaMm2)
    ? Math.max(0.5, Math.min(200, input.minClosedAreaMm2))
    : undefined;
  const maxClosureAreaRatio = typeof input.maxClosureAreaRatio === 'number' && Number.isFinite(input.maxClosureAreaRatio)
    ? Math.max(0.05, Math.min(0.98, input.maxClosureAreaRatio))
    : undefined;
  const maxClosedRegionCount = typeof input.maxClosedRegionCount === 'number' && Number.isFinite(input.maxClosedRegionCount)
    ? Math.max(1, Math.min(500, Math.round(input.maxClosedRegionCount)))
    : undefined;

  return {
    enabled: input.enabled === true,
    maxEndpointGapMm,
    minClosedAreaMm2,
    maxClosureAreaRatio,
    maxClosedRegionCount,
  };
}

function shouldRunPatchRegularization(patchPrepLikelyCauses: string[]): boolean {
  return patchPrepLikelyCauses.includes('open-or-ambiguous-paths')
    || patchPrepLikelyCauses.includes('no-closed-regions');
}

export async function POST(request: NextRequest) {
  try {
    const contentLength = request.headers.get('content-length');
    if (contentLength && parseInt(contentLength, 10) > MAX_BODY_SIZE) {
      return NextResponse.json(
        { success: false, error: 'Image too large. Maximum size is 10 MB.' },
        { status: 413 },
      );
    }

    const body = await request.json() as PrepareEmbroideryRequest;
    if (typeof body.imageData !== 'string' || !body.imageData.trim()) {
      return NextResponse.json(
        { success: false, error: 'No image data provided.' },
        { status: 400 },
      );
    }

    if (typeof body.svgContent !== 'string' || !body.svgContent.trim()) {
      return NextResponse.json(
        { success: false, error: 'No SVG content provided.' },
        { status: 400 },
      );
    }

    const hoopWidthMm = sanitizeHoop(body.hoopWidthMm, 100);
    const hoopHeightMm = sanitizeHoop(body.hoopHeightMm, 100);

    const base64Data = body.imageData.replace(/^data:image\/\w+;base64,/, '');
    const imageBuffer = Buffer.from(base64Data, 'base64');

    const analysis = await analyzeEmbroideryImage(imageBuffer);
    const classificationMode = toClassificationMode(analysis.recommendedPipeline);
    const adaptedObjects = adaptSvgToEmbroideryObjects({
      svgContent: body.svgContent,
      hoopWidthMm,
      hoopHeightMm,
      mode: classificationMode,
      analysis,
    });
    const logoPrep = classificationMode === 'logo-fill'
      ? prepareLogoObjects(adaptedObjects)
      : null;
    const logoRecovery = classificationMode === 'logo-fill'
      ? recoverReviewedLogoRegions(logoPrep?.objects ?? adaptedObjects)
      : null;
    const preparedObjects = logoRecovery?.objects ?? logoPrep?.objects ?? adaptedObjects;
    const patchPrepEligible = shouldIncludePatchPrep(
      analysis.recommendedPipeline,
      classificationMode,
      analysis.detectedType,
      analysis.color.isMostlyMonochrome,
    );
    const patchSimplificationOptions = parsePatchSimplificationOptions(body.patchSimplification);
    const patchRegularizationOptions = parsePatchRegularizationOptions(body.patchRegularization);
    const baseSummary = summarizeEmbroideryObjects(preparedObjects, {
      mode: classificationMode,
    });
    const basePatchPrep = patchPrepEligible
      ? buildPatchPrepDebug(analysis, preparedObjects, baseSummary)
      : undefined;
    const patchSimplification = patchPrepEligible
      && patchSimplificationOptions.enabled
      && shouldRunPatchSimplification(basePatchPrep?.likelyCauses ?? [])
      ? simplifyPatchColors(preparedObjects, patchSimplificationOptions)
      : null;
    const regularizationInputObjects = patchSimplification?.objects ?? preparedObjects;
    const patchRegularization = patchPrepEligible
      && patchRegularizationOptions.enabled
      && shouldRunPatchRegularization(basePatchPrep?.likelyCauses ?? [])
      ? regularizePatchContours(regularizationInputObjects, patchRegularizationOptions)
      : null;
    const objects = patchRegularization?.objects ?? regularizationInputObjects;
    const summary = summarizeEmbroideryObjects(objects, {
      mode: classificationMode,
    });
    if (logoPrep?.warnings.length || logoRecovery?.warnings.length) {
      summary.warnings = [...new Set([
        ...(logoPrep?.warnings ?? []),
        ...(logoRecovery?.warnings ?? []),
        ...(patchSimplification?.warnings ?? []),
        ...summary.warnings,
      ])];
    }

    if (patchSimplification?.warnings.length) {
      summary.warnings = [...new Set([
        ...summary.warnings,
        ...patchSimplification.warnings,
      ])];
    }
    if (patchRegularization?.warnings.length) {
      summary.warnings = [...new Set([
        ...summary.warnings,
        ...patchRegularization.warnings,
      ])];
    }

    const response: EmbroideryPrepareResponse = {
      analysis,
      objects,
      summary,
      logoPrep: classificationMode === 'logo-fill'
        ? buildLogoPrepDebug(objects, logoPrep, logoRecovery)
        : undefined,
      patchPrep: patchPrepEligible
        ? buildPatchPrepDebug(analysis, objects, summary, patchSimplification, patchRegularization)
        : undefined,
      previewSvg: body.includePreviewSvg === false
        ? undefined
        : buildEmbroideryObjectsPreviewSvg(objects, hoopWidthMm, hoopHeightMm),
    };

    return NextResponse.json({
      success: true,
      ...response,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { success: false, error: `Embroidery prepare failed: ${message}` },
      { status: 500 },
    );
  }
}
