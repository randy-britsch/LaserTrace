import { renderCoordinatePreviewSvg } from '@/lib/embroidery/generate-coordinates';
import type { StitchCoordinatePlan } from '@/lib/embroidery/stitch-coordinates';

function makeCoordinatePlan(): StitchCoordinatePlan {
  return {
    id: 'coord-line-art',
    units: 'mm',
    widthMm: 100,
    heightMm: 60,
    threadPalette: [{ id: 'thread-1', colorHex: '#111111' }],
    commands: [
      { type: 'stitch', x: 0, y: 0, colorHex: '#111111', sourceOperationId: 'run-1', sourceObjectId: 'obj-1' },
      { type: 'stitch', x: 10, y: 0, colorHex: '#111111', sourceOperationId: 'run-1', sourceObjectId: 'obj-1' },
      { type: 'jump', x: 15, y: 0, colorHex: '#111111', sourceOperationId: 'jump-1', sourceObjectId: 'obj-2:subpath:2' },
      { type: 'stitch', x: 16, y: 1, colorHex: '#3593f9', sourceOperationId: 'run-2', sourceObjectId: 'obj-2:subpath:2' },
      { type: 'stitch', x: 22, y: 1, colorHex: '#3593f9', sourceOperationId: 'run-2', sourceObjectId: 'obj-2:subpath:2' },
      { type: 'trim', x: 30, y: 2, colorHex: '#111111', sourceOperationId: 'trim-1', sourceObjectId: 'obj-3' },
      { type: 'color-change', x: 30, y: 2, colorHex: '#111111', sourceOperationId: 'cc-1', sourceObjectId: 'obj-3' },
    ],
    summary: {
      commandCount: 7,
      stitchCount: 4,
      jumpCount: 1,
      trimCount: 1,
      colorChangeCount: 1,
      stopCount: 0,
      threadChanges: 1,
      lineArt: {
        recoveredRunningObjectCount: 2,
        removedShortFragmentCount: 0,
        mergedFragmentCount: 0,
        runningObjectCountAfterCleanup: 2,
        suppressedTrimCount: 1,
        jumpWithoutTrimCount: 1,
        actualTrimCount: 1,
      },
    },
    warnings: [],
  };
}

describe('coordinate preview line art semantics', () => {
  it('renders stitch paths in their thread colors and hides machine-command overlays by default', () => {
    const svg = renderCoordinatePreviewSvg(makeCoordinatePlan());

    expect(svg).toContain('viewBox="0 0 23 2"');
    expect(svg).toContain('width="23mm" height="2mm"');
    expect(svg).toContain('class="emb-running"');
    expect(svg).toContain('stroke="#111111"');
    expect(svg).toContain('stroke="#3593f9"');
    expect(svg).not.toContain('class="emb-jump emb-jump-line-art"');
    expect(svg).not.toContain('class="emb-trim"');
    expect(svg).not.toContain('class="emb-color-change"');
  });

  it('renders white thread as an off-white display stroke while preserving the thread color', () => {
    const plan = makeCoordinatePlan();
    plan.threadPalette = [{ id: 'thread-1', colorHex: '#ffffff' }];
    plan.commands = [
      { type: 'stitch', x: 0, y: 0, colorHex: '#ffffff', sourceOperationId: 'run-white', sourceObjectId: 'obj-white' },
      { type: 'stitch', x: 10, y: 0, colorHex: '#ffffff', sourceOperationId: 'run-white', sourceObjectId: 'obj-white' },
    ];

    const svg = renderCoordinatePreviewSvg(plan);

    expect(svg).toContain('stroke="#ede8df"');
    expect(svg).toContain('data-thread-color="#ffffff"');
  });

  it('can render the full hoop viewport for diagnostic callers', () => {
    const svg = renderCoordinatePreviewSvg(makeCoordinatePlan(), { cropToStitches: false });

    expect(svg).toContain('width="100mm" height="60mm"');
    expect(svg).toContain('viewBox="0 0 100 60"');
  });

  it('renders semantic jump, trim, and color-change classes when diagnostics are requested', () => {
    const svg = renderCoordinatePreviewSvg(makeCoordinatePlan(), { includeMachineCommands: true });

    expect(svg).toContain('class="emb-jump emb-jump-line-art"');
    expect(svg).toContain('class="emb-trim"');
    expect(svg).toContain('class="emb-color-change"');
  });

  it('can render jumps without trim or color-change markers', () => {
    const svg = renderCoordinatePreviewSvg(makeCoordinatePlan(), { includeJumpCommands: true });

    expect(svg).toContain('class="emb-jump emb-jump-line-art"');
    expect(svg).not.toContain('class="emb-trim"');
    expect(svg).not.toContain('class="emb-color-change"');
  });

  it('renders jumps separately from running stitch paths', () => {
    const svg = renderCoordinatePreviewSvg(makeCoordinatePlan(), { includeMachineCommands: true });

    expect(svg).toContain('data-segment="running-1"');
    expect(svg).toContain('data-segment="running-2"');
    expect(svg).toContain('data-jump="jump-0"');
    expect(svg).not.toContain('M 0 0 L 10 0 L 16 1 L 22 1');
  });
});