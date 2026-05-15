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

interface CenterlinePoint {
  x: number;
  y: number;
}

const CENTERLINE_NEIGHBORS = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 1, dy: 1 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: -1, dy: -1 },
];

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

  if (settings.centerLine) {
    return vectorizeCenterLine(imageBuffer, width, height, settings);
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

// --- Centerline Engine -------------------------------------------------------

async function vectorizeCenterLine(
  imageBuffer: Buffer,
  width: number,
  height: number,
  settings: ConversionSettings,
): Promise<VectorizationResult> {
  const sharp = (await import('sharp')).default;
  const { data } = await sharp(imageBuffer)
    .grayscale()
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const foreground = new Uint8Array(width * height);
  for (let i = 0; i < foreground.length; i++) {
    foreground[i] = data[i] < 128 ? 1 : 0;
  }

  // Detect small dot-like components (e.g., dots on i/j) before they're lost
  const dotCentroids = findDotCentroids(foreground, width, height, Math.max(1, Math.floor(settings.minFeatureSize)));

  removeSmallComponents(foreground, width, height, Math.max(1, Math.floor(settings.minFeatureSize)));

  const skeleton = thinBinaryMask(foreground, width, height);
  const minLength = Math.max(1, settings.minFeatureSize * 0.3);
  const tolerance = Math.max(0.35, settings.pathSimplification * 0.18);
  const paths = traceSkeletonPaths(skeleton, width, height)
    .map(path => simplifyCenterlinePath(path, tolerance))
    .filter(path => path.length >= 2 && centerlinePathLength(path) >= minLength);

  // Re-inject dots only if they're near actual content (not isolated noise)
  const PROXIMITY = 20;
  for (const dot of dotCentroids) {
    const cx = Math.round(dot.x);
    const cy = Math.round(dot.y);
    let nearContent = false;
    for (let dy = -PROXIMITY; dy <= PROXIMITY && !nearContent; dy++) {
      for (let dx = -PROXIMITY; dx <= PROXIMITY && !nearContent; dx++) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx >= 0 && nx < width && ny >= 0 && ny < height && skeleton[ny * width + nx]) {
          nearContent = true;
        }
      }
    }
    if (nearContent) {
      const r = Math.max(3, Math.round(dot.radius * 1.5));
      paths.push([{ x: dot.x - r, y: dot.y }, { x: dot.x + r, y: dot.y }]);
    }
  }

  return {
    svg: buildCenterlineSvg(paths, width, height),
    pathCount: paths.length,
    nodeCount: paths.reduce((sum, path) => sum + path.length, 0),
  };
}

function morphologicalOpen(mask: Uint8Array, width: number, height: number, passes: number): void {
  for (let p = 0; p < passes; p++) {
    const remove: number[] = [];
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        if (!mask[i]) continue;
        if (
          !mask[(y - 1) * width + x] ||
          !mask[(y + 1) * width + x] ||
          !mask[y * width + x - 1] ||
          !mask[y * width + x + 1]
        ) {
          remove.push(i);
        }
      }
    }
    for (const i of remove) mask[i] = 0;
  }
  for (let p = 0; p < passes; p++) {
    const add: number[] = [];
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        if (mask[i]) continue;
        if (
          mask[(y - 1) * width + x] ||
          mask[(y + 1) * width + x] ||
          mask[y * width + x - 1] ||
          mask[y * width + x + 1]
        ) {
          add.push(i);
        }
      }
    }
    for (const i of add) mask[i] = 1;
  }
}

interface DotCentroid { x: number; y: number; radius: number }

// Find small isolated blobs that are likely dot features (i/j dots, punctuation).
// Must run BEFORE removeSmallComponents so they haven't been erased yet.
function findDotCentroids(
  mask: Uint8Array,
  width: number,
  height: number,
  minSize: number,
): DotCentroid[] {
  const maxDotArea = 30;
  const dots: DotCentroid[] = [];
  const visited = new Uint8Array(mask.length);
  const queue: number[] = [];
  const component: number[] = [];

  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || visited[i]) continue;

    queue.length = 0;
    component.length = 0;
    queue.push(i);
    visited[i] = 1;

    for (let qi = 0; qi < queue.length; qi++) {
      const current = queue[qi];
      component.push(current);
      if (component.length > maxDotArea) break;
      for (const neighbor of neighborIndices(current, width, height)) {
        if (!mask[neighbor] || visited[neighbor]) continue;
        visited[neighbor] = 1;
        queue.push(neighbor);
      }
    }

    // Mark remaining queued pixels as visited even if we broke early
    for (let qi = component.length; qi < queue.length; qi++) {
      visited[queue[qi]] = 1;
    }

    if (component.length >= maxDotArea || component.length >= minSize) continue;

    // Small component below minSize — will be removed by removeSmallComponents.
    // Check aspect ratio to distinguish dots from line-end noise.
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let sumX = 0, sumY = 0;
    for (const idx of component) {
      const cx = idx % width;
      const cy = Math.floor(idx / width);
      sumX += cx;
      sumY += cy;
      if (cx < minX) minX = cx;
      if (cy < minY) minY = cy;
      if (cx > maxX) maxX = cx;
      if (cy > maxY) maxY = cy;
    }
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const aspect = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));
    if (aspect > 2.5) continue; // elongated = line fragment, not a dot

    dots.push({
      x: sumX / component.length,
      y: sumY / component.length,
      radius: Math.max(bw, bh) / 2,
    });
  }

  return dots;
}

function removeSmallComponents(
  mask: Uint8Array,
  width: number,
  height: number,
  minSize: number,
): void {
  if (minSize <= 1) return;

  const visited = new Uint8Array(mask.length);
  const queue: number[] = [];
  const component: number[] = [];

  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || visited[i]) continue;

    queue.length = 0;
    component.length = 0;
    queue.push(i);
    visited[i] = 1;

    for (let qi = 0; qi < queue.length; qi++) {
      const current = queue[qi];
      component.push(current);
      for (const neighbor of neighborIndices(current, width, height)) {
        if (!mask[neighbor] || visited[neighbor]) continue;
        visited[neighbor] = 1;
        queue.push(neighbor);
      }
    }

    if (component.length < minSize) {
      for (const index of component) mask[index] = 0;
    }
  }
}

function thinBinaryMask(input: Uint8Array, width: number, height: number): Uint8Array {
  const mask = new Uint8Array(input);
  let changed = true;
  let guard = 0;
  const maxIterations = Math.max(width, height) * 2;

  while (changed && guard < maxIterations) {
    changed = false;
    guard++;

    for (let step = 0; step < 2; step++) {
      const remove: number[] = [];

      for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
          const index = y * width + x;
          if (!mask[index]) continue;

          const p2 = mask[(y - 1) * width + x];
          const p3 = mask[(y - 1) * width + x + 1];
          const p4 = mask[y * width + x + 1];
          const p5 = mask[(y + 1) * width + x + 1];
          const p6 = mask[(y + 1) * width + x];
          const p7 = mask[(y + 1) * width + x - 1];
          const p8 = mask[y * width + x - 1];
          const p9 = mask[(y - 1) * width + x - 1];
          const neighbors = [p2, p3, p4, p5, p6, p7, p8, p9];
          const neighborCount = neighbors.reduce((sum, value) => sum + value, 0);
          if (neighborCount < 2 || neighborCount > 6) continue;
          if (countZeroToOneTransitions(neighbors) !== 1) continue;

          const shouldRemove = step === 0
            ? p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0
            : p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0;

          if (shouldRemove) remove.push(index);
        }
      }

      if (remove.length > 0) {
        changed = true;
        for (const index of remove) mask[index] = 0;
      }
    }
  }

  return mask;
}

function countZeroToOneTransitions(values: number[]): number {
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    if (values[i] === 0 && values[(i + 1) % values.length] === 1) count++;
  }
  return count;
}

function traceSkeletonPaths(mask: Uint8Array, width: number, height: number): CenterlinePoint[][] {
  const degrees = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) degrees[i] = neighborIndices(i, width, height).filter(index => mask[index]).length;
  }

  const visitedEdges = new Set<string>();
  const paths: CenterlinePoint[][] = [];
  const starts: number[] = [];

  for (let i = 0; i < mask.length; i++) {
    if (mask[i] && degrees[i] > 0 && degrees[i] !== 2) starts.push(i);
  }

  for (const start of starts) {
    for (const neighbor of neighborIndices(start, width, height)) {
      if (!mask[neighbor] || hasVisitedEdge(visitedEdges, start, neighbor)) continue;
      paths.push(traceSkeletonPath(start, neighbor, mask, degrees, width, height, visitedEdges));
    }
  }

  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    for (const neighbor of neighborIndices(i, width, height)) {
      if (!mask[neighbor] || hasVisitedEdge(visitedEdges, i, neighbor)) continue;
      paths.push(traceSkeletonPath(i, neighbor, mask, degrees, width, height, visitedEdges));
    }
  }

  // Isolated pixels: features that survived removeSmallComponents but thinned to
  // a single point (e.g., 3-5px round blobs). Create a visible dot path.
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] && degrees[i] === 0) {
      const pt = pointFromIndex(i, width);
      paths.push([{ x: pt.x - 3, y: pt.y }, { x: pt.x + 3, y: pt.y }]);
    }
  }

  return paths;
}

function traceSkeletonPath(
  start: number,
  first: number,
  mask: Uint8Array,
  degrees: Uint8Array,
  width: number,
  height: number,
  visitedEdges: Set<string>,
): CenterlinePoint[] {
  const points = [pointFromIndex(start, width), pointFromIndex(first, width)];
  let previous = start;
  let current = first;
  markVisitedEdge(visitedEdges, previous, current);

  for (let guard = 0; guard < mask.length; guard++) {
    if (current !== first && degrees[current] !== 2) break;

    const next = neighborIndices(current, width, height)
      .filter(index => mask[index] && index !== previous)
      .find(index => !hasVisitedEdge(visitedEdges, current, index));

    if (next === undefined) break;

    previous = current;
    current = next;
    markVisitedEdge(visitedEdges, previous, current);
    points.push(pointFromIndex(current, width));
    if (current === start) break;
  }

  return points;
}

function neighborIndices(index: number, width: number, height: number): number[] {
  const x = index % width;
  const y = Math.floor(index / width);
  const neighbors: number[] = [];

  for (const offset of CENTERLINE_NEIGHBORS) {
    const nx = x + offset.dx;
    const ny = y + offset.dy;
    if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
      neighbors.push(ny * width + nx);
    }
  }

  return neighbors;
}

function edgeKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function hasVisitedEdge(visitedEdges: Set<string>, a: number, b: number): boolean {
  return visitedEdges.has(edgeKey(a, b));
}

function markVisitedEdge(visitedEdges: Set<string>, a: number, b: number): void {
  visitedEdges.add(edgeKey(a, b));
}

function pointFromIndex(index: number, width: number): CenterlinePoint {
  return {
    x: (index % width) + 0.5,
    y: Math.floor(index / width) + 0.5,
  };
}

function simplifyCenterlinePath(points: CenterlinePoint[], tolerance: number): CenterlinePoint[] {
  if (points.length <= 2) return points;
  const first = points[0];
  const last = points[points.length - 1];
  if (first.x === last.x && first.y === last.y) return points;
  return simplifyOpenCenterlinePath(points, tolerance);
}

function simplifyOpenCenterlinePath(points: CenterlinePoint[], tolerance: number): CenterlinePoint[] {
  if (points.length <= 2) return points;

  let maxDistance = 0;
  let maxIndex = 0;
  const start = points[0];
  const end = points[points.length - 1];

  for (let i = 1; i < points.length - 1; i++) {
    const currentDistance = perpendicularCenterlineDistance(points[i], start, end);
    if (currentDistance > maxDistance) {
      maxDistance = currentDistance;
      maxIndex = i;
    }
  }

  if (maxDistance <= tolerance) return [start, end];

  const left = simplifyOpenCenterlinePath(points.slice(0, maxIndex + 1), tolerance);
  const right = simplifyOpenCenterlinePath(points.slice(maxIndex), tolerance);
  return [...left.slice(0, -1), ...right];
}

function perpendicularCenterlineDistance(
  point: CenterlinePoint,
  start: CenterlinePoint,
  end: CenterlinePoint,
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point.x - start.x, point.y - start.y);

  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  const projectionX = start.x + t * dx;
  const projectionY = start.y + t * dy;
  return Math.hypot(point.x - projectionX, point.y - projectionY);
}

function centerlinePathLength(points: CenterlinePoint[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return length;
}

function buildCenterlineSvg(paths: CenterlinePoint[][], width: number, height: number): string {
  const pathElements = paths.map(path => {
    const [start, ...rest] = path;
    const d = [
      `M ${formatSvgNumber(start.x)} ${formatSvgNumber(start.y)}`,
      ...rest.map(point => `L ${formatSvgNumber(point.x)} ${formatSvgNumber(point.y)}`),
    ].join(' ');
    return `  <path d="${d}" fill="none" stroke="#000000" stroke-width="0.5" stroke-linecap="round" stroke-linejoin="round"/>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg"
     width="${width}" height="${height}"
     viewBox="0 0 ${width} ${height}">
${pathElements.join('\n')}
</svg>`;
}

function formatSvgNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '');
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
