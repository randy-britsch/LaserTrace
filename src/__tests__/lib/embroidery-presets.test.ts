import {
  STITCH_TYPE_OPTIONS,
  EMBROIDERY_PRESETS,
  applyEmbroideryPresetSettings,
} from '@/lib/embroidery-presets';
import type { EmbroideryStitchType } from '@/lib/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';

const ALL_STITCH_TYPES: EmbroideryStitchType[] = [
  'running_stitch',
  'auto_fill',
  'auto_fill_outline',
  'outline_light_fill',
  'whitework',
  'satin_column',
  'satin_traced_lines',
  'bean_stitch',
  'zigzag',
  'ripple_stitch',
  'manual_stitch',
  'contour_fill',
  'circular_fill',
  'meander_fill',
];

describe('STITCH_TYPE_OPTIONS', () => {
  it('has all 14 stitch types', () => {
    expect(STITCH_TYPE_OPTIONS).toHaveLength(14);
  });

  it('contains every expected stitch type value', () => {
    const values = STITCH_TYPE_OPTIONS.map((opt) => opt.value);
    for (const type of ALL_STITCH_TYPES) {
      expect(values).toContain(type);
    }
  });

  it('each option has a non-empty label', () => {
    for (const opt of STITCH_TYPE_OPTIONS) {
      expect(typeof opt.label).toBe('string');
      expect(opt.label.length).toBeGreaterThan(0);
    }
  });

  it('each option has a non-empty hint', () => {
    for (const opt of STITCH_TYPE_OPTIONS) {
      expect(typeof opt.hint).toBe('string');
      expect(opt.hint.length).toBeGreaterThan(0);
    }
  });

  it('each option has value, label, and hint properties', () => {
    for (const opt of STITCH_TYPE_OPTIONS) {
      expect(opt).toHaveProperty('value');
      expect(opt).toHaveProperty('label');
      expect(opt).toHaveProperty('hint');
    }
  });

  it('has no duplicate stitch type values', () => {
    const values = STITCH_TYPE_OPTIONS.map((opt) => opt.value);
    expect(new Set(values).size).toBe(values.length);
  });
});

describe('EMBROIDERY_PRESETS', () => {
  it('has 5 presets', () => {
    expect(EMBROIDERY_PRESETS).toHaveLength(5);
  });

  it('each preset has a valid 6-digit hex threadColor', () => {
    const hexPattern = /^#[0-9a-fA-F]{6}$/;
    for (const preset of EMBROIDERY_PRESETS) {
      expect(preset.threadColor).toMatch(hexPattern);
    }
  });

  it('each preset has a valid 6-digit hex fabricColor', () => {
    const hexPattern = /^#[0-9a-fA-F]{6}$/;
    for (const preset of EMBROIDERY_PRESETS) {
      expect(preset.fabricColor).toMatch(hexPattern);
    }
  });

  it('preset labels are unique', () => {
    const labels = EMBROIDERY_PRESETS.map((p) => p.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('each preset has a non-empty label', () => {
    for (const preset of EMBROIDERY_PRESETS) {
      expect(typeof preset.label).toBe('string');
      expect(preset.label.length).toBeGreaterThan(0);
    }
  });

  it('all preset stitch types exist in STITCH_TYPE_OPTIONS', () => {
    const validTypes = STITCH_TYPE_OPTIONS.map((opt) => opt.value);
    for (const preset of EMBROIDERY_PRESETS) {
      expect(validTypes).toContain(preset.stitchType);
    }
  });

  it('each preset has the required fields', () => {
    for (const preset of EMBROIDERY_PRESETS) {
      expect(preset).toHaveProperty('label');
      expect(preset).toHaveProperty('threadColor');
      expect(preset).toHaveProperty('fabricColor');
      expect(preset).toHaveProperty('stitchType');
    }
  });

  it('each preset conforms to the EmbroideryPreset interface shape', () => {
    for (const preset of EMBROIDERY_PRESETS) {
      expect(typeof preset.label).toBe('string');
      expect(typeof preset.threadColor).toBe('string');
      expect(typeof preset.fabricColor).toBe('string');
      expect(typeof preset.stitchType).toBe('string');
      expect(typeof preset.rowSpacing).toBe('number');
      expect(typeof preset.fillStitchLength).toBe('number');
      expect(typeof preset.pullCompensation).toBe('number');
      if (preset.outlineOnly !== undefined) {
        expect(typeof preset.outlineOnly).toBe('boolean');
      }
      if (preset.runningStitchLength !== undefined) {
        expect(typeof preset.runningStitchLength).toBe('number');
        expect(preset.runningStitchLength).toBeGreaterThan(0);
      }
      if (preset.trimJumpDistanceMm !== undefined) {
        expect(typeof preset.trimJumpDistanceMm).toBe('number');
        expect(preset.trimJumpDistanceMm).toBeGreaterThan(0);
      }
    }
  });

  it('includes a first-use-case preset for single-color line art with captions', () => {
    const preset = EMBROIDERY_PRESETS.find((p) => p.label === 'White Line Art + Text');
    expect(preset).toMatchObject({
      threadColor: '#ffffff',
      fabricColor: '#ffffff',
      stitchType: 'running_stitch',
      artworkStyle: 'line_art',
      perceptionCategoryHint: 'auto',
      outlineOnly: true,
      textFontId: 'auberge-small-satin',
      minCaptionSizeMm: 12,
    });
  });

  it('applies line-art preset settings without changing hoop or export format', () => {
    const preset = EMBROIDERY_PRESETS.find((p) => p.label === 'White Line Art + Text')!;
    const settings = applyEmbroideryPresetSettings({
      ...DEFAULT_EMBROIDERY_SETTINGS,
      targetFormat: 'dst',
      hoopWidth: 140,
      hoopHeight: 80,
      directSvgSparseFill: true,
      flatOutlinedIllustration: true,
    }, preset);

    expect(settings).toMatchObject({
      targetFormat: 'dst',
      hoopWidth: 140,
      hoopHeight: 80,
      threadColors: ['#ffffff'],
      artworkStyle: 'line_art',
      perceptionCategoryHint: 'auto',
      stitchType: 'running_stitch',
      outlineOnly: true,
      runningStitchLength: 2.2,
      trimJumpDistanceMm: 0.6,
    });
    expect(settings.directSvgSparseFill).toBeUndefined();
    expect(settings.flatOutlinedIllustration).toBeUndefined();
  });
});
