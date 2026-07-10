import { buildLogoPrepDebug } from '@/lib/embroidery/logo-prep-debug';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';
import type { LogoObjectPrepResult } from '@/lib/embroidery/logo-object-prep';
import type { LogoReviewRecoveryResult } from '@/lib/embroidery/logo-review-recovery';

function makeObject(overrides: Partial<EmbroideryObject> = {}): EmbroideryObject {
  return {
    id: 'obj-1',
    source: { kind: 'svg-path', sourceId: 'p-1' },
    role: 'review',
    color: { hex: '#224466' },
    geometry: {
      pathData: 'M 0 0 L 20 0 L 20 12 L 0 12',
      bounds: { x: 0, y: 0, width: 20, height: 12 },
      areaMm2: 240,
      minWidthMm: 12,
      maxWidthMm: 20,
    },
    stitch: {},
    order: 0,
    warnings: [],
    ...overrides,
  };
}

function makePrepSummary(overrides: Partial<LogoObjectPrepResult['summary']> = {}): LogoObjectPrepResult {
  return {
    objects: [],
    summary: {
      inputObjectCount: 3,
      outputObjectCount: 3,
      promotedFillCount: 1,
      promotedSatinCount: 1,
      suppressedRunningCount: 1,
      reviewCount: 2,
      ...overrides,
    },
    warnings: [],
  };
}

function makeRecoverySummary(overrides: Partial<LogoReviewRecoveryResult['summary']> = {}): LogoReviewRecoveryResult {
  return {
    objects: [],
    summary: {
      inputReviewCount: 4,
      recoveredFillCount: 1,
      recoveredSatinCount: 1,
      keptReviewCount: 2,
      skippedBackgroundLikeCount: 1,
      ...overrides,
    },
    warnings: [],
  };
}

describe('logo prep debug metadata', () => {
  it('reports recovered fill/satin counts and remaining review metadata', () => {
    const objects = [
      makeObject({
        id: 'background',
        warnings: ['Large logo region covers 93% of design area and was left for review as possible background.'],
      }),
      makeObject({
        id: 'over-budget',
        warnings: ['Kept reviewed logo region in review because estimated fill stitches exceeded safety budget.'],
      }),
      makeObject({ id: 'safe-fill', role: 'fill' }),
    ];

    const debug = buildLogoPrepDebug(objects, makePrepSummary(), makeRecoverySummary());

    expect(debug.promotedFillCount).toBe(1);
    expect(debug.promotedSatinCount).toBe(1);
    expect(debug.recoveredFillCount).toBe(1);
    expect(debug.recoveredSatinCount).toBe(1);
    expect(debug.keptReviewCount).toBe(2);
    expect(debug.remainingReviewObjects).toHaveLength(2);
    expect(debug.remainingReviewObjects[0]).toMatchObject({
      id: expect.any(String),
      reason: expect.any(String),
    });
  });

  it('distinguishes background-like review from over-budget review', () => {
    const objects = [
      makeObject({
        id: 'background',
        warnings: ['Large logo region covers 100% of design area and was left for review as possible background.'],
      }),
      makeObject({
        id: 'budget',
        warnings: ['Kept reviewed logo region in review because estimated fill stitches exceeded safety budget.'],
      }),
    ];

    const debug = buildLogoPrepDebug(objects, makePrepSummary(), makeRecoverySummary({ skippedBackgroundLikeCount: 1 }));
    const reasons = new Map(debug.remainingReviewObjects.map((item) => [item.id, item.reason]));

    expect(reasons.get('background')).toBe('background-like');
    expect(reasons.get('budget')).toBe('over-budget');
    expect(debug.keptBackgroundLikeCount).toBe(1);
    expect(debug.overBudgetReviewCount).toBe(1);
  });
});
