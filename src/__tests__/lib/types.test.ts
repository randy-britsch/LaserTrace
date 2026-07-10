import {
  DEFAULT_SETTINGS,
  DEFAULT_GCODE_SETTINGS,
  DEFAULT_EMBROIDERY_SETTINGS,
  EMBROIDERY_FORMAT_OPTIONS,
  generateDeepReliefLayers,
} from '@/lib/types';
import type {
  ConversionSettings,
  GcodeSettings,
  EmbroiderySettings,
  PreprocessResult,
  VectorizationResult,
  ConversionResult,
  TextMask,
} from '@/lib/types';

describe('types', () => {
  describe('DEFAULT_SETTINGS', () => {
    it('should have all required ConversionSettings fields', () => {
      const s: ConversionSettings = DEFAULT_SETTINGS;
      expect(s.threshold).toBe(128);
      expect(s.thresholdMode).toBe('binary');
      expect(s.edgeDetection).toBe(false);
      expect(s.smoothing).toBe(1);
      expect(s.invert).toBe(false);
      expect(s.mode).toBe('line');
      expect(s.detailLevel).toBe(5);
      expect(s.pathSimplification).toBe(5);
      expect(s.minFeatureSize).toBe(4);
      expect(s.outputWidth).toBe(100);
      expect(s.outputHeight).toBe(100);
      expect(s.dpi).toBe(96);
      expect(s.engine).toBe('potrace');
    });

    it('threshold should be in valid range', () => {
      expect(DEFAULT_SETTINGS.threshold).toBeGreaterThanOrEqual(0);
      expect(DEFAULT_SETTINGS.threshold).toBeLessThanOrEqual(255);
    });

    it('smoothing should be in valid range', () => {
      expect(DEFAULT_SETTINGS.smoothing).toBeGreaterThanOrEqual(0);
      expect(DEFAULT_SETTINGS.smoothing).toBeLessThanOrEqual(10);
    });

    it('detailLevel should be in valid range', () => {
      expect(DEFAULT_SETTINGS.detailLevel).toBeGreaterThanOrEqual(0);
      expect(DEFAULT_SETTINGS.detailLevel).toBeLessThanOrEqual(10);
    });
  });

  describe('DEFAULT_GCODE_SETTINGS', () => {
    it('should have all required GcodeSettings fields', () => {
      const g: GcodeSettings = DEFAULT_GCODE_SETTINGS;
      expect(g.feedRate).toBe(1000);
      expect(g.travelFeedRate).toBe(3000);
      expect(g.laserPowerMax).toBe(1000);
      expect(g.laserPowerMin).toBe(0);
      expect(g.headerCommands).toBeInstanceOf(Array);
      expect(g.footerCommands).toBeInstanceOf(Array);
      expect(g.headerCommands.length).toBeGreaterThan(0);
      expect(g.footerCommands.length).toBeGreaterThan(0);
    });

    it('headerCommands should include G21 (mm units)', () => {
      expect(DEFAULT_GCODE_SETTINGS.headerCommands.some(c => c.includes('G21'))).toBe(true);
    });

    it('headerCommands should include G90 (absolute positioning)', () => {
      expect(DEFAULT_GCODE_SETTINGS.headerCommands.some(c => c.includes('G90'))).toBe(true);
    });

    it('footerCommands should turn laser off', () => {
      expect(DEFAULT_GCODE_SETTINGS.footerCommands.some(c => c.includes('M5'))).toBe(true);
    });
  });

  describe('DEFAULT_EMBROIDERY_SETTINGS', () => {
    it('should have all required EmbroiderySettings fields', () => {
      const e: EmbroiderySettings = DEFAULT_EMBROIDERY_SETTINGS;
      expect(e.targetFormat).toBe('pes');
      expect(e.stitchType).toBe('outline_light_fill');
      expect(e.hoopWidth).toBe(100);
      expect(e.hoopHeight).toBe(100);
      expect(e.pesVersion).toBe('v1');
      expect(e.threadColors.length).toBeGreaterThan(0);
      expect(e.runningStitchLength).toBeGreaterThan(0);
      expect(e.fillStitchLength).toBeGreaterThan(0);
      expect(e.rowSpacing).toBeGreaterThan(0);
      expect(e.pullCompensation).toBeGreaterThanOrEqual(0);
    });

    it('should include common Ink/Stitch export target formats', () => {
      const formats = EMBROIDERY_FORMAT_OPTIONS.map((option) => option.value);
      expect(formats).toEqual(expect.arrayContaining(['pes', 'dst', 'jef', 'vp3', 'exp']));
    });
  });

  describe('TextMask type', () => {
    it('allows ConversionSettings with textMasks field', () => {
      const masks: TextMask[] = [
        { x: 10, y: 20, width: 100, height: 30, padding: 5 },
      ];
      const settings: ConversionSettings = {
        ...DEFAULT_SETTINGS,
        textMasks: masks,
      };
      expect(settings.textMasks).toHaveLength(1);
      expect(settings.textMasks![0].x).toBe(10);
    });

    it('ConversionSettings works without textMasks (backward compatible)', () => {
      const settings: ConversionSettings = { ...DEFAULT_SETTINGS };
      expect(settings.textMasks).toBeUndefined();
    });
  });

  describe('type interface compatibility', () => {
    it('PreprocessResult type is structurally correct', () => {
      const result: PreprocessResult = {
        buffer: Buffer.from([]),
        width: 100,
        height: 100,
      };
      expect(result.buffer).toBeInstanceOf(Buffer);
      expect(typeof result.width).toBe('number');
      expect(typeof result.height).toBe('number');
    });

    it('VectorizationResult type is structurally correct', () => {
      const result: VectorizationResult = {
        svg: '<svg></svg>',
        pathCount: 5,
        nodeCount: 20,
      };
      expect(typeof result.svg).toBe('string');
      expect(typeof result.pathCount).toBe('number');
      expect(typeof result.nodeCount).toBe('number');
    });

    it('ConversionResult type extends VectorizationResult fields', () => {
      const result: ConversionResult = {
        svg: '<svg></svg>',
        pathCount: 5,
        nodeCount: 20,
        width: 200,
        height: 150,
        processingTimeMs: 42,
      };
      expect(result.processingTimeMs).toBe(42);
      expect(result.width).toBe(200);
    });
  });

  describe('generateDeepReliefLayers', () => {
    it('returns the static 4-layer preset for count=4', () => {
      const layers = generateDeepReliefLayers(4);
      expect(layers).toHaveLength(4);
      expect(layers.every(l => typeof l.label === 'string' && l.label.length > 0)).toBe(true);
      expect(layers.every(l => typeof l.power === 'number')).toBe(true);
    });

    it('defaults to 4 layers when count is undefined', () => {
      const layers = generateDeepReliefLayers();
      expect(layers).toHaveLength(4);
    });

    it('clamps low counts up to 4', () => {
      const layers = generateDeepReliefLayers(1);
      expect(layers).toHaveLength(4);
    });

    it('clamps high counts down to 12', () => {
      const layers = generateDeepReliefLayers(20);
      expect(layers).toHaveLength(12);
    });

    it('generates interpolated layers for an intermediate count (8)', () => {
      const layers = generateDeepReliefLayers(8);
      expect(layers).toHaveLength(8);
      expect(layers[0].label).toBe('Lightest');
      expect(layers[layers.length - 1].label).toBe('Deepest');
      // Falcon power increases monotonically from light to deep
      expect(layers[0].power).toBeLessThan(layers[layers.length - 1].power);
      // Falcon speed decreases monotonically (fast engrave → slow cutting)
      expect(layers[0].speed).toBeGreaterThan(layers[layers.length - 1].speed);
      // Lightest layer speed should be in thousands (diode engraving range)
      expect(layers[0].speed).toBeGreaterThanOrEqual(3000);
      // Deepest layer speed should be in hundreds (cutting range)
      expect(layers[layers.length - 1].speed).toBeLessThan(1000);
    });

    it('labels intermediate layers as "Layer N"', () => {
      const layers = generateDeepReliefLayers(6);
      expect(layers[1].label).toMatch(/^Layer \d+$/);
      expect(layers[2].label).toMatch(/^Layer \d+$/);
    });

    it('includes falcon and general profiles on every layer', () => {
      const layers = generateDeepReliefLayers(4);
      for (const l of layers) {
        expect(l.falcon).toBeDefined();
        expect(l.general).toBeDefined();
        expect(l.falcon.power_percent).toBeGreaterThan(0);
        expect(l.falcon.speed_mm_min).toBeGreaterThan(0);
        expect(l.falcon.passes).toBeGreaterThanOrEqual(1);
        expect(l.general.power_percent).toBeGreaterThan(0);
        expect(l.general.speed_mm_min).toBeGreaterThan(0);
        expect(l.general.passes).toBeGreaterThanOrEqual(1);
        // Both profiles must have a confidence level
        expect(['calibrated', 'estimated', 'reference_only']).toContain(l.falcon.confidence);
        expect(['calibrated', 'estimated', 'reference_only']).toContain(l.general.confidence);
      }
    });

    it('keeps falcon and general values independent (not identical)', () => {
      const layers = generateDeepReliefLayers(4);
      // At least one layer should have different falcon vs general values
      const hasDifference = layers.some(l =>
        l.falcon.power_percent !== l.general.power_percent ||
        l.falcon.speed_mm_min !== l.general.speed_mm_min
      );
      expect(hasDifference).toBe(true);
    });

    it('includes purpose and mode on every layer', () => {
      const layers = generateDeepReliefLayers(6);
      for (const l of layers) {
        expect(typeof l.purpose).toBe('string');
        expect(l.purpose.length).toBeGreaterThan(0);
        expect(l.mode).toBe('fill');
      }
    });

    it('interpolated layers also have dual profiles', () => {
      const layers = generateDeepReliefLayers(8);
      for (const l of layers) {
        expect(l.falcon).toBeDefined();
        expect(l.general).toBeDefined();
      }
      // Most layers should have different falcon vs general values
      // (lightest layer may coincide since both start at ~15% power)
      const diffCount = layers.filter(l =>
        l.falcon.power_percent !== l.general.power_percent ||
        l.falcon.speed_mm_min !== l.general.speed_mm_min
      ).length;
      expect(diffCount).toBeGreaterThanOrEqual(layers.length - 1);
    });

    it('falcon light-layer speeds are in the thousands (diode engraving)', () => {
      const layers = generateDeepReliefLayers(4);
      // Light Pass should have a Falcon speed well above 1000 mm/min
      expect(layers[0].falcon.speed_mm_min).toBeGreaterThanOrEqual(5000);
      // Deepest Cut should be in the hundreds (cutting speed)
      expect(layers[3].falcon.speed_mm_min).toBeLessThan(1000);
    });

    it('falcon profiles include speed and power ranges', () => {
      const layers = generateDeepReliefLayers(4);
      for (const l of layers) {
        expect(l.falcon.speed_range).toBeDefined();
        expect(l.falcon.power_range).toBeDefined();
        expect(l.falcon.speed_range![0]).toBeLessThan(l.falcon.speed_range![1]);
        expect(l.falcon.power_range![0]).toBeLessThan(l.falcon.power_range![1]);
      }
    });

    it('reference_only values are never presented as exact (confidence flag set)', () => {
      const layers = generateDeepReliefLayers(6);
      for (const l of layers) {
        if (l.falcon.confidence === 'reference_only') {
          // Must have ranges when reference_only
          expect(l.falcon.speed_range).toBeDefined();
          expect(l.falcon.power_range).toBeDefined();
        }
      }
    });
  });
});
