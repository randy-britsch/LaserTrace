/**
 * POST /api/convert
 *
 * Accepts a base64-encoded image and conversion settings.
 * Returns an optimized SVG for laser engraving.
 */

import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import { analyzeAndEnhanceImage, preprocessImage, vectorize, optimizeSvg } from '@/lib/processing';
import { dominantLineColor } from '@/lib/processing/line-color';
import { EMBROIDERY_FILL_MODE, EMBROIDERY_SVG_ATTR } from '@/lib/embroidery-svg-contract';
import type { ConversionSettings } from '@/lib/types';
import type { ConversionWorkProgress } from '@/lib/processing/conversion-progress';

export const maxDuration = 300;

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

    const body = await request.json() as {
      imageData: string;
      settings: ConversionSettings;
    };
    if (!body.imageData) {
      return NextResponse.json(
        { success: false, error: 'No image data provided' },
        { status: 400 },
      );
    }

    if (request.headers.get('accept')?.includes('application/x-ndjson')) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const send = (event: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
          try {
            const result = await convertImage(body, progress => send({ type: 'progress', progress }));
            send({ type: 'result', success: true, result });
          } catch (error) {
            console.error('Conversion error:', error);
            const message = error instanceof Error ? error.message : 'Unknown error';
            send({ type: 'error', error: `Conversion failed: ${message}` });
          } finally {
            controller.close();
          }
        },
      });
      return new Response(stream, {
        headers: {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'X-Accel-Buffering': 'no',
        },
      });
    }
    return NextResponse.json({ success: true, result: await convertImage(body) });
  } catch (error) {
    console.error('Conversion error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { success: false, error: `Conversion failed: ${message}` },
      { status: 500 },
    );
  }
}

async function convertImage(
  body: { imageData: string; settings: ConversionSettings },
  onProgress?: (progress: ConversionWorkProgress) => void,
) {
    const { imageData, settings } = body;
    const report = (stage: ConversionWorkProgress['stage'], completed: number, total: number, detail: string) => {
      const before = { prepare: 0, analyze: 1, preprocess: 2, vectorize: 3, optimize: 10 }[stage];
      const weight = stage === 'vectorize' ? 7 : 1;
      onProgress?.({ stage, completed, total, detail, overallCompleted: before + weight * completed / Math.max(1, total), overallTotal: 11 });
    };
    report('prepare', 0, 1, 'Preparing image');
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
    report('prepare', 1, 1, 'Image prepared');
    report('analyze', 0, 1, 'Analyzing image');

    // Step 1: Analyze quality and upscale low-resolution sources when useful
    const { buffer: enhancedImage, quality } = await analyzeAndEnhanceImage(
      maskedBuffer,
      validatedSettings.traceType,
    );
    report('analyze', 1, 1, 'Image analyzed');
    report('preprocess', 0, 1, 'Preprocessing pixels');

    // Step 2: Preprocess
    const { buffer: preprocessed, width, height } = await preprocessImage(
      enhancedImage,
      validatedSettings,
    );
    report('preprocess', 1, 1, 'Pixels preprocessed');
    report('vectorize', 0, 1, 'Tracing centerlines');

    // Step 3: Vectorize
    const { svg: rawSvg, pathCount, nodeCount } = await vectorize(
      preprocessed,
      width,
      height,
      validatedSettings,
      onProgress ? progress => onProgress({
        ...progress,
        overallCompleted: 3 + (progress.workCompleted ?? 0),
        overallTotal: 11,
      }) : undefined,
    );
    report('vectorize', 1, 1, 'Centerlines traced');
    report('optimize', 0, 1, 'Optimizing traced paths');
    const inkColor = validatedSettings.centerLine ? await dominantLineColor(maskedBuffer) : null;
    const coloredSvg = inkColor ? rawSvg.replaceAll('stroke="#000000"', `stroke="${inkColor}"`) : rawSvg;

    // Step 4: Optimize
    let optimizedSvg = optimizeSvg(coloredSvg, width, height, validatedSettings);
    if (validatedSettings.lineArtFillOverlays) {
      optimizedSvg = await appendLineArtFillOverlays(optimizedSvg, maskedBuffer, width, height);
    }
    report('optimize', 1, 1, 'Trace complete');

    const processingTimeMs = Date.now() - startTime;

    return {
        svg: optimizedSvg,
        pathCount,
        nodeCount,
        width,
        height,
        processingTimeMs,
        quality,
    };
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
    preserveCenterlineBranches: Boolean(settings.preserveCenterlineBranches),
    detailLevel: clamp(settings.detailLevel ?? 5, 0, 10),
    pathSimplification: clamp(settings.pathSimplification ?? 5, 0, 10),
    minFeatureSize: clamp(settings.minFeatureSize ?? 4, 0, 100),
    despeckle: clamp(settings.despeckle ?? 2, 0, 20),
    lineArtFillOverlays: Boolean(settings.lineArtFillOverlays),
    lineArtStrictOutline: Boolean(settings.lineArtStrictOutline),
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

async function appendLineArtFillOverlays(
  svg: string,
  imageBuffer: Buffer,
  width: number,
  height: number,
): Promise<string> {
  const overlayMask = await buildLineArtOverlayMaskFromSource(imageBuffer, width, height);
  if (!overlayMask) return svg;

  const png = await sharp(overlayMask, { raw: { width, height, channels: 1 } }).png().toBuffer();
  const potrace = await import('potrace');
  const overlaySvg = await new Promise<string>((resolve, reject) => {
    potrace.trace(png, {
      turdSize: 2,
      alphaMax: 0.7,
      optTolerance: 0.12,
      threshold: 128,
      color: '#000000',
      background: 'transparent',
      turnPolicy: 'minority' as const,
    }, (err: Error | null, tracedSvg: string) => {
      if (err) reject(err);
      else resolve(tracedSvg);
    });
  });

  const overlayPaths = [...overlaySvg.matchAll(/<path\b[^>]*>/gi)].flatMap(match => {
    const d = match[0].match(/\bd="([^"]*)"/i)?.[1];
    if (!d) return [];
    return splitSvgSubpaths(d).map((subpath, index) => {
      const closedSubpath = /[zZ]\s*$/.test(subpath) ? subpath : `${subpath} Z`;
      return `  <path id="line-art-fill-overlay-${index + 1}" fill="#000000" stroke="none" fill-rule="evenodd" ${EMBROIDERY_SVG_ATTR.fillMode}="${EMBROIDERY_FILL_MODE.solid}" ${EMBROIDERY_SVG_ATTR.lineArtFillOverlay}="true" d="${closedSubpath}"/>`;
    });
  });

  if (overlayPaths.length === 0) return svg;
  return svg.replace(/\s*<\/svg>\s*$/i, `\n${overlayPaths.join('\n')}\n</svg>`);
}

function splitSvgSubpaths(d: string): string[] {
  return d.split(/(?=M)/g).map(part => part.trim()).filter(Boolean);
}

async function buildLineArtOverlayMaskFromSource(
  imageBuffer: Buffer,
  width: number,
  height: number,
): Promise<Buffer | null> {
  const { data } = await sharp(imageBuffer)
    .resize(width, height, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const foreground = new Uint8Array(width * height);
  for (let i = 0; i < foreground.length; i++) {
    const r = data[i * 3];
    const g = data[i * 3 + 1];
    const b = data[i * 3 + 2];
    const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
    if (luminance < 70) foreground[i] = 1;
  }

  const visited = new Uint8Array(foreground.length);
  const overlay = Buffer.alloc(width * height, 255);
  const components: Array<{ pixels: number[]; count: number; width: number; height: number; fillRatio: number }> = [];
  const neighbors = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

  for (let i = 0; i < foreground.length; i++) {
    if (!foreground[i] || visited[i]) continue;
    const stack = [i];
    const pixels: number[] = [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    visited[i] = 1;

    while (stack.length > 0) {
      const current = stack.pop() as number;
      pixels.push(current);
      const x = current % width;
      const y = (current - x) / width;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);

      for (const [dx, dy] of neighbors) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const next = ny * width + nx;
        if (!foreground[next] || visited[next]) continue;
        visited[next] = 1;
        stack.push(next);
      }
    }

    const componentWidth = maxX - minX + 1;
    const componentHeight = maxY - minY + 1;
    components.push({
      pixels,
      count: pixels.length,
      width: componentWidth,
      height: componentHeight,
      fillRatio: pixels.length / Math.max(1, componentWidth * componentHeight),
    });
  }

  const largest = Math.max(0, ...components.map(component => component.count));
  const maxOverlayPixels = Math.max(80, Math.round(width * height * 0.0045));
  const maxOverlayDimension = Math.max(18, Math.round(Math.max(width, height) * 0.16));
  let hasOverlay = false;

  for (const component of components) {
    const minDimension = Math.min(component.width, component.height);
    const maxDimension = Math.max(component.width, component.height);
    const aspectRatio = maxDimension / Math.max(1, minDimension);
    const isMainLinework = component.count === largest && component.count > width * height * 0.02;
    const isCompactFilledDetail = !isMainLinework
      && component.count >= 80
      && component.count <= maxOverlayPixels
      && maxDimension <= maxOverlayDimension
      && minDimension >= 8
      && component.fillRatio >= 0.55
      && aspectRatio >= 1.5;
    if (!isCompactFilledDetail) continue;
    hasOverlay = true;
    for (const index of component.pixels) {
      overlay[index] = 0;
    }
  }

  return hasOverlay ? overlay : null;
}
