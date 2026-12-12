import type { StitchPlanThread, StitchPlan } from './stitch-plan';

export type NeedleCommandType =
  | 'stitch'
  | 'jump'
  | 'trim'
  | 'color-change'
  | 'stop';

export interface NeedleCommand {
  type: NeedleCommandType;
  x: number;
  y: number;
  colorHex?: string;
  sourceOperationId?: string;
  sourceObjectId?: string;
}

export interface StitchCoordinatePlan {
  id: string;
  units: 'mm';
  widthMm: number;
  heightMm: number;
  threadPalette: StitchPlanThread[];
  commands: NeedleCommand[];
  summary: {
    commandCount: number;
    stitchCount: number;
    jumpCount: number;
    trimCount: number;
    colorChangeCount: number;
    stopCount: number;
    threadChanges: number;
    lineArt?: {
      recoveredRunningObjectCount: number;
      removedShortFragmentCount: number;
      mergedFragmentCount: number;
      runningObjectCountAfterCleanup: number;
      suppressedTrimCount: number;
      jumpWithoutTrimCount: number;
      actualTrimCount: number;
    };
  };
  warnings: string[];
}

export interface StitchCoordinateOptions {
  defaultStitchLengthMm?: number;
  defaultFillSpacingMm?: number;
  defaultSatinSpacingMm?: number;
  defaultRunningStitchLengthMm?: number;
  defaultFillAngleDeg?: number;
  fillMethod?: 'tatami' | 'tatami_underlay';
  maxFillStitchLengthMm?: number;
  fillEdgeMarginMm?: number;
  fillEdgeInsetMm?: number;
  maxSatinStitchWidthMm?: number;
  minSatinStitchWidthMm?: number;
  satinEdgeInsetMm?: number;
  pathAwareFill?: boolean;
  maxCoordinateCommands?: number;
  maxEstimatedFillStitchesPerObject?: number;
  maxEstimatedFillStitchesTotal?: number;
  minFillSpacingMm?: number;
  allowSafetyReviewFillPreview?: boolean;
  /**
   * Logo-flat wordmark fill: when true, fills use path-aware geometry with an
   * even-odd compound rule so letter counters/holes stay open. Opt-in and only
   * set by the logo-flat (logo-fill) family path; never changes other families.
   */
  logoFlatFill?: boolean;
}

export interface EmbroideryCoordinatesRequest {
  plan?: StitchPlan;
  options?: StitchCoordinateOptions;
}

export interface EmbroideryCoordinatesResponse {
  coordinatePlan: StitchCoordinatePlan;
  previewSvg?: string;
}
