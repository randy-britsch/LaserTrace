/**
 * Unknown-category fallback builder.
 *
 * The classifier returns 'unknown' when no detector confidently fired
 * (and the LLM interpreter, if present, didn't redirect to a known
 * category). Without this builder, the bridge's defense-in-depth
 * fallback throws — eternal-family-transparent.png crashes the
 * pipeline.
 *
 * Contract: emit a generic CC-trace of the foreground mask as
 * stroke-only black lines. No fills (committing colour without
 * semantic information would lie about what's there); no per-feature
 * naming. The output is intentionally minimal — its job is "stop the
 * crash and produce something the user can see," not "render well."
 *
 * When the LLM interpreter or the explicit category override route
 * the image to a real builder, this fallback should rarely run.
 */

import sharp from 'sharp';
import type { SemanticSVGBuilder, SemanticSVGBuilderInput, LayeredSVG } from './types';
import { emitLayeredSvg, type LayerDraft } from './utils/svg-emit';
import { polygonToD } from './utils/polygon-to-d';
import { rgbaToGray } from '../cv/grayscale';
import { otsuThreshold, thresholdBinary } from '../cv/threshold';
import { connectedComponents } from '../cv/connected-components';
import { traceCCWithHoles } from '../cv/contours';

const STROKE_COLOR = '#000000';
const TOLERANCE = 1.5;

export class UnknownBuilder implements SemanticSVGBuilder {
  readonly category = 'unknown' as const;
  readonly id = 'unknown@v1';

  async build(input: SemanticSVGBuilderInput): Promise<LayeredSVG> {
    const { data, info } = await sharp(input.originalImagePng)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const W = info.width;
    const H = info.height;
    const rgba = Buffer.from(data);

    const gray = rgbaToGray(rgba, W, H);
    const t = otsuThreshold(gray);
    const mask = thresholdBinary(gray, t);
    const ccResult = connectedComponents(mask);

    const totalPixels = W * H;
    const minArea = Math.max(50, Math.round(totalPixels * 0.001));
    const maxDim = Math.max(W, H);
    const strokeWidth = Math.max(1, Math.round(maxDim / 600));

    // Largest CC by area is the actual subject — if it covers most of
    // the image we're probably inverted (foreground polarity wrong for
    // a light subject on dark canvas). Skip the largest CC in that
    // case so we don't trace the canvas itself.
    const sorted = [...ccResult.components].sort((a, b) => b.area - a.area);
    const top = sorted[0];
    const inverted = top && top.area > totalPixels * 0.6;
    const candidates = inverted ? sorted.slice(1) : sorted;

    const layers: LayerDraft[] = [];
    let renderedIndex = 0;
    for (const comp of candidates) {
      if (comp.area < minArea) continue;
      const polygon = traceCCWithHoles(ccResult, comp, TOLERANCE, 32);
      if (polygon.outer.length < 3) continue;
      layers.push({
        id: `unknown_${renderedIndex}`,
        threadColor: STROKE_COLOR,
        stitchOrder: 10 + renderedIndex,
        sourceFeatureIds: [],
        paths: [{ d: polygonToD(polygon), strokeOnly: true, strokeWidth }],
      });
      renderedIndex += 1;
    }

    return emitLayeredSvg(
      layers,
      { widthPx: W, heightPx: H },
      input.hoopMm,
      'unknown',
    );
  }
}

let registered = false;
export function registerUnknownBuilder(register: (b: SemanticSVGBuilder) => void): void {
  if (registered) return;
  register(new UnknownBuilder());
  registered = true;
}

export function _resetUnknownBuilderRegistration(): void {
  registered = false;
}
