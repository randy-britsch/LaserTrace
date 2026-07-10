import {
  embroideryFamilyCoverageFloors,
  embroideryFamilyFixtures,
  type EmbroideryFixtureFamily,
} from '@/__tests__/fixtures/embroidery-family-fixtures';
import type { ManualQaArtifactResult } from './manual-qa-artifact-schema';

type QualityBand = 'blocked' | 'poor' | 'mixed' | 'promising';

const QUALITY_BANDS: QualityBand[] = ['blocked', 'poor', 'mixed', 'promising'];
const REQUIRED_RESULT_FIELDS = ['image', 'family', 'fixtureFamily', 'detectedPipeline', 'quality'] as const;

export interface ManualQaGuardSummaryException {
  image: string;
  fixtureFamily: string;
  detectedPipeline: string;
  overallQuality: string;
  reasons: string[];
}

export interface ManualQaGuardSummary {
  generatedAt: string;
  resultsCount: number;
  familyCoverage: Record<EmbroideryFixtureFamily, {
    count: number;
    coverageFloor: number;
    meetsCoverageFloor: boolean;
  }>;
  overallQualityBands: Record<QualityBand, number>;
  blockedManualReviewExceptions: {
    count: number;
    items: ManualQaGuardSummaryException[];
  };
  requiredFieldPresence: {
    allRequiredPresent: boolean;
    missingCount: number;
    missingByImage: Array<{
      image: string;
      missingFields: string[];
    }>;
  };
  policyDriftWarnings: string[];
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function toFixturePolicyMap() {
  const map = new Map<string, (typeof embroideryFamilyFixtures)[number]['policy']>();
  for (const fixture of embroideryFamilyFixtures) {
    map.set(fixture.family, fixture.policy);
  }
  return map;
}

function findMissingFields(result: Partial<ManualQaArtifactResult>): string[] {
  const missing: string[] = [];
  for (const field of REQUIRED_RESULT_FIELDS) {
    if (field === 'quality') {
      if (!result.quality || typeof result.quality !== 'object') {
        missing.push('quality');
      }
      continue;
    }

    if (!hasText(result[field])) {
      missing.push(field);
    }
  }

  const quality = result.quality;
  if (!quality || typeof quality !== 'object') {
    return missing;
  }

  if (!hasText(quality.overallQuality)) {
    missing.push('quality.overallQuality');
  }
  if (!Array.isArray(quality.reasons) || quality.reasons.length === 0) {
    missing.push('quality.reasons');
  }

  return missing;
}

export function buildManualQaGuardSummary(args: {
  generatedAt: string;
  results: ManualQaArtifactResult[];
}): ManualQaGuardSummary {
  const policyByFamily = toFixturePolicyMap();
  const familyCoverage: ManualQaGuardSummary['familyCoverage'] = {
    'logo-flat': { count: 0, coverageFloor: embroideryFamilyCoverageFloors['logo-flat'], meetsCoverageFloor: false },
    'line-art': { count: 0, coverageFloor: embroideryFamilyCoverageFloors['line-art'], meetsCoverageFloor: false },
    'patch-illustration': { count: 0, coverageFloor: embroideryFamilyCoverageFloors['patch-illustration'], meetsCoverageFloor: false },
    'photo-like-manual-review': {
      count: 0,
      coverageFloor: embroideryFamilyCoverageFloors['photo-like-manual-review'],
      meetsCoverageFloor: false,
    },
  };

  const overallQualityBands: ManualQaGuardSummary['overallQualityBands'] = {
    blocked: 0,
    poor: 0,
    mixed: 0,
    promising: 0,
  };

  const blockedManualReviewItems: ManualQaGuardSummaryException[] = [];
  const missingByImage: ManualQaGuardSummary['requiredFieldPresence']['missingByImage'] = [];
  const policyDriftWarnings = new Set<string>();

  for (const result of args.results) {
    const image = hasText(result.image) ? result.image : 'unknown-image';
    const missingFields = findMissingFields(result);
    if (missingFields.length > 0) {
      missingByImage.push({ image, missingFields: [...missingFields].sort() });
      policyDriftWarnings.add(`${image}: missing required fields (${[...missingFields].sort().join(', ')})`);
      continue;
    }

    const fixtureFamily = result.fixtureFamily as EmbroideryFixtureFamily;
    if (!(fixtureFamily in familyCoverage)) {
      policyDriftWarnings.add(`${image}: unknown fixtureFamily '${result.fixtureFamily}'`);
    } else {
      familyCoverage[fixtureFamily].count += 1;
    }

    const band = result.quality.overallQuality as QualityBand;
    if (QUALITY_BANDS.includes(band)) {
      overallQualityBands[band] += 1;
    } else {
      policyDriftWarnings.add(`${image}: unknown overallQuality '${result.quality.overallQuality}'`);
    }

    if (band === 'blocked' || result.detectedPipeline === 'manual-review') {
      blockedManualReviewItems.push({
        image,
        fixtureFamily: result.fixtureFamily,
        detectedPipeline: result.detectedPipeline,
        overallQuality: result.quality.overallQuality,
        reasons: [...result.quality.reasons],
      });
    }

    const expectedPolicy = policyByFamily.get(result.fixtureFamily);
    if (!expectedPolicy) {
      policyDriftWarnings.add(`${image}: no fixture policy found for family '${result.fixtureFamily}'`);
      continue;
    }

    if (result.detectedPipeline !== expectedPolicy.expectedPipeline) {
      policyDriftWarnings.add(
        `${image}: pipeline drift expected '${expectedPolicy.expectedPipeline}' but got '${result.detectedPipeline}'`,
      );
    }

    if (!expectedPolicy.allowedQualityBands.includes(band)) {
      policyDriftWarnings.add(
        `${image}: quality band '${band}' not allowed for family '${result.fixtureFamily}'`,
      );
    }

    if (
      expectedPolicy.expectedManualReviewBlock
      && !(band === 'blocked' && result.quality.reasons.some((reason) => reason.includes('manual-review')))
    ) {
      policyDriftWarnings.add(`${image}: expected explicit manual-review block semantics`);
    }
  }

  for (const family of Object.keys(familyCoverage) as EmbroideryFixtureFamily[]) {
    const coverage = familyCoverage[family];
    coverage.meetsCoverageFloor = coverage.count >= coverage.coverageFloor;
    if (!coverage.meetsCoverageFloor) {
      policyDriftWarnings.add(
        `family coverage floor not met for '${family}' (${coverage.count}/${coverage.coverageFloor})`,
      );
    }
  }

  return {
    generatedAt: args.generatedAt,
    resultsCount: args.results.length,
    familyCoverage,
    overallQualityBands,
    blockedManualReviewExceptions: {
      count: blockedManualReviewItems.length,
      items: blockedManualReviewItems.sort((a, b) => a.image.localeCompare(b.image)),
    },
    requiredFieldPresence: {
      allRequiredPresent: missingByImage.length === 0,
      missingCount: missingByImage.length,
      missingByImage: missingByImage.sort((a, b) => a.image.localeCompare(b.image)),
    },
    policyDriftWarnings: [...policyDriftWarnings].sort(),
  };
}

export function assertManualQaGuardSummarySchema(summary: ManualQaGuardSummary): void {
  if (!summary || typeof summary !== 'object') {
    throw new Error('manual-qa guard summary: missing summary object');
  }

  if (!hasText(summary.generatedAt)) {
    throw new Error("manual-qa guard summary: missing required field 'generatedAt'");
  }
  if (!Number.isFinite(summary.resultsCount) || summary.resultsCount < 0) {
    throw new Error("manual-qa guard summary: invalid 'resultsCount'");
  }

  for (const family of Object.keys(embroideryFamilyCoverageFloors) as EmbroideryFixtureFamily[]) {
    const coverage = summary.familyCoverage?.[family];
    if (!coverage) {
      throw new Error(`manual-qa guard summary: missing familyCoverage for '${family}'`);
    }
    if (!Number.isFinite(coverage.count) || !Number.isFinite(coverage.coverageFloor)) {
      throw new Error(`manual-qa guard summary: invalid familyCoverage counts for '${family}'`);
    }
    if (typeof coverage.meetsCoverageFloor !== 'boolean') {
      throw new Error(`manual-qa guard summary: invalid meetsCoverageFloor for '${family}'`);
    }
  }

  for (const band of QUALITY_BANDS) {
    if (!Number.isFinite(summary.overallQualityBands?.[band])) {
      throw new Error(`manual-qa guard summary: missing overallQualityBands '${band}'`);
    }
  }

  if (!summary.blockedManualReviewExceptions || typeof summary.blockedManualReviewExceptions !== 'object') {
    throw new Error("manual-qa guard summary: missing 'blockedManualReviewExceptions'");
  }
  if (!Number.isFinite(summary.blockedManualReviewExceptions.count)) {
    throw new Error("manual-qa guard summary: invalid 'blockedManualReviewExceptions.count'");
  }
  if (!Array.isArray(summary.blockedManualReviewExceptions.items)) {
    throw new Error("manual-qa guard summary: invalid 'blockedManualReviewExceptions.items'");
  }

  if (!summary.requiredFieldPresence || typeof summary.requiredFieldPresence !== 'object') {
    throw new Error("manual-qa guard summary: missing 'requiredFieldPresence'");
  }
  if (typeof summary.requiredFieldPresence.allRequiredPresent !== 'boolean') {
    throw new Error("manual-qa guard summary: invalid 'requiredFieldPresence.allRequiredPresent'");
  }
  if (!Number.isFinite(summary.requiredFieldPresence.missingCount)) {
    throw new Error("manual-qa guard summary: invalid 'requiredFieldPresence.missingCount'");
  }
  if (!Array.isArray(summary.requiredFieldPresence.missingByImage)) {
    throw new Error("manual-qa guard summary: invalid 'requiredFieldPresence.missingByImage'");
  }

  if (!Array.isArray(summary.policyDriftWarnings)) {
    throw new Error("manual-qa guard summary: invalid 'policyDriftWarnings'");
  }
}