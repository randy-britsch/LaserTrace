import type { EmbroideryAnalysis } from './types';
import type { EmbroideryObjectClassificationMode } from './object-classifier';

export type StitchOperationType =
  | 'fill'
  | 'satin'
  | 'running'
  | 'jump'
  | 'trim'
  | 'color-change'
  | 'stop';

export interface StitchPlanThread {
  id: string;
  colorHex: string;
  threadName?: string;
  threadCode?: string;
}

export interface StitchOperation {
  id: string;
  type: StitchOperationType;
  objectId?: string;
  colorHex?: string;
  geometry: {
    pathData?: string;
    points?: Array<{ x: number; y: number }>;
    bounds?: {
      x: number;
      y: number;
      width: number;
      height: number;
    };
  };
  stitchSettings: {
    density?: number;
    stitchLengthMm?: number;
    angleDeg?: number;
    underlay?: boolean;
    pullCompensationMm?: number;
  };
  estimatedStitches: number;
  warnings: string[];
}

export interface StitchPlanSummary {
  operationCount: number;
  fillCount: number;
  satinCount: number;
  runningCount: number;
  colorChangeCount: number;
  trimCount: number;
  estimatedStitchCount: number;
  estimatedThreadChanges: number;
  lineArt?: {
    recoveredRunningObjectCount: number;
    removedShortFragmentCount: number;
    mergedFragmentCount: number;
    runningObjectCountAfterCleanup: number;
    suppressedTrimCount: number;
    jumpWithoutTrimCount: number;
    actualTrimCount: number;
  };
}

export interface StitchPlan {
  id: string;
  sourceObjectIds: string[];
  widthMm: number;
  heightMm: number;
  units: 'mm';
  threadPalette: StitchPlanThread[];
  operations: StitchOperation[];
  summary: StitchPlanSummary;
  warnings: string[];
}

export interface EmbroideryDigitizeRequest {
  analysis?: EmbroideryAnalysis;
  objects: Array<{
    id: string;
    source: {
      kind: 'color-region' | 'svg-path' | 'centerline' | 'manual';
      sourceId?: string;
    };
    role: 'fill' | 'satin' | 'running' | 'applique' | 'ignore' | 'review';
    color: {
      hex: string;
      threadName?: string;
      threadCode?: string;
    };
    geometry: {
      pathData?: string;
      points?: Array<{ x: number; y: number }>;
      bounds: {
        x: number;
        y: number;
        width: number;
        height: number;
      };
      areaMm2?: number;
      minWidthMm?: number;
      maxWidthMm?: number;
    };
    stitch: {
      stitchAngle?: number;
      density?: number;
      underlay?: boolean;
      pullCompensationMm?: number;
    };
    order?: number;
    warnings: string[];
  }>;
  options?: {
    widthMm?: number;
    heightMm?: number;
    trimDistanceMm?: number;
    groupByColor?: boolean;
    classificationMode?: EmbroideryObjectClassificationMode;
  };
}

export interface EmbroideryDigitizeResponse {
  plan: StitchPlan;
  previewSvg?: string;
}
