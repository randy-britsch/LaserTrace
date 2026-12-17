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
  preserveCenterlineBranches?: boolean; // Avoid merging separate skeleton branches into wandering paths
  detailLevel: number;          // 0-10, controls turdSize (min area)
  pathSimplification: number;   // 0-10, Potrace alphaMax / curve tolerance
  minFeatureSize: number;       // Minimum feature area in pixels
  despeckle: number;            // 0-20, remove speckle artifacts (px radius)
  lineArtFillOverlays?: boolean; // Centerline mode: add compact filled dark details
  lineArtStrictOutline?: boolean; // Line-art mode: direct trace contours for source-faithful outlines
  skipQualityEnhancement?: boolean; // Preview mode: do not upscale before tracing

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

// ─── Laser Recommendation (dual-profile) ───────────────────────────────────

export type RecommendationConfidence = 'calibrated' | 'estimated' | 'reference_only';

export interface LaserRecommendation {
  power_percent: number;       // Laser power as % (0–100), midpoint of range
  speed_mm_min: number;        // Feed rate in mm/min, midpoint of range
  passes: number;              // Number of passes
  power_range?: [number, number];  // [low, high] power % range
  speed_range?: [number, number];  // [low, high] speed mm/min range
  passes_range?: [number, number]; // [low, high] passes range
  confidence: RecommendationConfidence;
  notes?: string;              // Guidance for this profile
}

// ─── Laser Setup Inputs (user questionnaire) ────────────────────────────────

export type LaserType = 'falcon' | 'falcon2' | 'falcon2pro' | 'other_diode' | 'co2' | 'unknown';
export type MaterialType =
  | 'basswood' | 'birch_plywood' | 'oak' | 'pine' | 'mdf' | 'bamboo'
  | 'acrylic_clear' | 'acrylic_colored'
  | 'leather' | 'paper' | 'cardboard' | 'fabric'
  | 'anodized_aluminum' | 'coated_metal' | 'stainless_steel'
  | 'slate' | 'glass' | 'ceramic'
  | 'unknown';
export type OperationType = 'light_mark' | 'dark_engrave' | 'photo_engrave' | 'cut' | 'deep_engrave';
export type Aggressiveness = 'safe' | 'balanced' | 'aggressive';
export type AirAssistStatus = 'yes' | 'no' | 'unknown';
export type SurfaceType = 'raw' | 'coated' | 'painted' | 'unfinished' | 'unknown';
export type FocusStatus = 'yes' | 'no' | 'unknown';

export interface LaserSetupInputs {
  laserType: LaserType;
  laserPowerWatts?: number;       // e.g. 10, 22, 40
  material: MaterialType;
  thicknessMm?: number;
  operationType: OperationType;
  aggressiveness: Aggressiveness;
  airAssist: AirAssistStatus;
  surfaceType: SurfaceType;
  focusReady: FocusStatus;
}

export const DEFAULT_LASER_SETUP: LaserSetupInputs = {
  laserType: 'unknown',
  material: 'unknown',
  operationType: 'light_mark',
  aggressiveness: 'safe',
  airAssist: 'unknown',
  surfaceType: 'unknown',
  focusReady: 'unknown',
};

export interface RefinedRecommendation {
  falcon: LaserRecommendation;
  general: LaserRecommendation;
  inputs: LaserSetupInputs;
  warnings: string[];          // e.g. "Thickness required for cutting"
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
    falcon?: LaserRecommendation;   // Falcon Design Space starting values
    general?: LaserRecommendation;  // General laser starting values
  };
}

// ─── Deep Relief Layer Definitions (Atomm pattern) ──────────────────────────

export interface DeepReliefLayerDef {
  label: string;         // Layer name
  purpose: string;       // What this layer does
  mode: string;          // Engrave mode (e.g. "fill", "scan")
  color: string;         // Layer identification color
  grayLow: number;       // Grayscale range low (0-255)
  grayHigh: number;      // Grayscale range high (0-255)
  power: number;         // Suggested laser power (% — kept for backward compat)
  speed: number;         // Suggested laser speed (mm/min — kept for backward compat)
  pass: number;          // Suggested number of passes (kept for backward compat)
  falcon: LaserRecommendation;   // Falcon Design Space starting values
  general: LaserRecommendation;  // General laser starting values (LightBurn, etc.)
  notes?: string;        // Additional layer guidance
}

export const DEEP_RELIEF_LAYERS_4: DeepReliefLayerDef[] = [
  {
    label: 'Light Pass', purpose: 'Surface marking — lightest engrave across the widest area',
    mode: 'fill', color: '#3b82f6', grayLow: 16, grayHigh: 245, power: 30, speed: 8000, pass: 1,
    falcon: {
      power_percent: 30, speed_mm_min: 8000, passes: 1, confidence: 'reference_only',
      power_range: [15, 40], speed_range: [6000, 10000],
      notes: 'Falcon starting range — light surface marking on wood/acrylic',
    },
    general: {
      power_percent: 15, speed_mm_min: 800, passes: 1, confidence: 'reference_only',
      power_range: [10, 20], speed_range: [600, 1000],
      notes: 'General starting range: 10–20% power, 600–1000 mm/min',
    },
  },
  {
    label: 'Mid Tones', purpose: 'Medium depth — adds tonal variation to mid-gray areas',
    mode: 'fill', color: '#ef4444', grayLow: 16, grayHigh: 130, power: 55, speed: 5500, pass: 1,
    falcon: {
      power_percent: 55, speed_mm_min: 5500, passes: 1, confidence: 'reference_only',
      power_range: [30, 80], speed_range: [3000, 8000],
      notes: 'Falcon starting range — photo-style engraving, mid-tones',
    },
    general: {
      power_percent: 20, speed_mm_min: 600, passes: 1, confidence: 'reference_only',
      power_range: [15, 25], speed_range: [400, 800],
      notes: 'General starting range: 15–25% power, 400–800 mm/min',
    },
  },
  {
    label: 'Dark Areas', purpose: 'Deeper engrave — concentrates on dark regions for added depth',
    mode: 'fill', color: '#22c55e', grayLow: 0, grayHigh: 65, power: 70, speed: 3500, pass: 1,
    falcon: {
      power_percent: 70, speed_mm_min: 3500, passes: 1, confidence: 'reference_only',
      power_range: [40, 100], speed_range: [1500, 6000],
      notes: 'Falcon starting range — deep engraving, dark areas',
    },
    general: {
      power_percent: 30, speed_mm_min: 500, passes: 1, confidence: 'reference_only',
      power_range: [25, 40], speed_range: [300, 600],
      notes: 'General starting range: 25–40% power, 300–600 mm/min',
    },
  },
  {
    label: 'Deepest Cut', purpose: 'Maximum depth — strongest burn on the darkest pixels only',
    mode: 'fill', color: '#a855f7', grayLow: 0, grayHigh: 25, power: 100, speed: 350, pass: 2,
    falcon: {
      power_percent: 100, speed_mm_min: 350, passes: 2, confidence: 'reference_only',
      power_range: [80, 100], speed_range: [175, 500], passes_range: [1, 3],
      notes: 'Falcon starting range — cutting-depth burn, slowest pass',
    },
    general: {
      power_percent: 45, speed_mm_min: 250, passes: 1, confidence: 'reference_only',
      power_range: [35, 60], speed_range: [150, 400], passes_range: [1, 2],
      notes: 'General starting range: 35–60% power, 150–400 mm/min',
    },
  },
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
 * Each layer includes both Falcon and general laser starting values.
 */
export function generateDeepReliefLayers(count?: number): DeepReliefLayerDef[] {
  const n = Math.max(4, Math.min(12, count || 4));
  if (n === 4) return DEEP_RELIEF_LAYERS_4;

  const layers: DeepReliefLayerDef[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1); // 0 (lightest) to 1 (deepest)
    const grayHigh = Math.round(245 - t * 220);  // 245 → 25

    // Falcon profile — realistic diode laser ranges:
    //   power: 15% (lightest) → 100% (deepest)
    //   speed: 10000 mm/min (light engrave) → 350 mm/min (cutting-depth)
    //   Light layers = fast engraving. Deepest = slow cutting speed.
    const falconPower = Math.round(15 + t * 85);        // 15 → 100
    const falconSpeed = Math.round(10000 * Math.pow(350 / 10000, t)); // log curve: 10000 → 350
    const falconPasses = t > 0.85 ? 2 : 1;
    // Falcon speed ranges widen as depth increases
    const fSpeedLow  = Math.round(falconSpeed * 0.7);
    const fSpeedHigh = Math.round(falconSpeed * 1.3);
    const fPowerLow  = Math.max(10, Math.round(falconPower * 0.7));
    const fPowerHigh = Math.min(100, Math.round(falconPower * 1.3));

    // General profile: power 15→45%, speed 800→250 mm/min
    const generalPower = Math.round(15 + t * 30);
    const generalSpeed = Math.round(800 - t * 550);

    const label = i === 0 ? 'Lightest' : i === n - 1 ? 'Deepest' : `Layer ${i + 1}`;
    const purpose = i === 0
      ? 'Surface marking — lightest engrave'
      : i === n - 1
        ? 'Maximum depth — strongest burn'
        : `Intermediate depth layer ${i + 1} of ${n}`;

    layers.push({
      label,
      purpose,
      mode: 'fill',
      color: LAYER_COLORS[i % LAYER_COLORS.length],
      grayLow: i < n / 2 ? 16 : 0,
      grayHigh,
      power: falconPower,
      speed: falconSpeed,
      pass: falconPasses,
      falcon: {
        power_percent: falconPower,
        speed_mm_min: falconSpeed,
        passes: falconPasses,
        confidence: 'reference_only',
        power_range: [fPowerLow, fPowerHigh],
        speed_range: [fSpeedLow, fSpeedHigh],
        passes_range: falconPasses > 1 ? [1, 3] : undefined,
        notes: `Falcon starting range — layer ${i + 1} of ${n}`,
      },
      general: {
        power_percent: generalPower,
        speed_mm_min: generalSpeed,
        passes: 1,
        confidence: 'reference_only',
        power_range: [Math.max(10, generalPower - 5), generalPower + 5],
        speed_range: [Math.max(100, generalSpeed - 100), generalSpeed + 100],
        notes: `General starting range — layer ${i + 1} of ${n}`,
      },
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
  | 'satin_traced_lines'
  | 'bean_stitch'
  | 'zigzag'
  | 'ripple_stitch'
  | 'manual_stitch'
  | 'contour_fill'
  | 'circular_fill'
  | 'meander_fill';

export type EmbroideryUnderlayType =
  | 'none'
  | 'center_run'
  | 'edge_run'
  | 'contour'
  | 'zigzag_parallel'
  | 'perpendicular';

export type EmbroideryLetteringStyle = 'font_default' | 'satin' | 'running';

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

/**
 * User-facing perception-category hint (“I know what this picture is”).
 * Picked from the Image category hint under Advanced tracing options. When the user
 * picks any value other than `'auto'` / `'other'`, the API short-
 * circuits the perception auto-classifier and uses this category
 * directly. See `PerceptionCategoryHint` in
 * `src/app/api/color-trace/perception-classify.ts`.
 */
export type PerceptionCategoryHint =
  | 'auto'
  | 'architecture'
  | 'logo'
  | 'cartoon'
  | 'botanical'
  | 'figure'
  | 'other';

export interface EmbroiderySettings {
  targetFormat: EmbroideryFormat;
  stitchType: EmbroideryStitchType;
  /** Controls authored embroidery text without changing artwork stitch planning. */
  letteringStyle?: EmbroideryLetteringStyle;
  artworkStyle: ArtworkStyle;
  /**
   * Optional perception-category hint set by the user. `'auto'`
   * (default) lets the auto-classifier decide; `'other'` also defers
   * to the classifier (but tags the source for telemetry); anything
   * else overrides the classifier verdict.
   */
  perceptionCategoryHint?: PerceptionCategoryHint;
  hoopWidth: number;           // mm
  hoopHeight: number;          // mm
  designWidthMm?: number | null; // Desired width in the source artwork orientation, independent of hoop
  imageRotationDeg?: 0 | 90 | -90; // Raster artwork rotation before tracing and export
  threadColors: string[];      // Hex colors assigned across traced paths
  runningStitchLength: number; // mm
  fillStitchLength: number;    // mm
  rowSpacing: number;          // mm
  /** Modern filled-artwork method. */
  fillMethod?: 'tatami' | 'tatami_underlay';
  /** Underlay pattern used beneath satin and fill stitches. */
  underlayType?: EmbroideryUnderlayType;
  pullCompensation: number;    // mm
  fabricColor: string;         // Hex color for preview fabric background
  outlineOnly?: boolean;       // Skip fill, satin outlines only (tone-on-tone embroidery)
  satinBorder?: boolean;       // Legacy/no-op; outline-only handles its own edge border
  stitchScaleCompensation?: number; // Internal: stitch params are pre-expanded before hoop fitting
  directSvgSparseFill?: boolean; // Internal: direct SVG filled artwork may use route-level sparse fill spacing
  flatOutlinedIllustration?: boolean; // Internal: detailed outlined clipart uses sparse fills and consolidated travel
  letteringGraphics?: boolean; // Internal: preserve traced filled lettering and graphics as filled regions
  letteringGraphicsOmitWhite?: boolean; // Internal: omit white background/counter regions on white paper
  letteringGraphicsTransparentSource?: boolean; // Internal: permit contained support in transparent lettering artwork
  trimJumpDistanceMm?: number; // Internal: jumps above this distance get a trim first
  /** Opt in to v2 classification of eligible simple filled regions as satin columns. */
  automaticSatinConversion?: boolean;
  /** Coverage for the satin traced-lines stitch plan. */
  satinLineScope?: 'all' | 'thin';
  /** Detail handling for image-backed satin designs at 50 mm wide or less. */
  satinSmallDesignDetail?: 'simplify' | 'keep';
  /** Internal: the image-backed every-line plan keeps crowded details as narrow satin. */
  fullSatinCoverage?: boolean;
  /** Internal result of classifying the source image as thin line art. */
  detectedThinLineArt?: boolean;
  /**
   * Optional embroidery engine selector. Defaults to v1 (the current
   * `digitize` pipeline). Setting `'v2'` routes through the new
   * `svgToStitchPlanV2` IR pipeline. Setting `'perception'` selects the
   * deterministic-CV detection layer (M-perc-0 scaffold — currently
   * unimplemented; the dispatcher throws a clear error). The runtime
   * resolver also honours the `EMBROIDERY_ENGINE` env var;
   * see `src/lib/embroidery-v2/feature-flag.ts`.
   */
  engine?: 'v1' | 'v2' | 'perception';
}

export const DEFAULT_EMBROIDERY_SETTINGS: EmbroiderySettings = {
  targetFormat: 'pes',
  stitchType: 'outline_light_fill',
  letteringStyle: 'font_default',
  artworkStyle: 'auto',
  perceptionCategoryHint: 'auto',
  hoopWidth: 100,
  hoopHeight: 100,
  designWidthMm: null,
  imageRotationDeg: 0,
  threadColors: ['#111827', '#dc2626', '#2563eb', '#16a34a'],
  runningStitchLength: 2.5,
  fillStitchLength: 4.0,
  rowSpacing: 0.42,
  fillMethod: 'tatami_underlay',
  underlayType: 'perpendicular',
  pullCompensation: 0.1,
  fabricColor: '#ffffff',
  automaticSatinConversion: false,
  satinLineScope: 'all',
  satinSmallDesignDetail: 'simplify',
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
