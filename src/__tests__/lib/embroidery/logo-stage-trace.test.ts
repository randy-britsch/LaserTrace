import { buildLogoStageTrace } from '@/lib/embroidery/logo-stage-trace';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function makeObject(role: EmbroideryObject['role'], id: string): EmbroideryObject {
  return {
    id,
    source: { kind: 'svg-path', sourceId: id },
    role,
    color: { hex: '#111111' },
    geometry: {
      bounds: { x: 0, y: 0, width: 4, height: 6 },
      areaMm2: 1.4,
      minWidthMm: 4,
      maxWidthMm: 6,
    },
    stitch: {},
    order: 0,
    warnings: [],
  };
}

const HEALTHY_STITCH_PLAN = { fillOps: 4, satinOps: 0, runningOps: 0, skippedReview: 0, warningCount: 0 };
const HEALTHY_COORDS = { stitchCount: 1200, commandCount: 1300, threadChanges: 1, warningCount: 0 };
const HEALTHY_PREVIEW = { exportSucceeded: true, fileBytes: 4096, hasPreviewSvg: true, warningCount: 0 };

describe('buildLogoStageTrace', () => {
  it('reports per-stage counts for a healthy logo-flat run', () => {
    const trace = buildLogoStageTrace({
      inputObjectCount: 4,
      preparedObjects: [
        makeObject('fill', 'n'),
        makeObject('fill', 'i'),
        makeObject('fill', 'c'),
        makeObject('fill', 'e'),
      ],
      wordmarkDetected: true,
      preservedWordmarkLetterCount: 4,
      stitchPlan: HEALTHY_STITCH_PLAN,
      coordinates: HEALTHY_COORDS,
      preview: HEALTHY_PREVIEW,
    });

    expect(trace.family).toBe('logo-flat');
    expect(trace.wordmarkDetected).toBe(true);
    expect(trace.stages.prepare.fillCount).toBe(4);
    expect(trace.stages.prepare.survivingObjectCount).toBe(4);
    expect(trace.stages.prepare.preservedWordmarkLetterCount).toBe(4);
    expect(trace.stages.stitchPlan.fillOps).toBe(4);
    expect(trace.stages.coordinates.stitchCount).toBe(1200);
    expect(trace.stages.preview.exportSucceeded).toBe(true);
    expect(trace.fidelityLossStage).toBe('none');
  });

  it('flags prepare as the fidelity-loss stage when the wordmark collapses to review/ignore', () => {
    const trace = buildLogoStageTrace({
      inputObjectCount: 4,
      preparedObjects: [
        makeObject('review', 'n'),
        makeObject('ignore', 'i'),
        makeObject('ignore', 'c'),
        makeObject('review', 'e'),
      ],
      wordmarkDetected: true,
      preservedWordmarkLetterCount: 0,
      stitchPlan: { fillOps: 0, satinOps: 0, runningOps: 0, skippedReview: 2, warningCount: 1 },
      coordinates: { stitchCount: 0, commandCount: 0, threadChanges: 0, warningCount: 0 },
      preview: { exportSucceeded: true, fileBytes: 64, hasPreviewSvg: true, warningCount: 0 },
    });

    expect(trace.stages.prepare.fillCount).toBe(0);
    expect(trace.stages.prepare.reviewCount).toBe(2);
    expect(trace.stages.prepare.ignoredCount).toBe(2);
    expect(trace.fidelityLossStage).toBe('prepare');
    expect(trace.notes.some((note) => note.includes('collapsed to review/ignore'))).toBe(true);
  });

  it('flags stitch-plan loss when stitchable objects produce no operations', () => {
    const trace = buildLogoStageTrace({
      inputObjectCount: 4,
      preparedObjects: [makeObject('fill', 'n'), makeObject('fill', 'i')],
      wordmarkDetected: true,
      preservedWordmarkLetterCount: 2,
      stitchPlan: { fillOps: 0, satinOps: 0, runningOps: 0, skippedReview: 0, warningCount: 2 },
      coordinates: { stitchCount: 0, commandCount: 0, threadChanges: 0, warningCount: 0 },
      preview: HEALTHY_PREVIEW,
    });

    expect(trace.fidelityLossStage).toBe('stitch-plan');
  });

  it('flags coordinates loss when operations produce no stitches', () => {
    const trace = buildLogoStageTrace({
      inputObjectCount: 4,
      preparedObjects: [makeObject('fill', 'n'), makeObject('fill', 'i')],
      wordmarkDetected: true,
      preservedWordmarkLetterCount: 2,
      stitchPlan: HEALTHY_STITCH_PLAN,
      coordinates: { stitchCount: 0, commandCount: 0, threadChanges: 0, warningCount: 3 },
      preview: HEALTHY_PREVIEW,
    });

    expect(trace.fidelityLossStage).toBe('coordinates');
  });

  it('flags preview loss when export fails despite valid coordinates', () => {
    const trace = buildLogoStageTrace({
      inputObjectCount: 4,
      preparedObjects: [makeObject('fill', 'n'), makeObject('fill', 'i')],
      wordmarkDetected: true,
      preservedWordmarkLetterCount: 2,
      stitchPlan: HEALTHY_STITCH_PLAN,
      coordinates: HEALTHY_COORDS,
      preview: { exportSucceeded: false, fileBytes: 0, hasPreviewSvg: false, warningCount: 1 },
    });

    expect(trace.fidelityLossStage).toBe('preview');
  });
});
