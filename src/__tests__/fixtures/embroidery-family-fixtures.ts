export type EmbroideryFixtureFamily =
  | 'logo-flat'
  | 'line-art'
  | 'patch-illustration'
  | 'photo-like-manual-review';

export type EmbroideryEvidenceTier = 'baseline' | 'stress-edge';

export const embroideryFamilyCoverageFloors: Record<EmbroideryFixtureFamily, number> = {
  'logo-flat': 2,
  'line-art': 2,
  'patch-illustration': 4,
  'photo-like-manual-review': 2,
};

export const embroideryFamilyStressCoverageFloors: Record<EmbroideryFixtureFamily, number> = {
  'logo-flat': 1,
  'line-art': 1,
  'patch-illustration': 1,
  'photo-like-manual-review': 1,
};

export interface EmbroideryFamilyFixture {
  id: string;
  label: string;
  fixture: string;
  family: EmbroideryFixtureFamily;
  evidenceTier: EmbroideryEvidenceTier;
  policy: {
    expectedPipeline: 'logo-fill' | 'line-running' | 'patch-simplified' | 'manual-review';
    expectedManualReviewBlock: boolean;
    allowedQualityBands: Array<'blocked' | 'poor' | 'mixed' | 'promising'>;
  };
  expectations: {
    logoPrep?: boolean;
    patchPrep?: boolean;
    patchPreviewOptInOnly?: boolean;
    patchPipelineDebug?: boolean;
    modernPreviewMayProduceCommands?: boolean;
    mustNotHavePatchPipelineDebug?: boolean;
    safetyMustHold?: boolean;
    expectManualReview?: boolean;
  };
}

export const embroideryFamilyFixtures: EmbroideryFamilyFixture[] = [
  {
    id: 'westlake-logo',
    label: 'Westlake logo',
    fixture: 'westlake-logo.png',
    family: 'logo-flat',
    evidenceTier: 'baseline',
    policy: {
      expectedPipeline: 'logo-fill',
      expectedManualReviewBlock: false,
      allowedQualityBands: ['blocked', 'mixed', 'promising'],
    },
    expectations: {
      logoPrep: true,
      mustNotHavePatchPipelineDebug: true,
      safetyMustHold: true,
    },
  },
  {
    id: 'eternal-family-logo',
    label: 'Eternal family logo',
    fixture: 'eternal-family-transparent.png',
    family: 'logo-flat',
    evidenceTier: 'stress-edge',
    policy: {
      expectedPipeline: 'logo-fill',
      expectedManualReviewBlock: false,
      allowedQualityBands: ['blocked', 'mixed', 'promising'],
    },
    expectations: {
      logoPrep: true,
      mustNotHavePatchPipelineDebug: true,
      safetyMustHold: true,
    },
  },
  {
    id: 'slc-temple',
    label: 'SLC temple',
    fixture: 'slc-temple.png',
    family: 'line-art',
    evidenceTier: 'baseline',
    policy: {
      expectedPipeline: 'line-running',
      expectedManualReviewBlock: false,
      allowedQualityBands: ['blocked', 'poor', 'mixed', 'promising'],
    },
    expectations: {
      mustNotHavePatchPipelineDebug: true,
      safetyMustHold: true,
    },
  },
  {
    id: 'laie-temple-line-art',
    label: 'Laie temple line-art study',
    fixture: 'Laie-Temple.png',
    family: 'line-art',
    evidenceTier: 'stress-edge',
    policy: {
      expectedPipeline: 'line-running',
      expectedManualReviewBlock: false,
      allowedQualityBands: ['blocked', 'poor', 'mixed', 'promising'],
    },
    expectations: {
      mustNotHavePatchPipelineDebug: true,
      safetyMustHold: true,
    },
  },
  {
    id: 'plumeria',
    label: 'Plumeria flower',
    fixture: 'plumeria.png',
    family: 'patch-illustration',
    evidenceTier: 'baseline',
    policy: {
      expectedPipeline: 'manual-review',
      expectedManualReviewBlock: false,
      allowedQualityBands: ['poor', 'mixed', 'promising'],
    },
    expectations: {
      patchPrep: true,
      patchPreviewOptInOnly: true,
      patchPipelineDebug: true,
      modernPreviewMayProduceCommands: true,
      safetyMustHold: true,
      expectManualReview: true,
    },
  },
  {
    id: 'hibiscus',
    label: 'Hibiscus flower',
    fixture: 'hibiscus.png',
    family: 'patch-illustration',
    evidenceTier: 'baseline',
    policy: {
      expectedPipeline: 'manual-review',
      expectedManualReviewBlock: false,
      allowedQualityBands: ['poor', 'mixed', 'promising'],
    },
    expectations: {
      patchPrep: true,
      patchPreviewOptInOnly: true,
      patchPipelineDebug: true,
      modernPreviewMayProduceCommands: true,
      safetyMustHold: true,
      expectManualReview: true,
    },
  },
  {
    id: 'floyd',
    label: 'Floyd cartoon',
    fixture: 'Floyd.png',
    family: 'patch-illustration',
    evidenceTier: 'stress-edge',
    policy: {
      expectedPipeline: 'manual-review',
      expectedManualReviewBlock: false,
      allowedQualityBands: ['poor', 'mixed', 'promising'],
    },
    expectations: {
      patchPrep: true,
      patchPreviewOptInOnly: true,
      patchPipelineDebug: true,
      modernPreviewMayProduceCommands: true,
      safetyMustHold: true,
      expectManualReview: true,
    },
  },
  {
    id: 'knuckles',
    label: 'Knuckles cartoon',
    fixture: 'knuckles.png',
    family: 'patch-illustration',
    evidenceTier: 'baseline',
    policy: {
      expectedPipeline: 'patch-simplified',
      expectedManualReviewBlock: false,
      allowedQualityBands: ['poor', 'mixed', 'promising'],
    },
    expectations: {
      patchPrep: true,
      patchPreviewOptInOnly: true,
      patchPipelineDebug: true,
      modernPreviewMayProduceCommands: true,
      safetyMustHold: true,
      expectManualReview: true,
    },
  },
  {
    id: 'westlake-mascot-photo-like',
    label: 'Westlake mascot logo',
    fixture: 'images.jpg',
    family: 'logo-flat',
    evidenceTier: 'baseline',
    policy: {
      expectedPipeline: 'logo-fill',
      expectedManualReviewBlock: false,
      allowedQualityBands: ['blocked', 'mixed', 'promising'],
    },
    expectations: {
      logoPrep: true,
      modernPreviewMayProduceCommands: true,
      mustNotHavePatchPipelineDebug: true,
      safetyMustHold: true,
    },
  },
  {
    id: 'saratoga-temple-photo-like',
    label: 'Saratoga temple photo-like',
    fixture: 'saratoga_springs_utah_temple_exteriors.jpg',
    family: 'photo-like-manual-review',
    evidenceTier: 'stress-edge',
    policy: {
      expectedPipeline: 'manual-review',
      expectedManualReviewBlock: true,
      allowedQualityBands: ['blocked'],
    },
    expectations: {
      patchPrep: true,
      patchPreviewOptInOnly: true,
      patchPipelineDebug: true,
      modernPreviewMayProduceCommands: true,
      safetyMustHold: true,
      expectManualReview: true,
    },
  },
  {
    id: 'timp-temple-photo-like',
    label: 'Timpanogos temple photo-like',
    fixture: 'timp-temple.jpg',
    family: 'photo-like-manual-review',
    evidenceTier: 'baseline',
    policy: {
      expectedPipeline: 'manual-review',
      expectedManualReviewBlock: true,
      allowedQualityBands: ['blocked'],
    },
    expectations: {
      patchPrep: true,
      patchPreviewOptInOnly: true,
      patchPipelineDebug: true,
      modernPreviewMayProduceCommands: true,
      safetyMustHold: true,
      expectManualReview: true,
    },
  },
];

export function getEmbroideryStressFixtures(): EmbroideryFamilyFixture[] {
  return embroideryFamilyFixtures.filter((fixture) => fixture.evidenceTier === 'stress-edge');
}
