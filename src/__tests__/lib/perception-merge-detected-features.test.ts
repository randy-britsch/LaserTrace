import { mergeDetectedFeatures } from '@/lib/perception/interpreter/merge-detected-features';
import type { FeatureRecord } from '@/lib/perception';
import type { DetectedFeature } from '@/lib/perception/interpreter/types';

function emptyRecord(category: string, widthPx = 1000, heightPx = 800): FeatureRecord {
  return {
    schemaVersion: 1,
    category,
    imageMeta: { widthPx, heightPx },
    features: [],
    provenance: { detectorId: `${category}@x`, cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.5, warnings: [] },
  };
}

describe('mergeDetectedFeatures', () => {
  it('returns the same record unchanged when detected is empty/undefined', () => {
    const rec = emptyRecord('cartoon');
    expect(mergeDetectedFeatures(rec, undefined)).toBe(rec);
    expect(mergeDetectedFeatures(rec, [])).toBe(rec);
  });

  describe('coordinate conversion', () => {
    it('denormalizes a [0,1] bbox to pixel coordinates', () => {
      const rec = emptyRecord('cartoon', 1000, 800);
      const detected: DetectedFeature[] = [
        { kind: 'face', bbox: { x: 0.1, y: 0.2, width: 0.5, height: 0.4 }, confidence: 0.9 },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      expect(out.features).toHaveLength(1);
      const f = out.features[0] as { kind: 'face'; bbox: { x: number; y: number; width: number; height: number } };
      expect(f.kind).toBe('face');
      expect(f.bbox).toEqual({ x: 100, y: 160, width: 500, height: 320 });
    });

    it('clamps width to avoid bbox edges of 0 (Math.max 1)', () => {
      const rec = emptyRecord('cartoon', 1000, 800);
      const detected: DetectedFeature[] = [
        { kind: 'face', bbox: { x: 0.5, y: 0.5, width: 0.0001, height: 0.0001 }, confidence: 0.5 },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      const f = out.features[0] as { bbox: { width: number; height: number } };
      expect(f.bbox.width).toBeGreaterThanOrEqual(1);
      expect(f.bbox.height).toBeGreaterThanOrEqual(1);
    });
  });

  describe('cartoon features', () => {
    it('synthesizes EyeFeature with sclera polygon + pupil circle', () => {
      const rec = emptyRecord('cartoon');
      const detected: DetectedFeature[] = [
        { kind: 'eye', side: 'left', bbox: { x: 0.3, y: 0.3, width: 0.1, height: 0.05 }, confidence: 0.9 },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      const eye = out.features[0] as {
        kind: 'eye'; side: 'left' | 'right';
        sclera: { outer: Array<{ x: number; y: number }>; holes: unknown[] };
        pupil: { cx: number; cy: number; r: number };
      };
      expect(eye.kind).toBe('eye');
      expect(eye.side).toBe('left');
      expect(eye.sclera.outer).toHaveLength(4);
      expect(eye.pupil.r).toBeGreaterThan(0);
    });

    it('drops eyes/eyebrows missing a side', () => {
      const rec = emptyRecord('cartoon');
      const detected: DetectedFeature[] = [
        // No 'side' provided — should be filtered out
        { kind: 'eye', bbox: { x: 0.3, y: 0.3, width: 0.1, height: 0.05 }, confidence: 0.9 } as DetectedFeature,
        { kind: 'eyebrow', bbox: { x: 0.3, y: 0.2, width: 0.1, height: 0.02 }, confidence: 0.9 } as DetectedFeature,
      ];
      const out = mergeDetectedFeatures(rec, detected);
      expect(out.features).toHaveLength(0);
    });

    it('synthesizes MouthFeature with a horizontal polyline', () => {
      const rec = emptyRecord('cartoon', 1000, 800);
      const detected: DetectedFeature[] = [
        { kind: 'mouth', bbox: { x: 0.4, y: 0.7, width: 0.2, height: 0.05 }, confidence: 0.85 },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      const m = out.features[0] as { kind: 'mouth'; polyline: Array<{ x: number; y: number }> };
      expect(m.kind).toBe('mouth');
      expect(m.polyline).toHaveLength(2);
      // Polyline is horizontal at the bbox's vertical midpoint
      expect(m.polyline[0].y).toBe(m.polyline[1].y);
    });

    it('drops standalone "pupil" detections (handled as part of eye)', () => {
      const rec = emptyRecord('cartoon');
      const detected: DetectedFeature[] = [
        { kind: 'pupil', bbox: { x: 0.3, y: 0.3, width: 0.02, height: 0.02 }, confidence: 0.9 },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      expect(out.features).toHaveLength(0);
    });
  });

  describe('other categories', () => {
    it('synthesizes a SpireFeature with baseline + apex from the bbox', () => {
      const rec = emptyRecord('architecture', 1000, 800);
      const detected: DetectedFeature[] = [
        { kind: 'spire', bbox: { x: 0.45, y: 0.1, width: 0.1, height: 0.3 }, confidence: 0.9 },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      const s = out.features[0] as { kind: 'spire'; baseline: { x: number; y: number }; apex: { x: number; y: number } };
      expect(s.kind).toBe('spire');
      // apex above baseline
      expect(s.apex.y).toBeLessThan(s.baseline.y);
      // both vertically aligned (x midpoint of bbox)
      expect(s.apex.x).toBe(s.baseline.x);
    });

    it('synthesizes a SubFeature with sanitized lowercase name', () => {
      const rec = emptyRecord('figure');
      const detected: DetectedFeature[] = [
        { kind: 'sub-feature', name: 'TRUMPET', bbox: { x: 0.5, y: 0.3, width: 0.1, height: 0.1 }, confidence: 0.85 },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      const f = out.features[0] as { kind: 'sub-feature'; name: string };
      expect(f.name).toBe('trumpet');
    });

    it("defaults sub-feature name to 'unnamed' when missing", () => {
      const rec = emptyRecord('figure');
      const detected: DetectedFeature[] = [
        { kind: 'sub-feature', bbox: { x: 0.5, y: 0.3, width: 0.1, height: 0.1 }, confidence: 0.85 },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      const f = out.features[0] as { kind: 'sub-feature'; name: string };
      expect(f.name).toBe('unnamed');
    });

    it('synthesizes a LogoMarkFeature with bbox-as-polygon + rgb fallback', () => {
      const rec = emptyRecord('logo');
      const detected: DetectedFeature[] = [
        { kind: 'logo-mark', bbox: { x: 0.1, y: 0.1, width: 0.3, height: 0.3 }, confidence: 0.95 },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      const m = out.features[0] as { kind: 'logo-mark'; rgb: [number, number, number]; polygon: { outer: unknown[] } };
      expect(m.kind).toBe('logo-mark');
      expect(m.rgb).toEqual([0, 0, 0]);    // builder will resample
      expect(m.polygon.outer).toHaveLength(4);
    });
  });

  describe('rich geometry (LLM polylines / polygons)', () => {
    it('eye uses LLM-provided polygon for sclera when present (almond shape)', () => {
      const rec = emptyRecord('cartoon', 1000, 800);
      const polygon = [
        { x: 0.30, y: 0.43 },
        { x: 0.35, y: 0.40 },
        { x: 0.40, y: 0.43 },
        { x: 0.40, y: 0.47 },
        { x: 0.35, y: 0.50 },
        { x: 0.30, y: 0.47 },
      ];
      const detected: DetectedFeature[] = [
        {
          kind: 'eye',
          side: 'left',
          bbox: { x: 0.30, y: 0.40, width: 0.10, height: 0.10 },
          polygon,
          confidence: 0.9,
        },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      const eye = out.features[0] as { kind: 'eye'; sclera: { outer: Array<{ x: number; y: number }> } };
      // 6 vertices from the LLM polygon, NOT 4 from the bbox.
      expect(eye.sclera.outer).toHaveLength(6);
      // First vertex denormalized to pixels: (0.30*1000, 0.43*800) = (300, 344)
      expect(eye.sclera.outer[0]).toEqual({ x: 300, y: 344 });
    });

    it('falls back to bbox rectangle when polygon is missing', () => {
      const rec = emptyRecord('cartoon');
      const detected: DetectedFeature[] = [
        { kind: 'eye', side: 'left', bbox: { x: 0.3, y: 0.3, width: 0.1, height: 0.05 }, confidence: 0.9 },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      const eye = out.features[0] as { sclera: { outer: Array<{ x: number; y: number }> } };
      expect(eye.sclera.outer).toHaveLength(4);
    });

    it('eyebrow uses LLM-provided polyline (curve) when present', () => {
      const rec = emptyRecord('cartoon', 1000, 800);
      const polyline = [
        { x: 0.30, y: 0.35 },
        { x: 0.32, y: 0.33 },
        { x: 0.35, y: 0.32 },
        { x: 0.38, y: 0.33 },
        { x: 0.40, y: 0.35 },
      ];
      const detected: DetectedFeature[] = [
        {
          kind: 'eyebrow',
          side: 'left',
          bbox: { x: 0.30, y: 0.32, width: 0.10, height: 0.04 },
          polyline,
          confidence: 0.85,
        },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      const brow = out.features[0] as { polyline: Array<{ x: number; y: number }> };
      expect(brow.polyline).toHaveLength(5);
      // Mid-vertex denormalized: (0.35*1000, 0.32*800) = (350, 256)
      expect(brow.polyline[2]).toEqual({ x: 350, y: 256 });
    });

    it('mouth uses LLM polyline (smile/frown curve) when present', () => {
      const rec = emptyRecord('cartoon', 1000, 800);
      const polyline = [
        { x: 0.40, y: 0.70 },
        { x: 0.45, y: 0.74 },
        { x: 0.50, y: 0.75 },
        { x: 0.55, y: 0.74 },
        { x: 0.60, y: 0.70 },
      ];
      const detected: DetectedFeature[] = [
        {
          kind: 'mouth',
          bbox: { x: 0.40, y: 0.68, width: 0.20, height: 0.10 },
          polyline,
          confidence: 0.9,
        },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      const mouth = out.features[0] as { polyline: Array<{ x: number; y: number }> };
      expect(mouth.polyline).toHaveLength(5);
    });

    it('drops a degenerate polyline (< 2 points) and falls back to bbox-as-line', () => {
      const rec = emptyRecord('cartoon');
      const detected: DetectedFeature[] = [
        {
          kind: 'mouth',
          bbox: { x: 0.4, y: 0.7, width: 0.2, height: 0.05 },
          polyline: [{ x: 0.5, y: 0.5 }],     // only 1 point — degenerate
          confidence: 0.8,
        },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      const mouth = out.features[0] as { polyline: Array<{ x: number; y: number }> };
      // Falls back to bbox-derived 2-point horizontal line.
      expect(mouth.polyline).toHaveLength(2);
    });

    it('drops a degenerate polygon (< 3 vertices) and falls back to bbox rectangle', () => {
      const rec = emptyRecord('cartoon');
      const detected: DetectedFeature[] = [
        {
          kind: 'eye',
          side: 'left',
          bbox: { x: 0.3, y: 0.3, width: 0.1, height: 0.05 },
          polygon: [{ x: 0.3, y: 0.3 }, { x: 0.4, y: 0.4 }],   // 2 points — degenerate
          confidence: 0.9,
        },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      const eye = out.features[0] as { sclera: { outer: Array<{ x: number; y: number }> } };
      expect(eye.sclera.outer).toHaveLength(4);
    });
  });

  describe('merge semantics', () => {
    it('appends to existing features (does not replace)', () => {
      const rec: FeatureRecord = {
        ...emptyRecord('cartoon'),
        features: [{ kind: 'outline', polygon: { outer: [{ x: 0, y: 0 }, { x: 10, y: 10 }], holes: [] } } as never],
      };
      const detected: DetectedFeature[] = [
        { kind: 'mouth', bbox: { x: 0.4, y: 0.7, width: 0.2, height: 0.05 }, confidence: 0.85 },
      ];
      const out = mergeDetectedFeatures(rec, detected);
      expect(out.features).toHaveLength(2);
      expect(out.features[0].kind).toBe('outline');   // unchanged
      expect(out.features[1].kind).toBe('mouth');     // appended
    });

    it('does not mutate the input record', () => {
      const rec = emptyRecord('cartoon');
      const before = JSON.stringify(rec);
      mergeDetectedFeatures(rec, [
        { kind: 'mouth', bbox: { x: 0.4, y: 0.7, width: 0.2, height: 0.05 }, confidence: 0.85 },
      ]);
      expect(JSON.stringify(rec)).toBe(before);
    });
  });
});
