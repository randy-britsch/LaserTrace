import type { EmbroiderySvgSourceRegionRole } from '../embroidery-svg-contract';
import type { EmbroideryAnalysis } from './types';

export type EmbroideryObjectRole =
  | 'fill'
  | 'satin'
  | 'running'
  | 'applique'
  | 'ignore'
  | 'review';

export interface EmbroideryObject {
  id: string;
  source: {
    kind: 'color-region' | 'svg-path' | 'centerline' | 'manual';
    sourceId?: string;
    sourceRegionId?: string;
    sourceRegionIds?: string[];
    sourceRegionRole?: EmbroiderySvgSourceRegionRole;
    sourceOutlineWidthMm?: number;
    /** Source path was open before SVG fill semantics closed it for rendering. */
    openFillInLineArt?: boolean;
  };
  role: EmbroideryObjectRole;
  color: {
    hex: string;
    threadName?: string;
    threadCode?: string;
  };
  geometry: {
    pathData?: string;
    points?: Array<{ x: number; y: number; jump?: boolean }>;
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
  recovery?: {
    recoveredAs?: 'line-art-running';
    reason?: string;
    cleanup?: {
      removedShortFragmentCount: number;
      mergedFragmentCount: number;
      inputRunningCount: number;
      outputRunningCount: number;
    };
  };
  stitch: {
    stitchAngle?: number;
    density?: number;
    underlay?: boolean;
    pullCompensationMm?: number;
  };
  order?: number;
  warnings: string[];
}

export interface EmbroideryObjectSummary {
  objectCount: number;
  fillCount: number;
  satinCount: number;
  runningCount: number;
  ignoredCount: number;
  reviewCount: number;
  warnings: string[];
}

export interface LogoPrepDebugReviewObject {
  id: string;
  areaMm2?: number;
  areaRatio?: number;
  minWidthMm?: number;
  maxWidthMm?: number;
  reason: string;
}

export interface LogoPrepDebug {
  promotedFillCount: number;
  promotedSatinCount: number;
  recoveredFillCount: number;
  recoveredSatinCount: number;
  keptReviewCount: number;
  keptBackgroundLikeCount: number;
  overBudgetReviewCount: number;
  remainingReviewObjects: LogoPrepDebugReviewObject[];
}

export interface PatchPrepDebug {
  estimatedColorCount: number;
  dominantColorCount: number;
  hasGradients: boolean;
  connectedComponentCount?: number;
  objectCount: number;
  reviewCount: number;
  reviewRatio: number;
  openPathCount: number;
  closedPathCount: number;
  tinyIgnoredCount: number;
  reviewDetailCount: number;
  simplification?: {
    inputObjectCount: number;
    outputObjectCount: number;
    estimatedOriginalColorCount?: number;
    simplifiedColorCount: number;
    removedTinyRegionCount: number;
    mergedRegionCount: number;
    candidateFillCount: number;
    reviewCount: number;
  };
  regularization?: {
    closedRegionCount: number;
    candidateFillCount: number;
    keptReviewCount: number;
    skippedStrokeLikeCount: number;
    skippedTooLargeCount: number;
    skippedTooSmallCount: number;
    skippedAmbiguousCount: number;
  };
  likelyCauses: Array<
    | 'too-many-colors'
    | 'gradient-or-high-color-complexity'
    | 'fragmented-regions'
    | 'open-or-ambiguous-paths'
    | 'tiny-highlights'
    | 'no-closed-regions'
    | 'closed-nearly-complete-contours'
    | 'still-open-ambiguous-contours'
    | 'closed-contours-too-small'
  >;
}

export interface EmbroideryPrepareResponse {
  analysis: EmbroideryAnalysis;
  objects: EmbroideryObject[];
  summary: EmbroideryObjectSummary;
  logoPrep?: LogoPrepDebug;
  patchPrep?: PatchPrepDebug;
  previewSvg?: string;
}
