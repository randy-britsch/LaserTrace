import type {
  ArtworkStyle,
  EmbroiderySettings,
  EmbroideryStitchType,
  PerceptionCategoryHint,
} from './types';

export const LETTERING_STYLE_OPTIONS: {
  value: NonNullable<EmbroiderySettings['letteringStyle']>;
  label: string;
  hint: string;
}[] = [
  {
    value: 'font_default',
    label: 'Font default',
    hint: 'Use the stitch construction authored into the selected embroidery font.',
  },
  {
    value: 'satin',
    label: 'Satin columns',
    hint: 'Use dense satin columns for supported embroidery font paths.',
  },
  {
    value: 'running',
    label: 'Running outlines',
    hint: 'Trace authored lettering rails as running stitches for a lighter outline.',
  },
];

export interface EmbroideryPreset {
  label: string;
  threadColor: string;
  fabricColor: string;
  stitchType: EmbroideryStitchType;
  artworkStyle?: ArtworkStyle;
  perceptionCategoryHint?: PerceptionCategoryHint;
  runningStitchLength?: number;
  rowSpacing: number;
  fillStitchLength: number;
  pullCompensation: number;
  outlineOnly?: boolean;
  trimJumpDistanceMm?: number;
  textFontId?: string;
  minCaptionSizeMm?: number;
  preserveSelectedStitchPlan?: boolean;
}

export const STITCH_TYPE_OPTIONS: { value: EmbroideryStitchType; label: string; hint: string }[] = [
  {
    value: 'running_stitch',
    label: 'Running stitch outlines',
    hint: 'Best for line art, sketch artwork, redwork, and simple outlines.',
  },
  {
    value: 'auto_fill',
    label: 'Auto-fill shapes',
    hint: 'Best for closed logo shapes and filled patches after tracing in Filled mode.',
  },
  {
    value: 'auto_fill_outline',
    label: 'Fill + satin outline',
    hint: 'Auto-fill with raised satin borders — ideal for white-on-white and tone-on-tone embroidery.',
  },
  {
    value: 'outline_light_fill',
    label: 'Outline + light fill',
    hint: 'Bean-stitch outlines with sparse fill for texture — ideal for white-on-white and tone-on-tone embroidery.',
  },
  {
    value: 'whitework',
    label: 'Whitework',
    hint: 'Bean-stitch outlines with very sparse vertical fill — embossed look for handkerchiefs and tone-on-tone.',
  },
  {
    value: 'satin_column',
    label: 'Satin column',
    hint: 'Dense zigzag stitch for borders, letters, and narrow shapes.',
  },
  {
    value: 'satin_traced_lines',
    label: 'Satin traced lines',
    hint: 'Sew traced image lines as dense satin columns, with a choice of line coverage.',
  },
  {
    value: 'bean_stitch',
    label: 'Bean stitch (triple)',
    hint: 'Triple-run for bold outlines — each stitch is sewn forward, back, and forward.',
  },
  {
    value: 'zigzag',
    label: 'Zigzag stitch',
    hint: 'Alternating side-to-side stitches along stroked paths.',
  },
  {
    value: 'ripple_stitch',
    label: 'Ripple stitch',
    hint: 'A smooth wave stitch that travels along stroked paths.',
  },
  {
    value: 'manual_stitch',
    label: 'Manual stitch',
    hint: 'Stitch the path vertices as explicit stitch points.',
  },
  {
    value: 'contour_fill',
    label: 'Contour fill',
    hint: 'Fill that follows the shape outline inward (spiral offset).',
  },
  {
    value: 'circular_fill',
    label: 'Circular fill',
    hint: 'Concentric circles from the center outward — great for round shapes.',
  },
  {
    value: 'meander_fill',
    label: 'Meander fill',
    hint: 'Organic serpentine fill — good for texture and quilting-style patterns.',
  },
];

export const EMBROIDERY_PRESETS: EmbroideryPreset[] = [
  {
    label: 'White Line Art + Text',
    threadColor: '#ffffff',
    fabricColor: '#ffffff',
    stitchType: 'running_stitch',
    artworkStyle: 'line_art',
    perceptionCategoryHint: 'auto',
    runningStitchLength: 2.2,
    rowSpacing: 0.8,
    fillStitchLength: 4.0,
    pullCompensation: 0.05,
    outlineOnly: true,
    trimJumpDistanceMm: 0.6,
    textFontId: 'auberge-small-satin',
    minCaptionSizeMm: 12,
  },
  { label: 'White on White', threadColor: '#ffffff', fabricColor: '#ffffff', stitchType: 'whitework', rowSpacing: 0.4, fillStitchLength: 3.0, pullCompensation: 0.2, preserveSelectedStitchPlan: true },
  { label: 'White on Cream', threadColor: '#ffffff', fabricColor: '#f5f0e6', stitchType: 'whitework', rowSpacing: 0.4, fillStitchLength: 3.0, pullCompensation: 0.2 },
  { label: 'Ivory on White', threadColor: '#f5f0e6', fabricColor: '#ffffff', stitchType: 'whitework', rowSpacing: 0.4, fillStitchLength: 3.0, pullCompensation: 0.2 },
  { label: 'Gold on White', threadColor: '#c9b77d', fabricColor: '#ffffff', stitchType: 'outline_light_fill', rowSpacing: 0.4, fillStitchLength: 3.0, pullCompensation: 0.2 },
];

export function applyEmbroideryPresetSettings(
  current: EmbroiderySettings,
  preset: EmbroideryPreset,
  preserveSelectedStitchPlan = false,
): EmbroiderySettings {
  if (preset.preserveSelectedStitchPlan && preserveSelectedStitchPlan) {
    return {
      ...current,
      threadColors: [preset.threadColor],
      fabricColor: preset.fabricColor,
      directSvgSparseFill: undefined,
      flatOutlinedIllustration: undefined,
    };
  }

  return {
    ...current,
    threadColors: [preset.threadColor],
    fabricColor: preset.fabricColor,
    stitchType: preset.stitchType,
    artworkStyle: preset.artworkStyle ?? current.artworkStyle,
    perceptionCategoryHint: preset.perceptionCategoryHint ?? current.perceptionCategoryHint,
    runningStitchLength: preset.runningStitchLength ?? current.runningStitchLength,
    outlineOnly: preset.outlineOnly ?? false,
    rowSpacing: preset.rowSpacing,
    fillStitchLength: preset.fillStitchLength,
    pullCompensation: preset.pullCompensation,
    trimJumpDistanceMm: preset.trimJumpDistanceMm,
    directSvgSparseFill: undefined,
    flatOutlinedIllustration: undefined,
  };
}
