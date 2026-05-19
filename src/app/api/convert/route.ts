/**
 * POST /api/convert
 *
 * Accepts a base64-encoded image and conversion settings.
 * Returns an optimized SVG for laser engraving.
 */

import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import { analyzeAndEnhanceImage, preprocessImage, vectorize, optimizeSvg } from '@/lib/processing';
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

    // If traceType is 'canny', force edge detection on
    if (validatedSettings.traceType === 'canny') {
      validatedSettings.edgeDetection = true;
    }

    // Decode base64 image
    const base64Data = imageData.replace(/^data:image\/\w+;base64,/, '');
    const imageBuffer = Buffer.from(base64Data, 'base64');

    const startTime = Date.now();

    // Step 0: Apply text masks BEFORE upscaling so masked regions scale together
    let maskedBuffer: Buffer = imageBuffer;
    if (validatedSettings.textMasks && validatedSettings.textMasks.length > 0) {
      const meta = await sharp(imageBuffer).metadata();
      const imgW = meta.width ?? 0;
      const imgH = meta.height ?? 0;
      const composites: sharp.OverlayOptions[] = [];
      for (const mask of validatedSettings.textMasks) {
        const pad = mask.padding || 0;
        const x = Math.max(0, Math.round(mask.x - pad));
        const y = Math.max(0, Math.round(mask.y - pad));
        const w = Math.min(imgW - x, Math.round(mask.width + pad * 2));
        const h = Math.min(imgH - y, Math.round(mask.height + pad * 2));
        if (w <= 0 || h <= 0) continue;
        const whiteBlock = await sharp({
          create: { width: w, height: h, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
        }).png().toBuffer();
        composites.push({ input: whiteBlock, left: x, top: y });
      }
      if (composites.length > 0) {
        maskedBuffer = await sharp(imageBuffer).composite(composites).toBuffer();
      }
    }

    // Step 1: Analyze quality and upscale low-resolution sources when useful
    const { buffer: enhancedImage, quality } = await analyzeAndEnhanceImage(
      maskedBuffer,
      validatedSettings.traceType,
    );

    // Step 2: Preprocess
    const { buffer: preprocessed, width, height } = await preprocessImage(
      enhancedImage,
      validatedSettings,
    );

    // Step 3: Vectorize
    const { svg: rawSvg, pathCount, nodeCount } = await vectorize(
      preprocessed,
      width,
      height,
      validatedSettings,
    );

    // Step 4: Optimize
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
        quality,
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
  const validTraceTypes = ['brightness', 'brightness_multi', 'deep_relief', 'canny', 'quant_color', 'quant_mono'] as const;
  const traceType = validTraceTypes.includes(settings.traceType as typeof validTraceTypes[number])
    ? settings.traceType
    : 'brightness';

  return {
    threshold: clamp(settings.threshold ?? 128, 0, 255),
    thresholdMode: settings.thresholdMode === 'adaptive' ? 'adaptive' : 'binary',
    edgeDetection: Boolean(settings.edgeDetection),
    smoothing: clamp(settings.smoothing ?? 1, 0, 10),
    invert: Boolean(settings.invert),
    traceType,
    brightnessFloor: clamp(settings.brightnessFloor ?? 0, 0, 1),
    cannyHighThreshold: clamp(settings.cannyHighThreshold ?? 0.65, 0.1, 1),
    cannyLowThreshold: clamp(settings.cannyLowThreshold ?? 0.1, 0.01, 0.5),
    multiScanColors: clamp(settings.multiScanColors ?? 8, 2, 16),
    multiScanStack: Boolean(settings.multiScanStack ?? true),
    multiScanRemoveBackground: Boolean(settings.multiScanRemoveBackground),
    mode: settings.mode === 'fill' ? 'fill' : 'line',
    centerLine: Boolean(settings.centerLine),
    detailLevel: clamp(settings.detailLevel ?? 5, 0, 10),
    pathSimplification: clamp(settings.pathSimplification ?? 5, 0, 10),
    minFeatureSize: clamp(settings.minFeatureSize ?? 4, 0, 100),
    despeckle: clamp(settings.despeckle ?? 2, 0, 20),
    outputWidth: clamp(settings.outputWidth ?? 100, 1, 2000),
    outputHeight: clamp(settings.outputHeight ?? 100, 1, 2000),
    outputUnit: settings.outputUnit === 'in' ? 'in' : 'mm',
    dpi: clamp(settings.dpi ?? 96, 72, 600),
    engine: settings.engine === 'imagetracerjs' ? 'imagetracerjs' : 'potrace',
    deepReliefLayers: clamp(settings.deepReliefLayers ?? 4, 4, 12),
    textMasks: Array.isArray(settings.textMasks)
      ? settings.textMasks.map(m => ({
          x: Number(m.x) || 0,
          y: Number(m.y) || 0,
          width: Number(m.width) || 0,
          height: Number(m.height) || 0,
          padding: clamp(Number(m.padding) || 5, 0, 50),
        }))
      : undefined,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
