import type { Point } from '../svg-path';
import type { EmbroiderySettings } from '../../types';
import type { EmbroiderySvgFillMode, EmbroiderySvgSourceRegionRole, EmbroiderySvgStitchRole, EmbroiderySvgTraceModeCompat } from '../../embroidery-svg-contract';

export const STITCH = 0;
export const JUMP = 1;
export const TRIM = 2;
export const COLOR_CHANGE = 3;
export const STOP = 4;
export const END = 5;

export interface Stitch {
  x: number;
  y: number;
  cmd: number;
}

export interface StitchBlock {
  stitches: Stitch[];
  color: string;
  renderLayer?: number;
}

export interface StitchPlan {
  blocks: StitchBlock[];
  width: number;
  height: number;
  stitchCount: number;
  colorChanges: number;
}

export interface SvgGeometry {
  viewBoxWidth: number;
  viewBoxHeight: number;
  physicalWidth: number;
  physicalHeight: number;
  offsetX: number;
  offsetY: number;
}

export interface SvgTransformMatrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export interface SvgPathData {
  d: string;
  color: string;
  transform?: SvgTransformMatrix;
  paintType?: 'fill' | 'stroke' | 'unknown';
  fillRule?: 'evenodd' | 'nonzero';
  isText?: boolean;
  automaticSatinRegion?: boolean;
  embroideryTextElement?: 'running' | 'satin';
  embroideryTextGroup?: string;
  embroiderySatinSpacing?: number;
  embroideryRunningStitchLength?: number;
  embroideryCenterWalkUnderlayStitchLength?: number;
  fillMode?: EmbroiderySvgFillMode;
  lineArtFillOverlay?: boolean;
  lineArtSourceInk?: boolean;
  detailMode?: 'line';
  stitchRole?: EmbroiderySvgStitchRole;
  traceMode?: EmbroiderySvgTraceModeCompat;
  sourceRegionId?: string;
  sourceRegionIds?: string[];
  sourceRegionRole?: EmbroiderySvgSourceRegionRole;
  sourceOutlineWidth?: number;
}

export interface ClassifiedContour {
  points: Point[];
  isOuter: boolean;
  area: number;
}

export interface StitchElement {
  type: string;
  polylines: Point[][];
  color: string;
  renderLayer?: number;
  routeRunsIndependently?: boolean;
  autorouteRunningStitch?: boolean;
  preserveSequence?: boolean;
  reversible?: boolean;
  routeGroupKey?: string;
  /** Maximum gap that may be sewn directly when this element is sequence-preserved. */
  directBridgeMaxMm?: number;
  digitizeVariants?(settings: EmbroiderySettings): Stitch[][];
  digitize(settings: EmbroiderySettings): Stitch[];
}

export type { Point, EmbroiderySettings };
