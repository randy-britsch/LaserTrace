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
      // Power increases monotonically from ~25 to ~50
      expect(layers[0].power).toBeLessThan(layers[layers.length - 1].power);
      // Speed decreases monotonically
      expect(layers[0].speed).toBeGreaterThan(layers[layers.length - 1].speed);
    });

    it('labels intermediate layers as "Layer N"', () => {
      const layers = generateDeepReliefLayers(6);
      expect(layers[1].label).toMatch(/^Layer \d+$/);
      expect(layers[2].label).toMatch(/^Layer \d+$/);
    });
  });
});
