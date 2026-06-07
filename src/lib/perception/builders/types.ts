/**
 * Builder contract — SemanticSVGBuilder takes a FeatureRecord + an LLM
 * verdict and emits a LayeredSVG (named <g> groups, per-layer thread
 * colors, stitch-order metadata).
 *
 * Adding a new category = registerDetector(d) + registerBuilder(b).
 * No pipeline edits.
 */

import type { Category } from '../types/category';
import type { FeatureRecord } from '../types/feature-record';
import type { InterpretationResult } from '../interpreter/types';

/** Per-layer metadata, keyed by layer id in `LayeredSVG.metadata`. */
export interface LayerMetadata {
  /** Stable group id matching the `<g id="...">` in svgXml. */
  id: string;
  /** Hex thread color, e.g. "#c8324f". */
  threadColor: string;
  /** Stitch order: lower runs first. Builders assign per-category. */
  stitchOrder: number;
  /** featureIds (from interpreter feature-id) that contributed to this layer. */
  sourceFeatureIds: string[];
}

export interface LayeredSVG {
  /** Self-contained SVG XML. Each layer is a `<g id="...">` group with
   *  group fill/stroke AND per-path fill/stroke duplicated, so the
   *  existing stitch-pipeline parser still picks up colors. */
  svgXml: string;
  /** Sidecar metadata keyed by layer id. Same set of keys as the
   *  group ids in svgXml. */
  metadata: Record<string, LayerMetadata>;
  /** Category that produced this output. Matches the builder's `category`. */
  category: Category;
}

export interface SemanticSVGBuilderInput {
  record: FeatureRecord;
  interpretation: InterpretationResult;
  /** Original image bytes. Builders that sample thread colors decode this
   *  themselves (via utils/sample-thread-color.ts). */
  originalImagePng: Buffer;
  /** Hoop size in mm. Used for the SVG `width`/`height` attributes. */
  hoopMm: { widthMm: number; heightMm: number };
}

export interface SemanticSVGBuilder {
  readonly category: Category;
  readonly id: string;
  build(input: SemanticSVGBuilderInput): Promise<LayeredSVG>;
}
