import { assertManualQaQualitySchema, type ManualQaQualityResult } from './manual-qa-quality-schema';

export interface ManualQaArtifactResult extends ManualQaQualityResult {
  family: string;
  fixtureFamily: string;
  detectedPipeline: string;
  modernEligible: boolean;
  objectCountsByRole: {
    fill: number;
    satin: number;
    running: number;
    ignored: number;
    review: number;
    total: number;
  };
  warnings: {
    analysis: string[];
    prepare: string[];
    coordinate: string[];
    legacy: string[];
    modern: string[];
    export: string[];
  };
  stitchCount: {
    coordinate: number;
  };
  trimCount: {
    coordinate: number;
  };
  colorChanges: {
    coordinate: number;
  };
  fileSize: {
    modernExportBytes?: number;
  };
  previewQuality: 'good' | 'mixed' | 'poor';
  exportTrustworthy: 'yes' | 'mixed' | 'no';
  majorIssue: string;
  nextInvestment: string;
}

export interface ManualQaArtifact {
  startedAt: string;
  finishedAt: string;
  baseUrl: string;
  targetFormat: string;
  note: string;
  results: ManualQaArtifactResult[];
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function assertArrayOfStrings(value: unknown, field: string): asserts value is string[] {
  if (!Array.isArray(value) || value.some((entry) => !isNonEmptyString(entry))) {
    throw new Error(`manual-qa artifact: '${field}' must be an array of strings`);
  }
}

export function assertManualQaArtifactSchema(artifact: ManualQaArtifact): void {
  if (!artifact || typeof artifact !== 'object') {
    throw new Error('manual-qa artifact: missing artifact object');
  }

  for (const field of ['startedAt', 'finishedAt', 'baseUrl', 'targetFormat', 'note'] as const) {
    if (!isNonEmptyString(artifact[field])) {
      throw new Error(`manual-qa artifact: missing required top-level field '${field}'`);
    }
  }

  if (!Array.isArray(artifact.results) || artifact.results.length === 0) {
    throw new Error("manual-qa artifact: 'results' must be a non-empty array");
  }

  for (const result of artifact.results) {
    const prefix = `manual-qa artifact result for ${result.image ?? 'unknown image'}`;

    for (const field of ['image', 'family', 'fixtureFamily', 'detectedPipeline', 'majorIssue', 'nextInvestment'] as const) {
      if (!isNonEmptyString(result[field])) {
        throw new Error(`${prefix}: missing required result field '${field}'`);
      }
    }

    if (typeof result.modernEligible !== 'boolean') {
      throw new Error(`${prefix}: 'modernEligible' must be boolean`);
    }

    const roleCounts = result.objectCountsByRole;
    if (!roleCounts || typeof roleCounts !== 'object') {
      throw new Error(`${prefix}: missing objectCountsByRole`);
    }
    for (const field of ['fill', 'satin', 'running', 'ignored', 'review', 'total'] as const) {
      if (typeof roleCounts[field] !== 'number' || !Number.isFinite(roleCounts[field])) {
        throw new Error(`${prefix}: objectCountsByRole.${field} must be numeric`);
      }
    }

    const warnings = result.warnings;
    if (!warnings || typeof warnings !== 'object') {
      throw new Error(`${prefix}: missing warnings object`);
    }
    assertArrayOfStrings(warnings.analysis, 'warnings.analysis');
    assertArrayOfStrings(warnings.prepare, 'warnings.prepare');
    assertArrayOfStrings(warnings.coordinate, 'warnings.coordinate');
    assertArrayOfStrings(warnings.legacy, 'warnings.legacy');
    assertArrayOfStrings(warnings.modern, 'warnings.modern');
    assertArrayOfStrings(warnings.export, 'warnings.export');

    if (!result.stitchCount || !Number.isFinite(result.stitchCount.coordinate)) {
      throw new Error(`${prefix}: stitchCount.coordinate must be numeric`);
    }
    if (!result.trimCount || !Number.isFinite(result.trimCount.coordinate)) {
      throw new Error(`${prefix}: trimCount.coordinate must be numeric`);
    }
    if (!result.colorChanges || !Number.isFinite(result.colorChanges.coordinate)) {
      throw new Error(`${prefix}: colorChanges.coordinate must be numeric`);
    }

    if (!['good', 'mixed', 'poor'].includes(result.previewQuality)) {
      throw new Error(`${prefix}: previewQuality must be good|mixed|poor`);
    }
    if (!['yes', 'mixed', 'no'].includes(result.exportTrustworthy)) {
      throw new Error(`${prefix}: exportTrustworthy must be yes|mixed|no`);
    }
  }

  assertManualQaQualitySchema(artifact.results);
}
