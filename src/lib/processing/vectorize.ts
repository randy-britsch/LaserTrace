/**
 * Vectorization Module
 *
 * Converts preprocessed bitmap images into SVG vector paths.
 *
 * Supports two engines:
 * - potrace: High-quality Bézier curve tracing (preferred for laser)
 * - imagetracerjs: JavaScript-native alternative
 *
 * Inkscape-inspired features:
 * - Multi-scan brightness tracing (grayscale engraving via stacked layers)
 * - Centerline tracing support
 * - Duplicate path point detection
 * - Brightness floor filtering
 *
 * Designed to be modular – additional engines (e.g., Inkscape CLI)
 * can be added by implementing the same interface.
 */

import type { ConversionSettings, VectorizationResult, TraceLayer } from '../types';
import { generateDeepReliefLayers } from '../types';
import { filterBrightness, applyGaussian5x5 } from './preprocess';

/**
 * Trace a preprocessed bitmap into SVG paths.
 * Supports single-pass and multi-scan (Inkscape brightness_multi) modes.
 */
export async function vectorize(
  imageBuffer: Buffer,
  width: number,
  height: number,
  settings: ConversionSettings,
): Promise<VectorizationResult> {
  // Multi-scan brightness tracing (Inkscape pattern)
  if (settings.traceType === 'brightness_multi') {
    return vectorizeMultiScan(imageBuffer, width, height, settings);
  }

  // Deep relief 4-layer tracing (Atomm pattern)
  if (settings.traceType === 'deep_relief') {
    return vectorizeDeepRelief(imageBuffer, width, height, settings);
  }

  if (settings.engine === 'imagetracerjs') {
    return vectorizeWithImagetracer(imageBuffer, settings);
  }
  return vectorizeWithPotrace(imageBuffer, width, height, settings);
}

// ─── Multi-Scan Brightness Tracing (Inkscape traceBrightnessMulti) ──────────

/**
 * Perform multiple brightness-threshold passes over the image,
 * generating stacked layers at different gray levels.
 *
 * Mirrors Inkscape's traceBrightnessMulti():
 * - Sweeps brightness threshold from low (0.2) to high (0.9)
 * - Each pass traces at a different threshold
 * - Results can be stacked (each layer includes all darker layers)
 * - Optionally removes the background (bottom) layer
 */
async function vectorizeMultiScan(
  imageBuffer: Buffer,
  width: number,
  height: number,
  settings: ConversionSettings,
): Promise<VectorizationResult> {
  const sharp = (await import('sharp')).default;
  const nrColors = Math.max(2, Math.min(16, settings.multiScanColors));
  const low = 0.2;
  const high = 0.9;
  const delta = (high - low) / nrColors;

  // Get raw grayscale pixels for brightness filtering
  const { data: rawData } = await sharp(imageBuffer)
    .grayscale()
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Apply Inkscape's 5x5 Gaussian pre-smoothing
  const smoothedPixels = applyGaussian5x5(new Uint8Array(rawData), width, height);

  const layers: TraceLayer[] = [];
  let brightnessFloor = 0.0;

  for (let i = 0; i < nrColors; i++) {
    const brightnessThreshold = low + delta * i;

    // Filter pixels at current brightness level
    const filteredPixels = filterBrightness(
      smoothedPixels, width, height,
      brightnessThreshold, brightnessFloor,
    );

    // Rebuild PNG from filtered pixels
    const filteredBuffer = await sharp(Buffer.from(filteredPixels), {
      raw: { width, height, channels: 1 },
    }).png().toBuffer();

    // Trace this brightness layer
    const layerResult = await vectorizeWithPotrace(filteredBuffer, width, height, {
      ...settings,
      traceType: 'brightness', // single-pass for each layer
    });

    if (layerResult.pathCount > 0) {
      // Compute gray value for this layer's style
      const grayVal = Math.round(brightnessThreshold * 256);
      const hex = grayVal.toString(16).padStart(2, '0');
      const style = `fill:#${hex}${hex}${hex}`;

      layers.push({
        style,
        svg: layerResult.svg,
        pathCount: layerResult.pathCount,
        nodeCount: layerResult.nodeCount,
      });
    }

    // Advance floor if not stacking (Inkscape pattern)
    if (!settings.multiScanStack) {
      brightnessFloor = brightnessThreshold;
    }
  }

  // Remove background layer if requested (Inkscape pattern)
  if (layers.length > 1 && settings.multiScanRemoveBackground) {
    layers.pop();
  }

  // Combine layers into a single SVG
  const totalPathCount = layers.reduce((s, l) => s + l.pathCount, 0);
  const totalNodeCount = layers.reduce((s, l) => s + l.nodeCount, 0);

  const combinedSvg = buildMultiLayerSvg(layers, width, height);

  return {
    svg: combinedSvg,
    pathCount: totalPathCount,
    nodeCount: totalNodeCount,
    layers,
  };
}

function buildMultiLayerSvg(layers: TraceLayer[], width: number, height: number): string {
  // Reverse layer order: widest/lightest on bottom, narrowest/darkest on top
  // This creates proper grayscale stacking for laser engraving
  const reversed = [...layers].reverse();
  const layerGroups = reversed.map((layer, i) => {
    // Extract paths from the layer's SVG
    const paths = layer.svg.match(/<path[^>]*\/?\s*>/g) || [];
    const fillColor = layer.style.replace('fill:', '');
    const styledPaths = paths.map(p => {
      // Potrace puts fill on <g>, not <path> — add fill if missing
      if (p.includes('fill=')) {
        return p.replace(/fill="[^"]*"/, `fill="${fillColor}"`);
      }
      return p.replace('<path', `<path fill="${fillColor}"`);
    });
    return `  <g id="layer-${i}" opacity="1">\n${styledPaths.join('\n')}\n  </g>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg"
     width="${width}" height="${height}"
     viewBox="0 0 ${width} ${height}">
${layerGroups.join('\n')}
</svg>`;
}

// ─── Deep Relief 4-Layer Tracing (Atomm Pattern) ────────────────────────────

/**
 * Create 4 distinct layers, each traced at a different brightness threshold.
 * Layer 1 uses a high threshold (traces most area), layer 4 uses a low
 * threshold (traces only the darkest pixels). When stacked, the darkest
 * areas accumulate all 4 passes, creating 3D depth.
 *
 * Based on the Atomm deep relief technique:
 * - Layer 1 (Blue): threshold 245 — lightest pass, widest area
 * - Layer 2 (Red):  threshold 130 — mid tones
 * - Layer 3 (Green): threshold 65  — dark areas only
 * - Layer 4 (Purple): threshold 25  — darkest, deepest cut
 */
async function vectorizeDeepRelief(
  imageBuffer: Buffer,
  width: number,
  height: number,
  settings: ConversionSettings,
): Promise<VectorizationResult> {
  const sharp = (await import('sharp')).default;

  // Get raw grayscale pixels and apply Gaussian pre-smoothing
  // for cleaner layer edges when tracing
  const { data: rawData } = await sharp(imageBuffer)
    .grayscale()
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const smoothedPixels = applyGaussian5x5(new Uint8Array(rawData), width, height);

  // Compute adaptive thresholds from the image histogram so that
  // all N layers are well-distributed regardless of actual tonal range.
  const layerDefs = generateDeepReliefLayers(settings.deepReliefLayers);
  const adaptiveThresholds = computeDeepReliefThresholds(smoothedPixels, layerDefs.length);

  const layers: TraceLayer[] = [];
  let layerIndex = 0;

  for (const layerDef of layerDefs) {
    layerIndex++;

    // Apply grayLow floor: pixels below grayLow are set to white (255)
    // so they won't be traced. This matches Atomm's grayscale slider
    // low-end which removes near-black noise from lighter layers.
    const layerPixels = new Uint8Array(smoothedPixels.length);
    for (let i = 0; i < smoothedPixels.length; i++) {
      layerPixels[i] = smoothedPixels[i] < layerDef.grayLow ? 255 : smoothedPixels[i];
    }

    // Rebuild PNG from floor-filtered pixels for potrace
    const layerBuffer = await sharp(Buffer.from(layerPixels), {
      raw: { width, height, channels: 1 },
    }).png().toBuffer();

    // Use adaptive threshold derived from the image histogram so each
    // layer captures a meaningful tonal band on any image.
    const layerResult = await vectorizeWithPotrace(layerBuffer, width, height, {
      ...settings,
      traceType: 'brightness',
      mode: 'fill',
      threshold: adaptiveThresholds[layerIndex - 1],
    });

    layers.push({
      style: `fill:${layerDef.color}`,
      svg: layerResult.svg,
      pathCount: layerResult.pathCount,
      nodeCount: layerResult.nodeCount,
      label: `Layer ${layerIndex} — ${layerDef.label}`,
      laserHint: {
        power: layerDef.power,
        speed: layerDef.speed,
        pass: layerDef.pass,
      },
    });
  }

  const totalPathCount = layers.reduce((s, l) => s + l.pathCount, 0);
  const totalNodeCount = layers.reduce((s, l) => s + l.nodeCount, 0);

  const combinedSvg = buildDeepReliefSvg(layers, width, height);

  return {
    svg: combinedSvg,
    pathCount: totalPathCount,
    nodeCount: totalNodeCount,
    layers,
  };
}

/**
 * Compute adaptive thresholds for N deep relief layers based on the
 * actual histogram of non-background pixels. Returns thresholds at
 * evenly-spaced percentiles of content pixels, ensuring all layers
 * produce visually distinct output.
 */
function computeDeepReliefThresholds(pixels: Uint8Array, layerCount: number): number[] {
  const histogram = new Uint32Array(256);
  for (let i = 0; i < pixels.length; i++) {
    histogram[pixels[i]]++;
  }

  // Collect non-background pixels (exclude near-white: 245-255)
  let contentPixelCount = 0;
  for (let v = 0; v < 245; v++) {
    contentPixelCount += histogram[v];
  }

  if (contentPixelCount < 100) {
    // Fallback: evenly spaced thresholds
    return Array.from({ length: layerCount }, (_, i) =>
      Math.round(200 - (i * 180) / (layerCount - 1))
    );
  }

  // Generate evenly-spaced percentiles from high (lightest) to low (deepest)
  const percentiles = Array.from({ length: layerCount }, (_, i) =>
    0.85 - (i * 0.70) / (layerCount - 1)
  );
  const thresholds: number[] = [];

  for (const pct of percentiles) {
    const target = Math.floor(contentPixelCount * pct);
    let cumulative = 0;
    let threshold = 128;
    for (let v = 0; v < 245; v++) {
      cumulative += histogram[v];
      if (cumulative >= target) {
        threshold = v + 1;
        break;
      }
    }
    thresholds.push(Math.max(10, Math.min(245, threshold)));
  }

  return thresholds;
}

function buildDeepReliefSvg(layers: TraceLayer[], width: number, height: number): string {
  const layerGroups = layers.map((layer, i) => {
    const paths = layer.svg.match(/<path[^>]*\/?\s*>/g) || [];
    const fillColor = layer.style.replace('fill:', '');
    const styledPaths = paths.map(p => {
      if (p.includes('fill=')) {
        return p.replace(/fill="[^"]*"/, `fill="${fillColor}"`);
      }
      return p.replace('<path', `<path fill="${fillColor}"`);
    });
    const hint = layer.laserHint;
    const comment = hint
      ? `    <!-- ${layer.label} | Power: ${hint.power} | Speed: ${hint.speed} | Pass: ${hint.pass} -->`
      : '';
    return `${comment}\n  <g id="layer-${i + 1}" inkscape:groupmode="layer" inkscape:label="${layer.label || `Layer ${i + 1}`}" data-label="${layer.label || ''}" opacity="1">\n${styledPaths.join('\n')}\n  </g>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Deep Relief Engraving — ${layers.length}-layer progressive depth -->
<!-- Engrave layers in order: 1 (lightest) → ${layers.length} (deepest) -->
<svg xmlns="http://www.w3.org/2000/svg"
     xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
     width="${width}" height="${height}"
     viewBox="0 0 ${width} ${height}">
${layerGroups.join('\n')}
</svg>`;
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
  // Also factor in despeckle setting (additional small artifact removal)
  const effectiveTurdSize = Math.max(turdSize, (settings.despeckle || 0) * 2);
  // alphaMax: corner threshold (path simplification)
  const alphaMax = 0.5 + (settings.pathSimplification / 10) * 0.8;
  // optTolerance: curve optimization tolerance
  const optTolerance = 0.1 + (settings.pathSimplification / 10) * 0.5;

  const params = {
    turdSize: effectiveTurdSize,
    alphaMax,
    optTolerance,
    threshold: settings.threshold,
    color: '#000000',
    background: 'transparent',
    turnPolicy: 'minority' as const,
  };

  return new Promise((resolve, reject) => {
    if (settings.mode === 'fill' && !settings.centerLine) {
      potrace.trace(imageBuffer, params, (err: Error | null, svg: string) => {
        if (err) return reject(err);
        const result = processSvgOutput(svg, width, height, settings, false);
        resolve(result);
      });
    } else {
      // Use posterize for line/centerline mode — better skeleton extraction
      potrace.posterize(imageBuffer, { ...params, steps: settings.centerLine ? 3 : 2 }, (err: Error | null, svg: string) => {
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

  // Deduplicate paths by endpoint (Inkscape's writePaths uses a point hash set)
  const seenEndpoints = new Set<string>();
  const uniquePaths: string[] = [];

  for (const path of pathMatches) {
    const dMatch = path.match(/d="([^"]*)"/);
    if (!dMatch) continue;

    // Extract the first moveTo point as a dedup key
    const moveMatch = dMatch[1].match(/M\s*([-\d.]+)[,\s]+([-\d.]+)/i);
    if (moveMatch) {
      const key = `${parseFloat(moveMatch[1]).toFixed(2)},${parseFloat(moveMatch[2]).toFixed(2)}`;
      if (seenEndpoints.has(key)) continue; // Skip duplicate
      seenEndpoints.add(key);
    }
    uniquePaths.push(path);
  }

  const pathCount = uniquePaths.length;

  let nodeCount = 0;
  for (const path of uniquePaths) {
    const dMatch = path.match(/d="([^"]*)"/);
    if (dMatch) {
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
