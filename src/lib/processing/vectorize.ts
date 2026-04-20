/**
 * Vectorization Module
 *
 * Converts preprocessed bitmap images into SVG vector paths.
 *
 * Supports two engines:
 * - potrace: High-quality Bézier curve tracing (preferred for laser)
 * - imagetracerjs: JavaScript-native alternative
 *
 * Designed to be modular – additional engines (e.g., Inkscape CLI)
 * can be added by implementing the same interface.
 */

import type { ConversionSettings, VectorizationResult } from '../types';

/**
 * Trace a preprocessed bitmap into SVG paths.
 */
export async function vectorize(
  imageBuffer: Buffer,
  width: number,
  height: number,
  settings: ConversionSettings,
): Promise<VectorizationResult> {
  if (settings.engine === 'imagetracerjs') {
    return vectorizeWithImagetracer(imageBuffer, settings);
  }
  return vectorizeWithPotrace(imageBuffer, width, height, settings);
}

// ─── Potrace Engine ─────────────────────────────────────────────────────────

async function vectorizeWithPotrace(
  imageBuffer: Buffer,
  width: number,
  height: number,
  settings: ConversionSettings,
): Promise<VectorizationResult> {
  // potrace is a CJS module with callback API
  const potrace = await import('potrace');

  // Map user-friendly settings to Potrace params
  // turdSize: suppress speckles of up to this size (detail control)
  const turdSize = Math.max(1, Math.round((10 - settings.detailLevel) * 3));
  // alphaMax: corner threshold (path simplification)
  const alphaMax = 0.5 + (settings.pathSimplification / 10) * 0.8;
  // optTolerance: curve optimization tolerance
  const optTolerance = 0.1 + (settings.pathSimplification / 10) * 0.5;

  const params = {
    turdSize,
    alphaMax,
    optTolerance,
    threshold: settings.threshold,
    color: '#000000',
    background: 'transparent',
    turnPolicy: 'minority' as const,
  };

  return new Promise((resolve, reject) => {
    if (settings.mode === 'fill') {
      potrace.trace(imageBuffer, params, (err: Error | null, svg: string) => {
        if (err) return reject(err);
        const result = processSvgOutput(svg, width, height, settings, false);
        resolve(result);
      });
    } else {
      potrace.posterize(imageBuffer, { ...params, steps: 2 }, (err: Error | null, svg: string) => {
        if (err) {
          // Fall back to trace if posterize fails
          potrace.trace(imageBuffer, params, (err2: Error | null, svg2: string) => {
            if (err2) return reject(err2);
            const result = processSvgOutput(svg2, width, height, settings, true);
            resolve(result);
          });
          return;
        }
        const result = processSvgOutput(svg, width, height, settings, true);
        resolve(result);
      });
    }
  });
}

// ─── Imagetracerjs Engine ───────────────────────────────────────────────────

async function vectorizeWithImagetracer(
  imageBuffer: Buffer,
  settings: ConversionSettings,
): Promise<VectorizationResult> {
  const ImageTracer = (await import('imagetracerjs')).default || (await import('imagetracerjs'));

  // Convert PNG buffer to ImageData-like format
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(imageBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const imageData = {
    width: info.width,
    height: info.height,
    data: new Uint8ClampedArray(data),
  };

  // Map settings to imagetracerjs options
  const options = {
    ltres: 0.5 + (settings.pathSimplification / 10) * 2,       // line threshold
    qtres: 0.5 + (settings.pathSimplification / 10) * 2,       // quadratic threshold
    pathomit: settings.minFeatureSize,                           // min path size
    colorsampling: 0,                                            // disabled – we're already B&W
    numberofcolors: 2,
    strokewidth: settings.mode === 'line' ? 1 : 0,
    scale: 1,
    blurradius: 0,                                               // already preprocessed
  };

  const svgString: string = ImageTracer.imagedataToSVG(imageData, options);

  return processSvgOutput(svgString, info.width, info.height, settings, settings.mode === 'line');
}

// ─── SVG Post-Processing ────────────────────────────────────────────────────

function processSvgOutput(
  svg: string,
  width: number,
  height: number,
  settings: ConversionSettings,
  strokeMode: boolean,
): VectorizationResult {
  // Count paths and nodes
  const pathMatches = svg.match(/<path[^>]*d="([^"]*)"/g) || [];
  const pathCount = pathMatches.length;

  let nodeCount = 0;
  for (const path of pathMatches) {
    const dMatch = path.match(/d="([^"]*)"/);
    if (dMatch) {
      // Count path commands (M, L, C, Q, Z, etc.)
      const commands = dMatch[1].match(/[MLCQZAHVST]/gi);
      nodeCount += commands ? commands.length : 0;
    }
  }

  // Filter out tiny paths if minFeatureSize > 0
  let processedSvg = svg;
  if (settings.minFeatureSize > 1) {
    processedSvg = filterSmallPaths(processedSvg, settings.minFeatureSize);
  }

  // Convert fill mode to stroke mode if requested
  if (strokeMode) {
    processedSvg = convertToStrokeMode(processedSvg);
  }

  return { svg: processedSvg, pathCount, nodeCount };
}

function filterSmallPaths(svg: string, minSize: number): string {
  // Remove paths with very short d attributes (tiny features)
  return svg.replace(/<path[^>]*d="([^"]*)"[^>]*\/?\s*>/g, (match, d) => {
    const commands = d.match(/[MLCQZ]/gi);
    // If the path has very few commands, it's likely tiny
    if (commands && commands.length <= Math.max(2, Math.floor(minSize / 2))) {
      return '';
    }
    return match;
  });
}

function convertToStrokeMode(svg: string): string {
  // Replace fill with stroke for laser-compatible output
  return svg
    .replace(/fill="[^"]*"/g, 'fill="none"')
    .replace(/(<path[^>]*)(\/?\s*>)/g, (match, before, after) => {
      if (!before.includes('stroke=')) {
        return `${before} stroke="#000000" stroke-width="0.5"${after}`;
      }
      return match;
    });
}
