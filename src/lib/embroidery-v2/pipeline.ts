/**
 * v2 entry point: SVG → StitchPlan via the IR pipeline.
 *
 * Convenience composition of the milestone components, intended as the
 * single function the API layer calls when `engine === 'v2'` is requested.
 * No new behaviour beyond what the underlying functions already do; this
 * just wires them together with sensible defaults.
 */

import type { StitchPlan } from '../processing/stitch-pipeline/types';
import type { SvgToIrOptions } from './svg-to-ir';
import { svgToDesignIR } from './svg-to-ir';
import { classifySatins, type SatinClassifierOptions } from './satin-classifier';
import { planStitchPlan, type PlannerOptions } from './planner';
import { matchThreads, type ThreadMatchOptions } from './thread-match';
import { detectAndApplyCartoonStyle, type CartoonDetectorOptions } from './dense-fill-classifier';

export interface EmbroideryV2Options {
  svgIngest?: SvgToIrOptions;
  satinClassifier?: SatinClassifierOptions | false;
  /**
   * Cartoon-style auto-detection. When the design has ≤ 8 colors with
   * high edge density, fill regions are upgraded to a 2-pass dense
   * orthogonal fill. Set to `false` to disable the override (detection
   * still runs and is reported via the result; just no IR mutation).
   * Default: enabled with built-in thresholds.
   */
  cartoon?: CartoonDetectorOptions | false;
  /**
   * Perceptual thread-palette matching. Set to `false` to skip and
   * leave `matchedThread` empty (planner then exports the raw design
   * RGB rather than a catalog match). Default: enabled with global
   * palette + ΔE threshold 5.0.
   */
  threadMatch?: ThreadMatchOptions | false;
  planner?: PlannerOptions;
}

export function svgToStitchPlanV2(
  svgContent: string,
  opts: EmbroideryV2Options = {},
): StitchPlan {
  let ir = svgToDesignIR(svgContent, opts.svgIngest);
  if (opts.satinClassifier !== false) {
    const result = classifySatins(ir, opts.satinClassifier ?? {});
    ir = result.ir;
  }
  if (opts.cartoon !== false) {
    detectAndApplyCartoonStyle(ir, opts.cartoon ?? {});
  }
  if (opts.threadMatch !== false) {
    matchThreads(ir, opts.threadMatch ?? {});
  }
  return planStitchPlan(ir, opts.planner);
}
