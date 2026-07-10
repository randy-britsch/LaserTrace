import { generateRecommendation, scoreInputCompleteness, generateLayerRecommendations, MATERIAL_OPTIONS, LASER_OPTIONS, OPERATION_OPTIONS } from '@/lib/laser-recommender';
import type { LaserSetupInputs } from '@/lib/types';
import { DEFAULT_LASER_SETUP } from '@/lib/types';

describe('laser-recommender', () => {
  describe('scoreInputCompleteness', () => {
    it('gives a low score for default/empty inputs', () => {
      const score = scoreInputCompleteness(DEFAULT_LASER_SETUP);
      // Only operationType is always counted (0.15)
      expect(score).toBeLessThan(0.3);
    });

    it('gives a higher score when more fields are filled', () => {
      const partial: LaserSetupInputs = {
        ...DEFAULT_LASER_SETUP,
        laserType: 'falcon2',
        material: 'basswood',
        operationType: 'dark_engrave',
      };
      const score = scoreInputCompleteness(partial);
      expect(score).toBeGreaterThan(0.4);
    });

    it('gives the highest score when all fields are filled', () => {
      const full: LaserSetupInputs = {
        laserType: 'falcon2',
        laserPowerWatts: 22,
        material: 'basswood',
        thicknessMm: 3,
        operationType: 'dark_engrave',
        aggressiveness: 'balanced',
        airAssist: 'yes',
        surfaceType: 'raw',
        focusReady: 'yes',
      };
      const score = scoreInputCompleteness(full);
      expect(score).toBeGreaterThanOrEqual(0.85);
    });
  });

  describe('generateRecommendation', () => {
    it('returns falcon and general recommendations', () => {
      const rec = generateRecommendation(DEFAULT_LASER_SETUP);
      expect(rec.falcon).toBeDefined();
      expect(rec.general).toBeDefined();
      expect(rec.falcon.power_percent).toBeGreaterThan(0);
      expect(rec.falcon.speed_mm_min).toBeGreaterThan(0);
      expect(rec.falcon.passes).toBeGreaterThanOrEqual(1);
      expect(rec.general.power_percent).toBeGreaterThan(0);
      expect(rec.general.speed_mm_min).toBeGreaterThan(0);
    });

    it('returns reference_only confidence for minimal inputs', () => {
      const rec = generateRecommendation(DEFAULT_LASER_SETUP);
      expect(rec.falcon.confidence).toBe('reference_only');
      expect(rec.general.confidence).toBe('reference_only');
    });

    it('returns estimated confidence for detailed inputs', () => {
      const rec = generateRecommendation({
        laserType: 'falcon2',
        laserPowerWatts: 22,
        material: 'basswood',
        thicknessMm: 3,
        operationType: 'dark_engrave',
        aggressiveness: 'balanced',
        airAssist: 'yes',
        surfaceType: 'raw',
        focusReady: 'yes',
      });
      expect(rec.falcon.confidence).toBe('calibrated');
    });

    it('includes speed and power ranges', () => {
      const rec = generateRecommendation(DEFAULT_LASER_SETUP);
      expect(rec.falcon.speed_range).toBeDefined();
      expect(rec.falcon.power_range).toBeDefined();
      expect(rec.falcon.speed_range![0]).toBeLessThan(rec.falcon.speed_range![1]);
      expect(rec.falcon.power_range![0]).toBeLessThan(rec.falcon.power_range![1]);
    });

    it('gives tighter ranges when more inputs are provided', () => {
      const broad = generateRecommendation(DEFAULT_LASER_SETUP);
      const narrow = generateRecommendation({
        laserType: 'falcon2',
        laserPowerWatts: 22,
        material: 'basswood',
        thicknessMm: 3,
        operationType: 'dark_engrave',
        aggressiveness: 'balanced',
        airAssist: 'yes',
        surfaceType: 'raw',
        focusReady: 'yes',
      });

      const broadWidth = broad.falcon.speed_range![1] - broad.falcon.speed_range![0];
      const narrowWidth = narrow.falcon.speed_range![1] - narrow.falcon.speed_range![0];
      expect(narrowWidth).toBeLessThan(broadWidth);
    });

    it('warns when cutting without thickness', () => {
      const rec = generateRecommendation({
        ...DEFAULT_LASER_SETUP,
        material: 'basswood',
        operationType: 'cut',
      });
      expect(rec.warnings.length).toBeGreaterThan(0);
      expect(rec.warnings.some(w => w.toLowerCase().includes('thickness'))).toBe(true);
    });

    it('does not warn about thickness for engraving', () => {
      const rec = generateRecommendation({
        ...DEFAULT_LASER_SETUP,
        material: 'basswood',
        operationType: 'light_mark',
      });
      expect(rec.warnings.every(w => !w.toLowerCase().includes('thickness'))).toBe(true);
    });

    it('warns when focus is not ready', () => {
      const rec = generateRecommendation({
        ...DEFAULT_LASER_SETUP,
        focusReady: 'no',
      });
      expect(rec.warnings.some(w => w.toLowerCase().includes('focus'))).toBe(true);
    });

    it('falcon light engraving speed is in thousands for diode', () => {
      const rec = generateRecommendation({
        ...DEFAULT_LASER_SETUP,
        laserType: 'falcon',
        material: 'basswood',
        operationType: 'light_mark',
      });
      expect(rec.falcon.speed_mm_min).toBeGreaterThanOrEqual(5000);
    });

    it('falcon cutting speed is in hundreds', () => {
      const rec = generateRecommendation({
        ...DEFAULT_LASER_SETUP,
        laserType: 'falcon',
        material: 'basswood',
        operationType: 'cut',
        thicknessMm: 3,
      });
      expect(rec.falcon.speed_mm_min).toBeLessThan(1000);
    });

    it('aggressiveness modifies output', () => {
      const safe = generateRecommendation({
        ...DEFAULT_LASER_SETUP,
        material: 'basswood',
        operationType: 'dark_engrave',
        aggressiveness: 'safe',
      });
      const aggressive = generateRecommendation({
        ...DEFAULT_LASER_SETUP,
        material: 'basswood',
        operationType: 'dark_engrave',
        aggressiveness: 'aggressive',
      });
      // Aggressive should have higher power or lower speed
      expect(aggressive.falcon.power_percent).toBeGreaterThan(safe.falcon.power_percent);
    });

    it('uses material-specific values when material is provided', () => {
      const unknown = generateRecommendation({
        ...DEFAULT_LASER_SETUP,
        operationType: 'dark_engrave',
      });
      const oak = generateRecommendation({
        ...DEFAULT_LASER_SETUP,
        material: 'oak',
        operationType: 'dark_engrave',
      });
      // Oak has different falcon dark_engrave speed (4000) from generic (5000)
      expect(oak.falcon.speed_mm_min).not.toBe(unknown.falcon.speed_mm_min);
    });

    it('includes notes in the recommendation', () => {
      const rec = generateRecommendation({
        ...DEFAULT_LASER_SETUP,
        laserType: 'falcon2',
        material: 'basswood',
        operationType: 'photo_engrave',
      });
      expect(rec.falcon.notes).toBeTruthy();
      expect(rec.falcon.notes).toContain('Basswood');
    });

    it('preserves inputs in the returned recommendation', () => {
      const inputs: LaserSetupInputs = {
        ...DEFAULT_LASER_SETUP,
        laserType: 'falcon2pro',
        material: 'oak',
        operationType: 'cut',
      };
      const rec = generateRecommendation(inputs);
      expect(rec.inputs).toEqual(inputs);
    });
  });

  describe('exported option lists', () => {
    it('MATERIAL_OPTIONS has at least 15 materials', () => {
      expect(MATERIAL_OPTIONS.length).toBeGreaterThanOrEqual(15);
    });

    it('LASER_OPTIONS includes falcon models', () => {
      const values = LASER_OPTIONS.map(o => o.value);
      expect(values).toContain('falcon');
      expect(values).toContain('falcon2');
      expect(values).toContain('falcon2pro');
    });

    it('OPERATION_OPTIONS has all 5 operation types', () => {
      expect(OPERATION_OPTIONS).toHaveLength(5);
    });
  });

  describe('generateLayerRecommendations', () => {
    it('returns one recommendation per layer', () => {
      const recs = generateLayerRecommendations(DEFAULT_LASER_SETUP, 4);
      expect(recs).toHaveLength(4);
    });

    it('returns the requested number of layers (up to 12)', () => {
      expect(generateLayerRecommendations(DEFAULT_LASER_SETUP, 6)).toHaveLength(6);
      expect(generateLayerRecommendations(DEFAULT_LASER_SETUP, 12)).toHaveLength(12);
    });

    it('lightest layer uses light_mark operation', () => {
      const recs = generateLayerRecommendations({
        ...DEFAULT_LASER_SETUP,
        material: 'basswood',
      }, 4);
      // First layer should have light_mark operation
      expect(recs[0].inputs.operationType).toBe('light_mark');
    });

    it('deepest layer uses deep_engrave operation', () => {
      const recs = generateLayerRecommendations({
        ...DEFAULT_LASER_SETUP,
        material: 'basswood',
      }, 4);
      // Last layer should have deep_engrave operation
      expect(recs[3].inputs.operationType).toBe('deep_engrave');
    });

    it('layer speeds decrease from lightest to deepest', () => {
      const recs = generateLayerRecommendations({
        ...DEFAULT_LASER_SETUP,
        material: 'basswood',
        laserType: 'falcon',
      }, 4);
      const speeds = recs.map(r => r.falcon.speed_mm_min);
      for (let i = 1; i < speeds.length; i++) {
        expect(speeds[i]).toBeLessThanOrEqual(speeds[i - 1]);
      }
    });

    it('layer power increases from lightest to deepest', () => {
      const recs = generateLayerRecommendations({
        ...DEFAULT_LASER_SETUP,
        material: 'basswood',
        laserType: 'falcon',
      }, 4);
      const powers = recs.map(r => r.falcon.power_percent);
      for (let i = 1; i < powers.length; i++) {
        expect(powers[i]).toBeGreaterThanOrEqual(powers[i - 1]);
      }
    });

    it('uses material-specific values in each layer', () => {
      const oakRecs = generateLayerRecommendations({
        ...DEFAULT_LASER_SETUP,
        material: 'oak',
      }, 4);
      const unknownRecs = generateLayerRecommendations(DEFAULT_LASER_SETUP, 4);
      // At least some layers should differ between oak and unknown
      const diffs = oakRecs.filter((r, i) =>
        r.falcon.speed_mm_min !== unknownRecs[i].falcon.speed_mm_min
      );
      expect(diffs.length).toBeGreaterThan(0);
    });

    it('propagates wizard inputs to each layer recommendation', () => {
      const recs = generateLayerRecommendations({
        ...DEFAULT_LASER_SETUP,
        material: 'leather',
        laserType: 'falcon2',
        aggressiveness: 'aggressive',
      }, 4);
      // Every layer should have the user's material and laser
      recs.forEach(r => {
        expect(r.inputs.material).toBe('leather');
        expect(r.inputs.laserType).toBe('falcon2');
        expect(r.inputs.aggressiveness).toBe('aggressive');
      });
    });
  });
});
