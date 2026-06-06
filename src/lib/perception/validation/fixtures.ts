/**
 * Hand-written FeatureRecord fixtures.
 *
 * These exist before any detector implementation so the validation gate
 * can be tested in isolation, and so detector PRs (M-perc-2+) have a
 * reference shape to produce. Each fixture is the minimal record that
 * passes its category's rule with zero error-severity issues; helper
 * factories make it easy to construct degraded variants for negative
 * tests.
 *
 * Status: M-perc-1.
 */

import type {
  EyeFeature,
  FaceFeature,
  Feature,
  FeatureRecord,
  MouthFeature,
  OutlineFeature,
  PetalFeature,
  SilhouetteFeature,
  SpireFeature,
  SubFeature,
} from '../types/feature-record';
import type { Category } from '../types/category';
import type { DetectionProvenance } from '../types/feature-record';

function provenance(detectorId: string, cvTechniques: string[]): DetectionProvenance {
  return { detectorId, cvTechniques, thresholds: {} };
}

function makeRecord(category: Category, detectorId: string, features: Feature[]): FeatureRecord {
  return {
    schemaVersion: 1,
    category,
    imageMeta: { widthPx: 512, heightPx: 512, physicalMm: { w: 100, h: 100 } },
    features,
    provenance: provenance(detectorId, ['fixture']),
    diagnostics: { confidence: 1, warnings: [] },
  };
}

// ─── Cartoon ───────────────────────────────────────────────────────────────

export function cartoonFixture(): FeatureRecord {
  const face: FaceFeature = {
    kind: 'face',
    bbox: { x: 100, y: 100, width: 300, height: 300 },
    landmarks: [
      { name: 'left-eye-center', point: { x: 180, y: 220 } },
      { name: 'right-eye-center', point: { x: 320, y: 220 } },
      { name: 'mouth-center', point: { x: 250, y: 340 } },
    ],
    confidence: 0.9,
  };
  const leftEye: EyeFeature = {
    kind: 'eye',
    side: 'left',
    bbox: { x: 160, y: 200, width: 40, height: 30 },
    pupil: { cx: 180, cy: 220, r: 6 },
  };
  const rightEye: EyeFeature = {
    kind: 'eye',
    side: 'right',
    bbox: { x: 300, y: 200, width: 40, height: 30 },
    pupil: { cx: 320, cy: 220, r: 6 },
  };
  const mouth: MouthFeature = {
    kind: 'mouth',
    polyline: [{ x: 220, y: 340 }, { x: 250, y: 360 }, { x: 280, y: 340 }],
    expression: 'smile',
  };
  const outline: OutlineFeature = {
    kind: 'outline',
    polygon: {
      outer: [
        { x: 100, y: 100 },
        { x: 400, y: 100 },
        { x: 400, y: 400 },
        { x: 100, y: 400 },
      ],
      holes: [],
    },
  };
  const eyebrow: Feature = {
    kind: 'eyebrow',
    side: 'left',
    polyline: [{ x: 160, y: 185 }, { x: 200, y: 180 }],
  };
  const eyebrow2: Feature = {
    kind: 'eyebrow',
    side: 'right',
    polyline: [{ x: 300, y: 180 }, { x: 340, y: 185 }],
  };
  return makeRecord('cartoon', 'fixture.cartoon@v1', [face, leftEye, rightEye, mouth, outline, eyebrow, eyebrow2]);
}

// ─── Architecture ──────────────────────────────────────────────────────────

export function architectureFixture(): FeatureRecord {
  const spire: SpireFeature = {
    kind: 'spire',
    baseline: { x: 250, y: 380 },
    apex: { x: 250, y: 80 },
    widthMm: 12,
  };
  const sideSpire: SpireFeature = {
    kind: 'spire',
    baseline: { x: 150, y: 360 },
    apex: { x: 150, y: 180 },
    widthMm: 8,
  };
  const column: Feature = {
    kind: 'column',
    bbox: { x: 200, y: 260, width: 20, height: 120 },
    verticality: 0.98,
  };
  const symmetry: Feature = {
    kind: 'symmetry-axis',
    line: { a: { x: 250, y: 60 }, b: { x: 250, y: 460 } },
  };
  return makeRecord('architecture', 'fixture.architecture@v1', [spire, sideSpire, column, symmetry]);
}

// ─── Botanical ─────────────────────────────────────────────────────────────

function petal(group: string, offsetX: number, offsetY: number): PetalFeature {
  return {
    kind: 'petal',
    siblingGroup: group,
    polygon: {
      outer: [
        { x: 250 + offsetX, y: 250 + offsetY },
        { x: 270 + offsetX, y: 240 + offsetY },
        { x: 280 + offsetX, y: 260 + offsetY },
        { x: 260 + offsetX, y: 270 + offsetY },
      ],
      holes: [],
    },
  };
}

export function botanicalFixture(): FeatureRecord {
  const petals = [
    petal('bloom-1', -30, -30),
    petal('bloom-1', 30, -30),
    petal('bloom-1', 30, 30),
    petal('bloom-1', -30, 30),
  ];
  const center: Feature = {
    kind: 'flower-center',
    circle: { cx: 250, cy: 250, r: 15 },
  };
  const leaf: Feature = {
    kind: 'leaf',
    polygon: {
      outer: [
        { x: 80, y: 300 },
        { x: 140, y: 280 },
        { x: 150, y: 340 },
        { x: 90, y: 360 },
      ],
      holes: [],
    },
  };
  const stem: Feature = {
    kind: 'stem',
    polyline: [{ x: 250, y: 280 }, { x: 250, y: 460 }],
    widthMm: 2,
  };
  return makeRecord('botanical', 'fixture.botanical@v1', [...petals, center, leaf, stem]);
}

// ─── Figure ────────────────────────────────────────────────────────────────

export function figureFixture(): FeatureRecord {
  const silhouette: SilhouetteFeature = {
    kind: 'silhouette',
    polygon: {
      outer: [
        { x: 200, y: 80 },
        { x: 300, y: 80 },
        { x: 320, y: 460 },
        { x: 180, y: 460 },
      ],
      holes: [],
    },
  };
  const trumpet: SubFeature = {
    kind: 'sub-feature',
    name: 'trumpet',
    geom: { kind: 'polyline', polyline: [{ x: 300, y: 140 }, { x: 380, y: 100 }] },
  };
  const raisedArm: SubFeature = {
    kind: 'sub-feature',
    name: 'raised-arm',
    geom: { kind: 'polyline', polyline: [{ x: 280, y: 220 }, { x: 350, y: 140 }] },
  };
  const skeleton: Feature = {
    kind: 'skeleton',
    polylines: [
      [{ x: 250, y: 80 }, { x: 250, y: 460 }],
      [{ x: 280, y: 220 }, { x: 350, y: 140 }],
    ],
  };
  return makeRecord('figure', 'fixture.figure@v1', [silhouette, trumpet, raisedArm, skeleton]);
}
