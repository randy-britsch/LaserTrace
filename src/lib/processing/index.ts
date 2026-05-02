/**
 * Processing Pipeline – barrel export
 */

export { preprocessImage, filterBrightness, applyGaussian5x5 } from './preprocess';
export { analyzeAndEnhanceImage } from './quality';
export { vectorize } from './vectorize';
export { optimizeSvg } from './optimize';
export { svgToGcode, imageToRasterGcode } from './gcode';
export type { RasterImageData } from './gcode';
export { digitize, STITCH, JUMP, TRIM, COLOR_CHANGE, END } from './stitch';
export type { StitchPlan, StitchBlock, Stitch } from './stitch';
export { encode, DEFAULT_ENCODER_SETTINGS } from './stitch-encoder';
export type { EncodedPattern, EncoderSettings } from './stitch-encoder';
export { writePes } from './pes-writer';
export { writeDst } from './dst-writer';
export { writeJef } from './jef-writer';
export { writeVp3 } from './vp3-writer';
export { writeExp } from './exp-writer';
export { parseSvgPath, flattenPath } from './svg-path';
export type { Point, PathCommand } from './svg-path';
export { digitizeSatinColumn, digitizeBeanStitch, digitizeZigzag } from './stitch-types';
export { contourFill, circularFill, meanderFill } from './advanced-fills';
export { ALL_PALETTES, findNearestThread, findNearestThreadGlobal, getPaletteOptions } from './thread-palettes';
export type { ThreadColor, ThreadPalette } from './thread-palettes';
export { readPes, readDst } from './embroidery-reader';
export { digitizeText, textToSvgPath, DEFAULT_LETTERING_SETTINGS, FONTS } from './lettering';
export type { EmbroideryFont, LetteringSettings } from './lettering';
