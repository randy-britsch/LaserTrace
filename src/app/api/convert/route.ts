/**
 * POST /api/convert
 *
 * Accepts a base64-encoded image and conversion settings.
 * Returns an optimized SVG for laser engraving.
 */

import { NextRequest, NextResponse } from 'next/server';
import { preprocessImage, vectorize, optimizeSvg } from '@/lib/processing';
import type { ConversionSettings } from '@/lib/types';

export const maxDuration = 30; // Allow up to 30s for large images

// Limit request body size (10 MB)
const MAX_BODY_SIZE = 10 * 1024 * 1024;

export async function POST(request: NextRequest) {
  try {
    const contentLength = request.headers.get('content-length');
    if (contentLength && parseInt(contentLength) > MAX_BODY_SIZE) {
      return NextResponse.json(
        { success: false, error: 'Image too large. Maximum size is 10 MB.' },
        { status: 413 },
      );
    }

    const body = await request.json();
    const { imageData, settings } = body as {
      imageData: string;
      settings: ConversionSettings;
    };

    if (!imageData) {
      return NextResponse.json(
        { success: false, error: 'No image data provided' },
        { status: 400 },
      );
    }

    // Validate settings ranges
    const validatedSettings = validateSettings(settings);

    // Decode base64 image
    const base64Data = imageData.replace(/^data:image\/\w+;base64,/, '');
    const imageBuffer = Buffer.from(base64Data, 'base64');

    const startTime = Date.now();

    // Step 1: Preprocess
    const { buffer: preprocessed, width, height } = await preprocessImage(
      imageBuffer,
      validatedSettings,
    );

    // Step 2: Vectorize
    const { svg: rawSvg, pathCount, nodeCount } = await vectorize(
      preprocessed,
      width,
      height,
      validatedSettings,
    );

    // Step 3: Optimize
    const optimizedSvg = optimizeSvg(rawSvg, width, height, validatedSettings);

    const processingTimeMs = Date.now() - startTime;

    return NextResponse.json({
      success: true,
      result: {
        svg: optimizedSvg,
        pathCount,
        nodeCount,
        width,
        height,
        processingTimeMs,
      },
    });
  } catch (error) {
    console.error('Conversion error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { success: false, error: `Conversion failed: ${message}` },
      { status: 500 },
    );
  }
}

function validateSettings(settings: ConversionSettings): ConversionSettings {
  return {
    threshold: clamp(settings.threshold ?? 128, 0, 255),
    thresholdMode: settings.thresholdMode === 'adaptive' ? 'adaptive' : 'binary',
    edgeDetection: Boolean(settings.edgeDetection),
    smoothing: clamp(settings.smoothing ?? 1, 0, 10),
    invert: Boolean(settings.invert),
    mode: settings.mode === 'fill' ? 'fill' : 'line',
    detailLevel: clamp(settings.detailLevel ?? 5, 0, 10),
    pathSimplification: clamp(settings.pathSimplification ?? 5, 0, 10),
    minFeatureSize: clamp(settings.minFeatureSize ?? 4, 0, 100),
    outputWidth: clamp(settings.outputWidth ?? 100, 1, 2000),
    outputHeight: clamp(settings.outputHeight ?? 100, 1, 2000),
    dpi: clamp(settings.dpi ?? 96, 72, 600),
    engine: settings.engine === 'imagetracerjs' ? 'imagetracerjs' : 'potrace',
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
