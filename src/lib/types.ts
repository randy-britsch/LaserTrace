// ─── Conversion Settings ────────────────────────────────────────────────────

export interface ConversionSettings {
  // Image preprocessing
  threshold: number;            // 0-255, binary threshold level
  thresholdMode: 'binary' | 'adaptive';
  edgeDetection: boolean;       // Enable Canny-style edge detection
  smoothing: number;            // 0-10, Gaussian blur sigma
  invert: boolean;              // Invert colors before tracing

  // Vectorization
  mode: 'line' | 'fill';       // Stroke-only or filled paths
  detailLevel: number;          // 0-10, controls turdSize (min area)
  pathSimplification: number;   // 0-10, Potrace alphaMax / curve tolerance
  minFeatureSize: number;       // Minimum feature area in pixels

  // Output
  outputWidth: number;          // Output width in mm
  outputHeight: number;         // Output height in mm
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
  mode: 'line',
  detailLevel: 5,
  pathSimplification: 5,
  minFeatureSize: 4,
  outputWidth: 100,
  outputHeight: 100,
  dpi: 96,
  engine: 'potrace',
};

// ─── Processing Pipeline Types ──────────────────────────────────────────────

export interface PreprocessResult {
  buffer: Buffer;
  width: number;
  height: number;
}

export interface VectorizationResult {
  svg: string;
  pathCount: number;
  nodeCount: number;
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
