// ─── Trace Types (inspired by Inkscape's TracingEngine) ─────────────────────

export type TraceType =
  | 'brightness'          // Single brightness threshold (default)
  | 'brightness_multi'    // Multi-pass brightness scanning (legacy, mapped to deep_relief)
  | 'deep_relief'         // N-layer deep relief for 3D engraving (4–12 layers)
  | 'canny'               // Canny edge detection with hysteresis
  | 'quant_color'         // Color quantization tracing
  | 'quant_mono';         // Monochrome quantization (banding)

// ─── Conversion Settings ────────────────────────────────────────────────────

export type OutputUnit = 'mm' | 'in';

export interface TextMask {
  x: number;
  y: number;
  width: number;
  height: number;
  padding: number;
}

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
  dpi: number;                  // DPI metadata for downstream software (default 96)

  // Deep Relief
  deepReliefLayers: number;     // Number of depth layers (4-12)

  // Engine selection
  engine: 'potrace' | 'imagetracerjs';

  // Text detection masking
  textMasks?: TextMask[];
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
  deepReliefLayers: 4,
  engine: 'potrace',
};

// ─── Processing Pipeline Types ──────────────────────────────────────────────

export interface PreprocessResult {
  buffer: Buffer;
  width: number;
  height: number;
}

export type ImageQualityLevel = 'good' | 'fair' | 'poor';

export interface ImageQualityReport {
  originalWidth: number;
  originalHeight: number;
  effectiveWidth: number;
  effectiveHeight: number;
  megapixels: number;
  score: number;
  level: ImageQualityLevel;
  needsUpscale: boolean;
  upscaled: boolean;
  upscaleFactor: number;
  contrastScore: number;
  sharpnessScore: number;
  edgeDensity: number;
  reasons: string[];
  recommendation: string;
}

export interface TraceLayer {
  style: string;      // CSS fill/stroke style
  svg: string;        // SVG path data for this layer
  pathCount: number;
  nodeCount: number;
  label?: string;     // Human-readable layer name (e.g. "Layer 1 — Light Pass")
  laserHint?: {       // Suggested laser settings for this layer
    power: number;    // Laser power (percent or S-value)
    speed: number;    // Feed rate (mm/min)
    pass: number;     // Number of passes
  };
}

// ─── Deep Relief Layer Definitions (Atomm pattern) ──────────────────────────

export interface DeepReliefLayerDef {
  label: string;
  color: string;       // Layer identification color
  grayLow: number;     // Grayscale range low (0-255)
  grayHigh: number;    // Grayscale range high (0-255)
  power: number;       // Suggested laser power
  speed: number;       // Suggested laser speed (mm/min)
  pass: number;        // Suggested number of passes
}

export const DEEP_RELIEF_LAYERS_4: DeepReliefLayerDef[] = [
  { label: 'Light Pass',    color: '#3b82f6', grayLow: 16, grayHigh: 245, power: 25, speed: 550, pass: 1 },
  { label: 'Mid Tones',     color: '#ef4444', grayLow: 16, grayHigh: 130, power: 25, speed: 450, pass: 1 },
  { label: 'Dark Areas',    color: '#22c55e', grayLow: 0,  grayHigh: 65,  power: 30, speed: 450, pass: 1 },
  { label: 'Deepest Cut',   color: '#a855f7', grayLow: 0,  grayHigh: 25,  power: 50, speed: 175, pass: 1 },
];

// Colors for up to 12 layers — visually distinct for laser software
const LAYER_COLORS = [
  '#3b82f6', '#ef4444', '#22c55e', '#a855f7',
  '#f59e0b', '#06b6d4', '#ec4899', '#84cc16',
  '#6366f1', '#14b8a6', '#f97316', '#8b5cf6',
];

/**
 * Generate N evenly-distributed deep relief layer definitions.
 * Interpolates grayscale bands and power/speed from light (layer 1) to deep (layer N).
 */
export function generateDeepReliefLayers(count?: number): DeepReliefLayerDef[] {
  const n = Math.max(4, Math.min(12, count || 4));
  if (n === 4) return DEEP_RELIEF_LAYERS_4;

  const layers: DeepReliefLayerDef[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1); // 0 (lightest) to 1 (deepest)
    const grayHigh = Math.round(245 - t * 220);  // 245 → 25
    const power = Math.round(25 + t * 25);        // 25 → 50
    const speed = Math.round(550 - t * 375);      // 550 → 175
    layers.push({
      label: i === 0 ? 'Lightest' : i === n - 1 ? 'Deepest' : `Layer ${i + 1}`,
      color: LAYER_COLORS[i % LAYER_COLORS.length],
      grayLow: i < n / 2 ? 16 : 0,
      grayHigh,
      power,
      speed,
      pass: 1,
    });
  }
  return layers;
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
  quality?: ImageQualityReport;
}

// ─── G-code Types ───────────────────────────────────────────────────────────

export type GcodeMode = 'vector' | 'raster';
export type ScanDirection = 'horizontal' | 'vertical';

export interface GcodeSettings {
  mode: GcodeMode;              // Vector (path-following) or raster (scanline)
  feedRate: number;             // mm/min
  travelFeedRate: number;      // mm/min for rapid moves
  laserPowerMax: number;       // 0-1000 (S value)
  laserPowerMin: number;       // Power when moving (usually 0)
  headerCommands: string[];    // Custom header G-code
  footerCommands: string[];    // Custom footer G-code
  // Raster-specific settings
  pixelSize: number;           // mm per pixel (scan resolution), e.g. 0.1
  scanDirection: ScanDirection; // horizontal (Y-scan) or vertical (X-scan)
  overscan: number;            // mm to overshoot past edges for deceleration
  biDirectional: boolean;      // Alternate scan direction each line
}

export const DEFAULT_GCODE_SETTINGS: GcodeSettings = {
  mode: 'vector',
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
  pixelSize: 0.1,
  scanDirection: 'horizontal',
  overscan: 0,
  biDirectional: true,
};

// ─── Embroidery / Ink/Stitch Types ─────────────────────────────────────────

export type EmbroideryFormat =
  | 'pes'
  | 'dst'
  | 'jef'
  | 'vp3'
  | 'exp'
  | 'pec'
  | 'xxx'
  | 'u01'
  | 'tbf';

export type EmbroideryStitchType =
  | 'running_stitch'
  | 'auto_fill'
  | 'auto_fill_outline'
  | 'outline_light_fill'
  | 'whitework'
  | 'satin_column'
  | 'bean_stitch'
  | 'zigzag'
  | 'contour_fill'
  | 'circular_fill'
  | 'meander_fill';

export interface EmbroideryFormatOption {
  value: EmbroideryFormat;
  label: string;
  machineHint: string;
}

export const EMBROIDERY_FORMAT_OPTIONS: EmbroideryFormatOption[] = [
  { value: 'pes', label: 'PES', machineHint: 'Brother, Baby Lock, Bernina Deco' },
  { value: 'dst', label: 'DST', machineHint: 'Tajima and many commercial machines' },
  { value: 'jef', label: 'JEF', machineHint: 'Janome, Elna, Kenmore' },
  { value: 'vp3', label: 'VP3', machineHint: 'Husqvarna Viking, Pfaff' },
  { value: 'exp', label: 'EXP', machineHint: 'Melco, Bernina' },
  { value: 'pec', label: 'PEC', machineHint: 'Brother/Baby Lock companion format' },
  { value: 'xxx', label: 'XXX', machineHint: 'Singer' },
  { value: 'u01', label: 'U01', machineHint: 'Barudan' },
  { value: 'tbf', label: 'TBF', machineHint: 'Tajima binary format' },
];

export type ArtworkStyle = 'auto' | 'line_art' | 'logo' | 'cartoon_render' | 'shaded';

export interface EmbroiderySettings {
  targetFormat: EmbroideryFormat;
  stitchType: EmbroideryStitchType;
  artworkStyle: ArtworkStyle;
  hoopWidth: number;           // mm
  hoopHeight: number;          // mm
  threadColors: string[];      // Hex colors assigned across traced paths
  runningStitchLength: number; // mm
  fillStitchLength: number;    // mm
  rowSpacing: number;          // mm
  pullCompensation: number;    // mm
  fabricColor: string;         // Hex color for preview fabric background
  outlineOnly?: boolean;       // Skip fill, satin outlines only (tone-on-tone embroidery)
  satinBorder?: boolean;       // Legacy/no-op; outline-only handles its own edge border
  /**
   * PES file format variant for direct export. `'v1'` (default) writes the
   * minimal PES v1 truncated file. `'v6'` writes a PES v6 truncated file
   * which embeds the design name + per-thread brand/code/description
   * metadata visible in PE-Design and on Brother machines that surface
   * thread labels. PEC stitch data is byte-identical between the two.
   * Has no effect when `targetFormat` is not `'pes'`.
   */
  pesVersion?: 'v1' | 'v6';
}

export const DEFAULT_EMBROIDERY_SETTINGS: EmbroiderySettings = {
  targetFormat: 'pes',
  stitchType: 'outline_light_fill',
  artworkStyle: 'auto',
  hoopWidth: 100,
  hoopHeight: 100,
  threadColors: ['#111827', '#dc2626', '#2563eb', '#16a34a'],
  runningStitchLength: 2.5,
  fillStitchLength: 4.0,
  rowSpacing: 0.7,
  pullCompensation: 0.1,
  fabricColor: '#ede8df',
  pesVersion: 'v6',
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
