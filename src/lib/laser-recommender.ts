/**
 * Laser Recommender Engine
 *
 * Takes user-provided setup inputs (laser model, material, operation type, etc.)
 * and produces refined Falcon and general laser recommendations with confidence
 * scoring. More inputs = tighter ranges = higher confidence.
 */

import type {
  LaserSetupInputs,
  LaserRecommendation,
  RefinedRecommendation,
  RecommendationConfidence,
  MaterialType,
  OperationType,
  Aggressiveness,
} from './types';

// ─── Material Presets ───────────────────────────────────────────────────────
// Each preset defines a base Falcon recommendation per operation type.
// Values are midpoints; ranges are derived from confidence + aggressiveness.

interface MaterialPreset {
  label: string;
  category: 'wood' | 'plastic' | 'leather' | 'paper' | 'metal' | 'stone' | 'glass' | 'other';
  falcon: Record<OperationType, { power: number; speed: number; passes: number }>;
  general: Record<OperationType, { power: number; speed: number; passes: number }>;
  /** Materials that need thickness for cutting */
  cutNeedsThickness: boolean;
}

const MATERIAL_PRESETS: Record<Exclude<MaterialType, 'unknown'>, MaterialPreset> = {
  basswood: {
    label: 'Basswood', category: 'wood', cutNeedsThickness: true,
    falcon: {
      light_mark:    { power: 25, speed: 8000,  passes: 1 },
      dark_engrave:  { power: 60, speed: 5000,  passes: 1 },
      photo_engrave: { power: 50, speed: 6000,  passes: 1 },
      deep_engrave:  { power: 80, speed: 2500,  passes: 2 },
      cut:           { power: 100, speed: 300,  passes: 2 },
    },
    general: {
      light_mark:    { power: 15, speed: 800,   passes: 1 },
      dark_engrave:  { power: 30, speed: 500,   passes: 1 },
      photo_engrave: { power: 25, speed: 600,   passes: 1 },
      deep_engrave:  { power: 40, speed: 350,   passes: 2 },
      cut:           { power: 50, speed: 200,   passes: 2 },
    },
  },
  pine: {
    label: 'Pine', category: 'wood', cutNeedsThickness: true,
    falcon: {
      light_mark:    { power: 20, speed: 8000,  passes: 1 },
      dark_engrave:  { power: 55, speed: 5000,  passes: 1 },
      photo_engrave: { power: 45, speed: 6000,  passes: 1 },
      deep_engrave:  { power: 75, speed: 3000,  passes: 2 },
      cut:           { power: 100, speed: 250,  passes: 2 },
    },
    general: {
      light_mark:    { power: 12, speed: 800,   passes: 1 },
      dark_engrave:  { power: 28, speed: 500,   passes: 1 },
      photo_engrave: { power: 22, speed: 600,   passes: 1 },
      deep_engrave:  { power: 38, speed: 350,   passes: 2 },
      cut:           { power: 48, speed: 180,   passes: 2 },
    },
  },
  birch_plywood: {
    label: 'Birch Plywood', category: 'wood', cutNeedsThickness: true,
    falcon: {
      light_mark:    { power: 25, speed: 7500,  passes: 1 },
      dark_engrave:  { power: 65, speed: 4500,  passes: 1 },
      photo_engrave: { power: 55, speed: 5500,  passes: 1 },
      deep_engrave:  { power: 85, speed: 2000,  passes: 2 },
      cut:           { power: 100, speed: 250,  passes: 3 },
    },
    general: {
      light_mark:    { power: 15, speed: 750,   passes: 1 },
      dark_engrave:  { power: 32, speed: 450,   passes: 1 },
      photo_engrave: { power: 28, speed: 550,   passes: 1 },
      deep_engrave:  { power: 42, speed: 300,   passes: 2 },
      cut:           { power: 55, speed: 150,   passes: 3 },
    },
  },
  oak: {
    label: 'Oak', category: 'wood', cutNeedsThickness: true,
    falcon: {
      light_mark:    { power: 30, speed: 7000,  passes: 1 },
      dark_engrave:  { power: 70, speed: 4000,  passes: 1 },
      photo_engrave: { power: 60, speed: 5000,  passes: 1 },
      deep_engrave:  { power: 90, speed: 2000,  passes: 2 },
      cut:           { power: 100, speed: 200,  passes: 3 },
    },
    general: {
      light_mark:    { power: 18, speed: 700,   passes: 1 },
      dark_engrave:  { power: 35, speed: 400,   passes: 1 },
      photo_engrave: { power: 30, speed: 500,   passes: 1 },
      deep_engrave:  { power: 45, speed: 300,   passes: 2 },
      cut:           { power: 55, speed: 120,   passes: 3 },
    },
  },
  mdf: {
    label: 'MDF', category: 'wood', cutNeedsThickness: true,
    falcon: {
      light_mark:    { power: 20, speed: 8000,  passes: 1 },
      dark_engrave:  { power: 55, speed: 5500,  passes: 1 },
      photo_engrave: { power: 45, speed: 6500,  passes: 1 },
      deep_engrave:  { power: 75, speed: 3000,  passes: 2 },
      cut:           { power: 100, speed: 300,  passes: 2 },
    },
    general: {
      light_mark:    { power: 12, speed: 800,   passes: 1 },
      dark_engrave:  { power: 28, speed: 500,   passes: 1 },
      photo_engrave: { power: 22, speed: 600,   passes: 1 },
      deep_engrave:  { power: 38, speed: 350,   passes: 2 },
      cut:           { power: 50, speed: 200,   passes: 2 },
    },
  },
  bamboo: {
    label: 'Bamboo', category: 'wood', cutNeedsThickness: true,
    falcon: {
      light_mark:    { power: 25, speed: 7500,  passes: 1 },
      dark_engrave:  { power: 60, speed: 5000,  passes: 1 },
      photo_engrave: { power: 50, speed: 6000,  passes: 1 },
      deep_engrave:  { power: 80, speed: 2500,  passes: 2 },
      cut:           { power: 100, speed: 280,  passes: 2 },
    },
    general: {
      light_mark:    { power: 15, speed: 750,   passes: 1 },
      dark_engrave:  { power: 30, speed: 480,   passes: 1 },
      photo_engrave: { power: 25, speed: 580,   passes: 1 },
      deep_engrave:  { power: 40, speed: 320,   passes: 2 },
      cut:           { power: 50, speed: 180,   passes: 2 },
    },
  },
  acrylic_clear: {
    label: 'Clear Acrylic', category: 'plastic', cutNeedsThickness: true,
    falcon: {
      light_mark:    { power: 30, speed: 6000,  passes: 1 },
      dark_engrave:  { power: 65, speed: 4000,  passes: 1 },
      photo_engrave: { power: 55, speed: 5000,  passes: 1 },
      deep_engrave:  { power: 85, speed: 2000,  passes: 2 },
      cut:           { power: 100, speed: 200,  passes: 3 },
    },
    general: {
      light_mark:    { power: 18, speed: 700,   passes: 1 },
      dark_engrave:  { power: 35, speed: 400,   passes: 1 },
      photo_engrave: { power: 28, speed: 500,   passes: 1 },
      deep_engrave:  { power: 45, speed: 280,   passes: 2 },
      cut:           { power: 55, speed: 130,   passes: 3 },
    },
  },
  acrylic_colored: {
    label: 'Colored Acrylic', category: 'plastic', cutNeedsThickness: true,
    falcon: {
      light_mark:    { power: 25, speed: 7000,  passes: 1 },
      dark_engrave:  { power: 60, speed: 4500,  passes: 1 },
      photo_engrave: { power: 50, speed: 5500,  passes: 1 },
      deep_engrave:  { power: 80, speed: 2200,  passes: 2 },
      cut:           { power: 100, speed: 220,  passes: 3 },
    },
    general: {
      light_mark:    { power: 15, speed: 750,   passes: 1 },
      dark_engrave:  { power: 32, speed: 420,   passes: 1 },
      photo_engrave: { power: 25, speed: 520,   passes: 1 },
      deep_engrave:  { power: 42, speed: 300,   passes: 2 },
      cut:           { power: 52, speed: 140,   passes: 3 },
    },
  },
  leather: {
    label: 'Leather', category: 'leather', cutNeedsThickness: true,
    falcon: {
      light_mark:    { power: 15, speed: 8000,  passes: 1 },
      dark_engrave:  { power: 40, speed: 5000,  passes: 1 },
      photo_engrave: { power: 35, speed: 6000,  passes: 1 },
      deep_engrave:  { power: 60, speed: 3000,  passes: 1 },
      cut:           { power: 80, speed: 400,   passes: 1 },
    },
    general: {
      light_mark:    { power: 10, speed: 800,   passes: 1 },
      dark_engrave:  { power: 22, speed: 500,   passes: 1 },
      photo_engrave: { power: 18, speed: 600,   passes: 1 },
      deep_engrave:  { power: 32, speed: 350,   passes: 1 },
      cut:           { power: 40, speed: 250,   passes: 1 },
    },
  },
  paper: {
    label: 'Paper', category: 'paper', cutNeedsThickness: false,
    falcon: {
      light_mark:    { power: 8,  speed: 10000, passes: 1 },
      dark_engrave:  { power: 15, speed: 8000,  passes: 1 },
      photo_engrave: { power: 12, speed: 9000,  passes: 1 },
      deep_engrave:  { power: 20, speed: 6000,  passes: 1 },
      cut:           { power: 30, speed: 1500,  passes: 1 },
    },
    general: {
      light_mark:    { power: 5,  speed: 900,   passes: 1 },
      dark_engrave:  { power: 10, speed: 700,   passes: 1 },
      photo_engrave: { power: 8,  speed: 800,   passes: 1 },
      deep_engrave:  { power: 12, speed: 550,   passes: 1 },
      cut:           { power: 18, speed: 400,   passes: 1 },
    },
  },
  cardboard: {
    label: 'Cardboard', category: 'paper', cutNeedsThickness: true,
    falcon: {
      light_mark:    { power: 12, speed: 9000,  passes: 1 },
      dark_engrave:  { power: 25, speed: 7000,  passes: 1 },
      photo_engrave: { power: 20, speed: 8000,  passes: 1 },
      deep_engrave:  { power: 35, speed: 5000,  passes: 1 },
      cut:           { power: 50, speed: 800,   passes: 1 },
    },
    general: {
      light_mark:    { power: 8,  speed: 850,   passes: 1 },
      dark_engrave:  { power: 15, speed: 600,   passes: 1 },
      photo_engrave: { power: 12, speed: 700,   passes: 1 },
      deep_engrave:  { power: 20, speed: 450,   passes: 1 },
      cut:           { power: 28, speed: 350,   passes: 1 },
    },
  },
  fabric: {
    label: 'Fabric', category: 'other', cutNeedsThickness: false,
    falcon: {
      light_mark:    { power: 10, speed: 9000,  passes: 1 },
      dark_engrave:  { power: 20, speed: 7000,  passes: 1 },
      photo_engrave: { power: 18, speed: 7500,  passes: 1 },
      deep_engrave:  { power: 30, speed: 5000,  passes: 1 },
      cut:           { power: 40, speed: 1000,  passes: 1 },
    },
    general: {
      light_mark:    { power: 6,  speed: 850,   passes: 1 },
      dark_engrave:  { power: 12, speed: 650,   passes: 1 },
      photo_engrave: { power: 10, speed: 700,   passes: 1 },
      deep_engrave:  { power: 18, speed: 480,   passes: 1 },
      cut:           { power: 22, speed: 380,   passes: 1 },
    },
  },
  anodized_aluminum: {
    label: 'Anodized Aluminum', category: 'metal', cutNeedsThickness: false,
    falcon: {
      light_mark:    { power: 40, speed: 7000,  passes: 1 },
      dark_engrave:  { power: 80, speed: 5000,  passes: 1 },
      photo_engrave: { power: 70, speed: 6000,  passes: 1 },
      deep_engrave:  { power: 100, speed: 3000, passes: 2 },
      cut:           { power: 100, speed: 500,  passes: 3 },
    },
    general: {
      light_mark:    { power: 25, speed: 700,   passes: 1 },
      dark_engrave:  { power: 45, speed: 400,   passes: 1 },
      photo_engrave: { power: 38, speed: 500,   passes: 1 },
      deep_engrave:  { power: 55, speed: 280,   passes: 2 },
      cut:           { power: 60, speed: 150,   passes: 3 },
    },
  },
  coated_metal: {
    label: 'Coated Metal', category: 'metal', cutNeedsThickness: false,
    falcon: {
      light_mark:    { power: 50, speed: 6000,  passes: 1 },
      dark_engrave:  { power: 85, speed: 4000,  passes: 1 },
      photo_engrave: { power: 75, speed: 5000,  passes: 1 },
      deep_engrave:  { power: 100, speed: 2500, passes: 2 },
      cut:           { power: 100, speed: 400,  passes: 4 },
    },
    general: {
      light_mark:    { power: 30, speed: 650,   passes: 1 },
      dark_engrave:  { power: 48, speed: 380,   passes: 1 },
      photo_engrave: { power: 40, speed: 450,   passes: 1 },
      deep_engrave:  { power: 58, speed: 250,   passes: 2 },
      cut:           { power: 65, speed: 120,   passes: 4 },
    },
  },
  stainless_steel: {
    label: 'Stainless Steel', category: 'metal', cutNeedsThickness: false,
    falcon: {
      light_mark:    { power: 60, speed: 5000,  passes: 1 },
      dark_engrave:  { power: 90, speed: 3500,  passes: 2 },
      photo_engrave: { power: 80, speed: 4000,  passes: 1 },
      deep_engrave:  { power: 100, speed: 2000, passes: 3 },
      cut:           { power: 100, speed: 200,  passes: 5 },
    },
    general: {
      light_mark:    { power: 35, speed: 550,   passes: 1 },
      dark_engrave:  { power: 55, speed: 350,   passes: 2 },
      photo_engrave: { power: 45, speed: 400,   passes: 1 },
      deep_engrave:  { power: 65, speed: 220,   passes: 3 },
      cut:           { power: 70, speed: 100,   passes: 5 },
    },
  },
  slate: {
    label: 'Slate', category: 'stone', cutNeedsThickness: false,
    falcon: {
      light_mark:    { power: 35, speed: 7000,  passes: 1 },
      dark_engrave:  { power: 70, speed: 4500,  passes: 1 },
      photo_engrave: { power: 60, speed: 5500,  passes: 1 },
      deep_engrave:  { power: 90, speed: 2500,  passes: 2 },
      cut:           { power: 100, speed: 200,  passes: 5 },
    },
    general: {
      light_mark:    { power: 20, speed: 700,   passes: 1 },
      dark_engrave:  { power: 38, speed: 420,   passes: 1 },
      photo_engrave: { power: 32, speed: 500,   passes: 1 },
      deep_engrave:  { power: 50, speed: 280,   passes: 2 },
      cut:           { power: 60, speed: 100,   passes: 5 },
    },
  },
  glass: {
    label: 'Glass', category: 'glass', cutNeedsThickness: false,
    falcon: {
      light_mark:    { power: 40, speed: 6000,  passes: 1 },
      dark_engrave:  { power: 75, speed: 4000,  passes: 2 },
      photo_engrave: { power: 65, speed: 5000,  passes: 1 },
      deep_engrave:  { power: 95, speed: 2000,  passes: 3 },
      cut:           { power: 100, speed: 150,  passes: 5 },
    },
    general: {
      light_mark:    { power: 22, speed: 650,   passes: 1 },
      dark_engrave:  { power: 42, speed: 380,   passes: 2 },
      photo_engrave: { power: 35, speed: 450,   passes: 1 },
      deep_engrave:  { power: 55, speed: 220,   passes: 3 },
      cut:           { power: 65, speed: 80,    passes: 5 },
    },
  },
  ceramic: {
    label: 'Ceramic', category: 'other', cutNeedsThickness: false,
    falcon: {
      light_mark:    { power: 45, speed: 6000,  passes: 1 },
      dark_engrave:  { power: 80, speed: 4000,  passes: 2 },
      photo_engrave: { power: 70, speed: 5000,  passes: 1 },
      deep_engrave:  { power: 100, speed: 2000, passes: 3 },
      cut:           { power: 100, speed: 150,  passes: 5 },
    },
    general: {
      light_mark:    { power: 25, speed: 650,   passes: 1 },
      dark_engrave:  { power: 45, speed: 380,   passes: 2 },
      photo_engrave: { power: 38, speed: 450,   passes: 1 },
      deep_engrave:  { power: 58, speed: 220,   passes: 3 },
      cut:           { power: 65, speed: 80,    passes: 5 },
    },
  },
};

// ─── Confidence Scoring ─────────────────────────────────────────────────────

/**
 * Score how much info the user has provided (0–1).
 * More answers → tighter ranges → higher confidence.
 */
export function scoreInputCompleteness(inputs: LaserSetupInputs): number {
  let score = 0;
  const weights = {
    laserType: 0.15,
    laserPower: 0.10,
    material: 0.25,
    thickness: 0.10,
    operationType: 0.15,
    aggressiveness: 0.05,
    airAssist: 0.05,
    surfaceType: 0.05,
    focusReady: 0.10,
  };

  if (inputs.laserType !== 'unknown') score += weights.laserType;
  if (inputs.laserPowerWatts && inputs.laserPowerWatts > 0) score += weights.laserPower;
  if (inputs.material !== 'unknown') score += weights.material;
  if (inputs.thicknessMm && inputs.thicknessMm > 0) score += weights.thickness;
  // operationType always has a value
  score += weights.operationType;
  if (inputs.aggressiveness !== 'safe') score += weights.aggressiveness;
  if (inputs.airAssist !== 'unknown') score += weights.airAssist;
  if (inputs.surfaceType !== 'unknown') score += weights.surfaceType;
  if (inputs.focusReady !== 'unknown') score += weights.focusReady;

  return Math.min(1, score);
}

function confidenceFromScore(score: number): RecommendationConfidence {
  if (score >= 0.80) return 'calibrated';
  if (score >= 0.50) return 'estimated';
  return 'reference_only';
}

function confidenceLabelFromScore(score: number): string {
  if (score >= 0.80) return 'Calibrated';
  if (score >= 0.55) return 'Medium confidence';
  return 'Starting point only';
}

// ─── Modifiers ──────────────────────────────────────────────────────────────

function applyAggressiveness(
  power: number, speed: number, passes: number,
  aggressiveness: Aggressiveness,
): { power: number; speed: number; passes: number } {
  switch (aggressiveness) {
    case 'safe':
      return {
        power: Math.round(power * 0.85),
        speed: Math.round(speed * 1.15),
        passes,
      };
    case 'aggressive':
      return {
        power: Math.min(100, Math.round(power * 1.15)),
        speed: Math.round(speed * 0.85),
        passes,
      };
    default: // balanced
      return { power, speed, passes };
  }
}

function applyLaserPowerModifier(
  power: number, speed: number,
  laserPowerWatts: number | undefined,
  isFalcon: boolean,
): { power: number; speed: number } {
  if (!laserPowerWatts || laserPowerWatts <= 0) return { power, speed };

  // Falcon base assumption: 10W module.
  // Higher wattage → can use less power% or go faster.
  // Lower wattage → needs more power% or slower speed.
  const basePower = isFalcon ? 10 : 40;
  const ratio = basePower / laserPowerWatts;

  return {
    power: Math.min(100, Math.max(5, Math.round(power * ratio))),
    speed: Math.round(speed / Math.sqrt(ratio)), // Speed adjusts more gently
  };
}

function applyAirAssistModifier(
  speed: number, passes: number,
  airAssist: 'yes' | 'no' | 'unknown',
  isCutting: boolean,
): { speed: number; passes: number } {
  if (!isCutting || airAssist === 'unknown') return { speed, passes };
  if (airAssist === 'yes') {
    // Air assist helps — can go slightly faster or fewer passes
    return { speed: Math.round(speed * 1.10), passes };
  }
  // No air assist — might need slower or extra passes for cutting
  return { speed: Math.round(speed * 0.90), passes: Math.max(passes, passes + 1) };
}

function applySurfaceModifier(
  power: number,
  surfaceType: 'raw' | 'coated' | 'painted' | 'unfinished' | 'unknown',
): number {
  switch (surfaceType) {
    case 'coated':
    case 'painted':
      // Coated surfaces absorb differently — often need slightly less power
      return Math.round(power * 0.90);
    case 'unfinished':
    case 'raw':
      return power; // no adjustment
    default:
      return power;
  }
}

function applyThicknessModifier(
  speed: number, passes: number,
  thicknessMm: number | undefined,
  isCutting: boolean,
): { speed: number; passes: number } {
  if (!isCutting || !thicknessMm || thicknessMm <= 0) return { speed, passes };

  // Thicker material → slower speed, more passes
  if (thicknessMm <= 2) return { speed, passes };
  if (thicknessMm <= 4) return { speed: Math.round(speed * 0.80), passes: Math.max(passes, 2) };
  if (thicknessMm <= 6) return { speed: Math.round(speed * 0.60), passes: Math.max(passes, 3) };
  // > 6mm — very slow, many passes
  return { speed: Math.round(speed * 0.40), passes: Math.max(passes, 4) };
}

// ─── Range Width ────────────────────────────────────────────────────────────

function computeRangeWidth(score: number): number {
  // Higher score → narrower range (±5% at best, ±30% at worst)
  // score 0.0 → 0.30 (±30%)
  // score 0.5 → 0.15 (±15%)
  // score 0.8 → 0.06 (±6%)
  // score 1.0 → 0.05 (±5%)
  if (score >= 0.80) return Math.max(0.05, 0.30 - score * 0.30);
  return 0.30 - score * 0.30;
}

function buildRange(value: number, width: number, max: number = Infinity, min: number = 0): [number, number] {
  return [
    Math.max(min, Math.round(value * (1 - width))),
    Math.min(max, Math.round(value * (1 + width))),
  ];
}

// ─── Main Recommendation Function ───────────────────────────────────────────

export function generateRecommendation(inputs: LaserSetupInputs): RefinedRecommendation {
  const warnings: string[] = [];
  const score = scoreInputCompleteness(inputs);
  const confidence = confidenceFromScore(score);
  const confLabel = confidenceLabelFromScore(score);
  const rangeWidth = computeRangeWidth(score);
  const isCutting = inputs.operationType === 'cut';

  // Warn if cutting without thickness
  if (isCutting && (!inputs.thicknessMm || inputs.thicknessMm <= 0)) {
    const preset = inputs.material !== 'unknown' ? MATERIAL_PRESETS[inputs.material] : undefined;
    if (!preset || preset.cutNeedsThickness) {
      warnings.push('Thickness is important for cutting recommendations. Without it, values will be broader estimates.');
    }
  }

  // Focus status warning
  if (inputs.focusReady === 'no') {
    warnings.push('Focus your laser before engraving — unfocused lasers give inconsistent results.');
  }

  // Get base values from material preset or use generic fallback
  let falconBase: { power: number; speed: number; passes: number };
  let generalBase: { power: number; speed: number; passes: number };

  if (inputs.material !== 'unknown' && MATERIAL_PRESETS[inputs.material]) {
    const preset = MATERIAL_PRESETS[inputs.material];
    falconBase = { ...preset.falcon[inputs.operationType] };
    generalBase = { ...preset.general[inputs.operationType] };
  } else {
    // Generic fallback
    falconBase = getGenericFalconBase(inputs.operationType);
    generalBase = getGenericGeneralBase(inputs.operationType);
  }

  // Apply modifiers — Falcon
  const isFalconLaser = ['falcon', 'falcon2', 'falcon2pro'].includes(inputs.laserType);
  falconBase = {
    ...falconBase,
    ...applyAggressiveness(falconBase.power, falconBase.speed, falconBase.passes, inputs.aggressiveness),
  };
  const falconPowerMod = applyLaserPowerModifier(falconBase.power, falconBase.speed, inputs.laserPowerWatts, true);
  falconBase.power = falconPowerMod.power;
  falconBase.speed = falconPowerMod.speed;
  falconBase.power = applySurfaceModifier(falconBase.power, inputs.surfaceType);
  const falconAir = applyAirAssistModifier(falconBase.speed, falconBase.passes, inputs.airAssist, isCutting);
  falconBase.speed = falconAir.speed;
  falconBase.passes = falconAir.passes;
  const falconThickness = applyThicknessModifier(falconBase.speed, falconBase.passes, inputs.thicknessMm, isCutting);
  falconBase.speed = falconThickness.speed;
  falconBase.passes = falconThickness.passes;

  // Apply modifiers — General
  generalBase = {
    ...generalBase,
    ...applyAggressiveness(generalBase.power, generalBase.speed, generalBase.passes, inputs.aggressiveness),
  };
  const generalPowerMod = applyLaserPowerModifier(generalBase.power, generalBase.speed, inputs.laserPowerWatts, false);
  generalBase.power = generalPowerMod.power;
  generalBase.speed = generalPowerMod.speed;
  generalBase.power = applySurfaceModifier(generalBase.power, inputs.surfaceType);
  const generalAir = applyAirAssistModifier(generalBase.speed, generalBase.passes, inputs.airAssist, isCutting);
  generalBase.speed = generalAir.speed;
  generalBase.passes = generalAir.passes;
  const generalThickness = applyThicknessModifier(generalBase.speed, generalBase.passes, inputs.thicknessMm, isCutting);
  generalBase.speed = generalThickness.speed;
  generalBase.passes = generalThickness.passes;

  // Build notes
  const materialLabel = inputs.material !== 'unknown' && MATERIAL_PRESETS[inputs.material]
    ? MATERIAL_PRESETS[inputs.material].label
    : 'unknown material';
  const opLabel = OP_LABELS[inputs.operationType];
  const laserLabel = isFalconLaser
    ? inputs.laserType.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
    : inputs.laserType === 'unknown' ? 'unknown laser' : inputs.laserType;

  const falconNote = `${confLabel} — ${opLabel} on ${materialLabel} with ${laserLabel}` +
    (inputs.laserPowerWatts ? ` (${inputs.laserPowerWatts}W)` : '');

  const falcon: LaserRecommendation = {
    power_percent: Math.min(100, Math.max(1, falconBase.power)),
    speed_mm_min: Math.max(50, falconBase.speed),
    passes: Math.max(1, falconBase.passes),
    power_range: buildRange(falconBase.power, rangeWidth, 100, 1),
    speed_range: buildRange(falconBase.speed, rangeWidth, 20000, 50),
    passes_range: falconBase.passes > 1 ? [Math.max(1, falconBase.passes - 1), falconBase.passes + 1] : undefined,
    confidence,
    notes: falconNote,
  };

  const general: LaserRecommendation = {
    power_percent: Math.min(100, Math.max(1, generalBase.power)),
    speed_mm_min: Math.max(50, generalBase.speed),
    passes: Math.max(1, generalBase.passes),
    power_range: buildRange(generalBase.power, rangeWidth, 100, 1),
    speed_range: buildRange(generalBase.speed, rangeWidth, 20000, 50),
    passes_range: generalBase.passes > 1 ? [Math.max(1, generalBase.passes - 1), generalBase.passes + 1] : undefined,
    confidence,
    notes: `${confLabel} — ${opLabel} on ${materialLabel} (general laser)`,
  };

  return { falcon, general, inputs, warnings };
}

// ─── Per-Layer Recommendations for Deep Relief ──────────────────────────────

/**
 * Map a layer's depth position (0 = lightest, 1 = deepest) to an operation type.
 */
function layerPositionToOp(t: number): OperationType {
  if (t < 0.2) return 'light_mark';
  if (t < 0.45) return 'photo_engrave';
  if (t < 0.7) return 'dark_engrave';
  return 'deep_engrave';
}

/**
 * Generate per-layer refined recommendations using the user's laser/material
 * setup. Each layer gets the right operation type based on its depth position.
 * Returns one RefinedRecommendation per layer.
 */
export function generateLayerRecommendations(
  inputs: LaserSetupInputs,
  layerCount: number,
): RefinedRecommendation[] {
  const n = Math.max(2, Math.min(12, layerCount));
  const results: RefinedRecommendation[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1); // 0 (lightest) → 1 (deepest)
    const op = layerPositionToOp(t);
    const layerInputs: LaserSetupInputs = { ...inputs, operationType: op };
    results.push(generateRecommendation(layerInputs));
  }
  return results;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

const OP_LABELS: Record<OperationType, string> = {
  light_mark: 'Light surface mark',
  dark_engrave: 'Dark engraving',
  photo_engrave: 'Photo engraving',
  deep_engrave: 'Deep engraving',
  cut: 'Cutting',
};

function getGenericFalconBase(op: OperationType): { power: number; speed: number; passes: number } {
  switch (op) {
    case 'light_mark':    return { power: 25, speed: 8000,  passes: 1 };
    case 'dark_engrave':  return { power: 60, speed: 5000,  passes: 1 };
    case 'photo_engrave': return { power: 50, speed: 6000,  passes: 1 };
    case 'deep_engrave':  return { power: 80, speed: 2500,  passes: 2 };
    case 'cut':           return { power: 100, speed: 350,  passes: 2 };
  }
}

function getGenericGeneralBase(op: OperationType): { power: number; speed: number; passes: number } {
  switch (op) {
    case 'light_mark':    return { power: 15, speed: 800,   passes: 1 };
    case 'dark_engrave':  return { power: 30, speed: 500,   passes: 1 };
    case 'photo_engrave': return { power: 25, speed: 600,   passes: 1 };
    case 'deep_engrave':  return { power: 40, speed: 350,   passes: 2 };
    case 'cut':           return { power: 50, speed: 200,   passes: 2 };
  }
}

/** Publicly export material list for the UI dropdown */
export const MATERIAL_OPTIONS: { value: MaterialType | 'unknown'; label: string; category: string }[] = [
  { value: 'unknown', label: 'Not sure / other', category: '' },
  { value: 'basswood', label: 'Basswood', category: 'Wood' },
  { value: 'pine', label: 'Pine', category: 'Wood' },
  { value: 'birch_plywood', label: 'Birch Plywood', category: 'Wood' },
  { value: 'oak', label: 'Oak', category: 'Wood' },
  { value: 'mdf', label: 'MDF', category: 'Wood' },
  { value: 'bamboo', label: 'Bamboo', category: 'Wood' },
  { value: 'acrylic_clear', label: 'Clear Acrylic', category: 'Plastic' },
  { value: 'acrylic_colored', label: 'Colored Acrylic', category: 'Plastic' },
  { value: 'leather', label: 'Leather', category: 'Leather' },
  { value: 'paper', label: 'Paper', category: 'Paper' },
  { value: 'cardboard', label: 'Cardboard', category: 'Paper' },
  { value: 'fabric', label: 'Fabric', category: 'Fabric' },
  { value: 'anodized_aluminum', label: 'Anodized Aluminum', category: 'Metal' },
  { value: 'coated_metal', label: 'Coated Metal', category: 'Metal' },
  { value: 'stainless_steel', label: 'Stainless Steel', category: 'Metal' },
  { value: 'slate', label: 'Slate', category: 'Stone' },
  { value: 'glass', label: 'Glass', category: 'Glass' },
  { value: 'ceramic', label: 'Ceramic', category: 'Ceramic' },
];

export const LASER_OPTIONS: { value: string; label: string; hint: string }[] = [
  { value: 'unknown', label: 'Not sure / other', hint: '' },
  { value: 'falcon', label: 'Creality Falcon', hint: '~10W diode' },
  { value: 'falcon2', label: 'Creality Falcon 2', hint: '~22W diode' },
  { value: 'falcon2pro', label: 'Creality Falcon 2 Pro', hint: '~40W diode' },
  { value: 'other_diode', label: 'Other diode laser', hint: 'xTool, Ortur, Atomstack, etc.' },
  { value: 'co2', label: 'CO₂ laser', hint: 'Glowforge, K40, Thunder, etc.' },
];

export const OPERATION_OPTIONS: { value: OperationType; label: string; hint: string }[] = [
  { value: 'light_mark', label: 'Light surface mark', hint: 'Subtle marking, lowest power' },
  { value: 'dark_engrave', label: 'Dark engraving', hint: 'Visible dark burn' },
  { value: 'photo_engrave', label: 'Photo engraving', hint: 'Grayscale image reproduction' },
  { value: 'deep_engrave', label: 'Deep engraving', hint: 'Deeper carving, multiple passes' },
  { value: 'cut', label: 'Cutting', hint: 'Cut through material — speed drops, power rises' },
];
