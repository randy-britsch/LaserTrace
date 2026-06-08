/**
 * Pure-JS CV primitives — barrel.
 *
 * No WASM, no native deps. Pure TypeScript functions over plain
 * `Uint8Array` buffers, designed to run in Node, jest, and the browser
 * with identical numerics.
 *
 * Status: M-perc-2.
 */

export type { GrayImage } from './grayscale';
export { rgbaToGray } from './grayscale';

export type { BinaryImage } from './threshold';
export { thresholdBinary, otsuThreshold } from './threshold';

export type { ComponentStats, ConnectedComponentsResult } from './connected-components';
export { connectedComponents } from './connected-components';

export type { HsvImage, HueRange } from './hsv';
export { rgbaToHsv, inHueRange } from './hsv';

export type { HsvPredicate } from './color-mask';
export { hsvMask, saturatedMask, hueRangeMask } from './color-mask';

export type { SobelOptions } from './edges';
export { sobelEdges } from './edges';

export type { EdgeRegionExtractionOptions } from './extract-edge-regions';
export { extractEdgeRegions } from './extract-edge-regions';

export type { HoughLine, HoughOptions } from './hough-lines';
export { houghLines } from './hough-lines';

export type { QuantizedPalette, QuantizeOptions } from './palette';
export { quantizePalette, edgeSharpnessScore } from './palette';
