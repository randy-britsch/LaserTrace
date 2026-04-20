// ─── Trace Types (inspired by Inkscape's TracingEngine) ─────────────────────

export type TraceType =
  | 'brightness'          // Single brightness threshold (default)
  | 'brightness_multi'    // Multi-pass brightness scanning (grayscale engraving)
  | 'canny'               // Canny edge detection with hysteresis
  | 'quant_color'         // Color quantization tracing
  | 'quant_mono';         // Monochrome quantization (banding)

// ─── Conversion Settings ────────────────────────────────────────────────────

export type OutputUnit = 'mm' | 'in';

export interface ConversionSettings {
  // Image preprocessing
  threshold: number;            // 0-255, binary threshold level
  thresholdMode: 'binary' | 'adaptive';
  edgeDetection: boolean;       // Enable Canny-style edge detection
  smoothing: number;            // 0-10, Gaussian blur sigma
  invert: boolean;              // Invert colors before tracing

  // Trace type (Inkscape-inspired)
  traceType: TraceType;         // Algorithm selection
  brightnessFloor: number;      // 0-1, lower bound for brightness filter
  cannyHighThreshold: number;   // 0-1, upper Canny hysteresis threshold
  cannyLowThreshold: number;    // 0-1, lower Canny hysteresis threshold
  multiScanColors: number;      // Number of passes for multi-scan (2-16)
  multiScanStack: boolean;      // Stack scans (vs. independent layers)
  multiScanRemoveBackground: boolean; // Remove bottom-most scan

  // Vectorization
  mode: 'line' | 'fill';       // Stroke-only or filled paths
  centerLine: boolean;          // Centerline tracing (ideal for engraving)
  detailLevel: number;          // 0-10, controls turdSize (min area)
  pathSimplification: number;   // 0-10, Potrace alphaMax / curve tolerance
  minFeatureSize: number;       // Minimum feature area in pixels
  despeckle: number;            // 0-20, remove speckle artifacts (px radius)

  // Output
  outputWidth: number;          // Output width in mm or inches
  outputHeight: number;         // Output height in mm or inches
  outputUnit: OutputUnit;       // 'mm' or 'in'
  dpi: number;                  // DPI for scaling (default 96)

  // Engine selection
  engine: 'potrace' | 'imagetracerjs';
}

export const DEFAULT_SETTINGS: ConversionSettings = {
  threshold: 128,
  thresholdMode: 'binary',
  edgeDetection: false,
  smoothing: 1,
  invert: false,
  traceType: 'brightness',
  brightnessFloor: 0.0,
  cannyHighThreshold: 0.65,
  cannyLowThreshold: 0.1,
  multiScanColors: 8,
  multiScanStack: true,
  multiScanRemoveBackground: false,
  mode: 'line',
  centerLine: false,
  detailLevel: 5,
  pathSimplification: 5,
  minFeatureSize: 4,
  despeckle: 2,
  outputWidth: 100,
  outputHeight: 100,
  outputUnit: 'mm',
  dpi: 96,
  engine: 'potrace',
};

// ─── Processing Pipeline Types ──────────────────────────────────────────────

export interface PreprocessResult {
  buffer: Buffer;
  width: number;
  height: number;
}

export interface TraceLayer {
  style: string;      // CSS fill/stroke style
  svg: string;        // SVG path data for this layer
  pathCount: number;
  nodeCount: number;
}

export interface VectorizationResult {
  svg: string;
  pathCount: number;
  nodeCount: number;
  layers?: TraceLayer[];  // Multi-scan layers (for grayscale/color tracing)
}

export interface ConversionResult {
  svg: string;
  pathCount: number;
  nodeCount: number;
  width: number;
  height: number;
  processingTimeMs: number;
}

// ─── G-code Types ───────────────────────────────────────────────────────────

export interface GcodeSettings {
  feedRate: number;             // mm/min
  travelFeedRate: number;      // mm/min for rapid moves
  laserPowerMax: number;       // 0-1000 (S value)
  laserPowerMin: number;       // Power when moving (usually 0)
  headerCommands: string[];    // Custom header G-code
  footerCommands: string[];    // Custom footer G-code
}

export const DEFAULT_GCODE_SETTINGS: GcodeSettings = {
  feedRate: 1000,
  travelFeedRate: 3000,
  laserPowerMax: 1000,
  laserPowerMin: 0,
  headerCommands: [
    'G21 ; Set units to mm',
    'G90 ; Absolute positioning',
    'M5  ; Laser off',
  ],
  footerCommands: [
    'M5  ; Laser off',
    'G0 X0 Y0 ; Return home',
  ],
};

// ─── API Types ──────────────────────────────────────────────────────────────

export interface ConvertRequest {
  imageData: string;           // Base64-encoded image
  settings: ConversionSettings;
}

export interface ConvertResponse {
  success: boolean;
  result?: ConversionResult;
  error?: string;
}

export interface GcodeRequest {
  svg: string;
  settings: GcodeSettings;
}

export interface GcodeResponse {
  success: boolean;
  gcode?: string;
  error?: string;
}
