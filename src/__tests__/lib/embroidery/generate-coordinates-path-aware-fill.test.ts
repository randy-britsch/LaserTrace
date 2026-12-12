import { generateStitchCoordinates } from '@/lib/embroidery/generate-coordinates';
import { writeDebugEmbroideryFile } from '@/lib/embroidery/coordinate-writer-adapter';
import { toWriterInput } from '@/lib/embroidery/writer-input';
import { readPes } from '@/lib/processing/embroidery-reader';
import { TRIM } from '@/lib/processing/stitch';
import type { StitchPlan } from '@/lib/embroidery/stitch-plan';

function planWithFill(bounds = { x: 10, y: 5, width: 20, height: 10 }, pathData = 'M 0 0 L 20 0 L 20 10 L 0 10 Z'): StitchPlan {
  return {
    id: 'plan-fill-path-aware',
    sourceObjectIds: ['obj-1'],
    widthMm: 120,
    heightMm: 80,
    units: 'mm',
    threadPalette: [{ id: 'thread-1', colorHex: '#111111' }],
    operations: [
      {
        id: 'fill-1',
        type: 'fill',
        objectId: 'obj-1',
        colorHex: '#111111',
        geometry: {
          pathData,
          bounds,
        },
        stitchSettings: {},
        estimatedStitches: 100,
        warnings: [],
      },
    ],
    summary: {
      operationCount: 1,
      fillCount: 1,
      satinCount: 0,
      runningCount: 0,
      colorChangeCount: 0,
      trimCount: 0,
      estimatedStitchCount: 100,
      estimatedThreadChanges: 0,
    },
    warnings: [],
  };
}

function stitchExtent(commands: ReturnType<typeof generateStitchCoordinates>['commands']) {
  const stitches = commands.filter((command) => command.type === 'stitch');
  const xs = stitches.map((command) => command.x);
  const ys = stitches.map((command) => command.y);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
}

describe('generate-stitch-coordinates path-aware fill option', () => {
  it('insets component fills in a monochrome logo plan so fine gaps stay open', () => {
    const plan = planWithFill({ x: 10, y: 5, width: 20, height: 10 });
    plan.operations.push({
      ...plan.operations[0],
      id: 'fill-2',
      objectId: 'obj-2',
      geometry: {
        pathData: 'M 0 0 L 20 0 L 20 10 L 0 10 Z',
        bounds: { x: 50, y: 5, width: 20, height: 10 },
      },
    });

    const coords = generateStitchCoordinates(plan, {
      logoFlatFill: true,
      pathAwareFill: true,
      defaultFillSpacingMm: 2,
      defaultFillAngleDeg: 0,
      fillEdgeMarginMm: 0,
      maxFillStitchLengthMm: 3,
    });
    const bounds = stitchExtent(coords.commands);

    expect(bounds.minX).toBeGreaterThan(10);
    expect(bounds.maxX).toBeLessThan(70);
  });

  it('adds clipped perpendicular underlay before the tatami top fill', () => {
    const plan = planWithFill(
      { x: 0, y: 0, width: 30, height: 20 },
      'M 0 0 L 30 0 L 30 20 L 0 20 Z',
    );
    const options = {
      pathAwareFill: true,
      defaultFillSpacingMm: 1,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 3,
      fillEdgeMarginMm: 0,
    };
    const tatami = generateStitchCoordinates(plan, { ...options, fillMethod: 'tatami' });
    const withUnderlay = generateStitchCoordinates(plan, { ...options, fillMethod: 'tatami_underlay' });
    const bounds = stitchExtent(withUnderlay.commands);

    expect(withUnderlay.summary.stitchCount).toBeGreaterThan(tatami.summary.stitchCount);
    expect(bounds.minX).toBeGreaterThanOrEqual(0);
    expect(bounds.maxX).toBeLessThanOrEqual(30);
    expect(bounds.minY).toBeGreaterThanOrEqual(0);
    expect(bounds.maxY).toBeLessThanOrEqual(20);
    expect(withUnderlay.warnings.some((warning) => warning.includes('underlay skipped'))).toBe(false);
  });

  it('keeps a compound logo counter open with perpendicular underlay', () => {
    const plan = planWithFill(
      { x: 0, y: 0, width: 30, height: 30 },
      'M 0 0 L 30 0 L 30 30 L 0 30 Z M 10 10 L 20 10 L 20 20 L 10 20 Z',
    );
    const coords = generateStitchCoordinates(plan, {
      logoFlatFill: true,
      pathAwareFill: true,
      fillMethod: 'tatami_underlay',
      defaultFillSpacingMm: 1,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 3,
      fillEdgeMarginMm: 0,
    });

    expect(coords.summary.stitchCount).toBeGreaterThan(0);
    expect(coords.commands.filter((command) => command.type === 'stitch'
      && command.x > 10.5 && command.x < 19.5
      && command.y > 10.5 && command.y < 19.5)).toHaveLength(0);
    expect(coords.warnings.some((warning) => warning.includes('underlay skipped'))).toBe(true);
  });

  it.each([80, 160, 240])('keeps same-color logo regions on one fill treatment at %i mm when one region has an open counter', (designSize) => {
    const compoundWidth = designSize * 0.85;
    const compoundHeight = designSize * 0.55;
    const smallWidth = designSize * 0.25;
    const smallHeight = designSize * 0.2;
    const plan = planWithFill(
      { x: designSize * 0.05, y: designSize * 0.05, width: compoundWidth, height: compoundHeight },
      `M 0 0 L ${compoundWidth} 0 L ${compoundWidth} ${compoundHeight} L 0 ${compoundHeight} Z M ${compoundWidth * 0.3} ${compoundHeight * 0.25} L ${compoundWidth * 0.7} ${compoundHeight * 0.25} L ${compoundWidth * 0.7} ${compoundHeight * 0.75} L ${compoundWidth * 0.3} ${compoundHeight * 0.75} Z`,
    );
    plan.widthMm = designSize;
    plan.heightMm = designSize;
    plan.operations.push({
      ...plan.operations[0],
      id: 'fill-solid-2',
      objectId: 'obj-2',
      stitchSettings: { density: 0.25, angleDeg: 90 },
      geometry: {
        pathData: `M 0 0 L ${smallWidth} 0 L ${smallWidth} ${smallHeight} L 0 ${smallHeight} Z`,
        bounds: { x: designSize * 0.05, y: designSize * 0.72, width: smallWidth, height: smallHeight },
      },
    });
    plan.operations.push({
      ...plan.operations[1],
      id: 'fill-solid-3',
      objectId: 'obj-3',
      stitchSettings: { density: 0.9, angleDeg: 135 },
      geometry: {
        pathData: `M 0 0 L ${smallWidth} 0 L ${smallWidth} ${smallHeight} L 0 ${smallHeight} Z`,
        bounds: { x: designSize * 0.35, y: designSize * 0.72, width: smallWidth, height: smallHeight },
      },
    });
    const options = {
      logoFlatFill: true,
      pathAwareFill: true,
      defaultFillSpacingMm: 0.4,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 4,
      fillEdgeMarginMm: 0,
      minFillSpacingMm: 0.25,
    };
    const withUnderlay = generateStitchCoordinates(plan, { ...options, fillMethod: 'tatami_underlay' });
    const operationStitches = (commands: typeof withUnderlay.commands, operationId: string) => commands.filter((command) => (
      command.type === 'stitch' && command.sourceOperationId === operationId
    )).length;
    const operationDirection = (commands: typeof withUnderlay.commands, operationId: string) => {
      const stitches = commands.filter((command) => command.type === 'stitch' && command.sourceOperationId === operationId).slice(0, 12);
      const xs = stitches.map((command) => command.x);
      const ys = stitches.map((command) => command.y);
      return Math.max(...xs) - Math.min(...xs) > Math.max(...ys) - Math.min(...ys) ? 'horizontal' : 'vertical';
    };

    expect(operationStitches(withUnderlay.commands, 'fill-solid-2'))
      .toBe(operationStitches(withUnderlay.commands, 'fill-solid-3'));
    expect(operationDirection(withUnderlay.commands, 'fill-solid-2'))
      .toBe(operationDirection(withUnderlay.commands, 'fill-solid-3'));
    expect(withUnderlay.warnings.some((warning) => warning.includes('fill spacing unified'))).toBe(designSize >= 160);
    expect(withUnderlay.warnings.some((warning) => warning.includes('same-color logo regions'))).toBe(true);
  });

  it('keeps default behavior unchanged when pathAwareFill is omitted/false', () => {
    const plan = planWithFill();
    const omitted = generateStitchCoordinates(plan);
    const explicitFalse = generateStitchCoordinates(plan, { pathAwareFill: false });

    expect(omitted.commands).toEqual(explicitFalse.commands);
    expect(omitted.summary).toEqual(explicitFalse.summary);
    expect(omitted.warnings).toEqual(explicitFalse.warnings);
  });

  it('fills a full-frame dark logo base after logo object preparation approves it', () => {
    const plan = planWithFill(
      { x: 0, y: 0, width: 100, height: 100 },
      'M 0 0 L 100 0 L 100 100 L 0 100 Z',
    );
    plan.widthMm = 100;
    plan.heightMm = 100;
    plan.operations[0].colorHex = '#062539';
    plan.threadPalette[0].colorHex = '#062539';

    const coords = generateStitchCoordinates(plan, {
      logoFlatFill: true,
      pathAwareFill: true,
      maxEstimatedFillStitchesPerObject: 25000,
      maxEstimatedFillStitchesTotal: 50000,
    });

    expect(coords.commands.some((command) => command.type === 'stitch')).toBe(true);
    expect(coords.warnings.some((warning) => warning.includes('fill generation skipped by safety review'))).toBe(false);
  });

  it('uses clipped path-aware fill when enabled for rectangle path data', () => {
    const coords = generateStitchCoordinates(planWithFill(), {
      pathAwareFill: true,
      defaultFillSpacingMm: 2,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
    });

    expect(coords.commands.some((command) => command.type === 'stitch')).toBe(true);
    expect(coords.warnings.some((warning) => warning.includes('fill generated from bounds approximation'))).toBe(false);
  });

  it('connects adjacent path-aware fill rows without travel jumps', () => {
    const coords = generateStitchCoordinates(planWithFill(), {
      pathAwareFill: true,
      defaultFillSpacingMm: 2,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
    });

    expect(coords.commands.filter((command) => command.type === 'jump')).toHaveLength(0);
  });

  it('routes concave single-ring fills without repeated travel jumps', () => {
    const coords = generateStitchCoordinates(
      planWithFill(
        { x: 0, y: 0, width: 30, height: 30 },
        'M 0 0 L 30 0 L 30 10 L 20 10 L 20 30 L 10 30 L 10 10 L 0 10 Z',
      ),
      {
        pathAwareFill: true,
        defaultFillSpacingMm: 2,
        defaultFillAngleDeg: 0,
        maxFillStitchLengthMm: 2,
        fillEdgeMarginMm: 0,
      },
    );

    expect(coords.commands.filter((command) => command.type === 'jump')).toHaveLength(0);
  });

  it('fills a compound base solid when a later color owns its inner region', () => {
    const plan = planWithFill(
      { x: 0, y: 0, width: 100, height: 100 },
      'M 0 0 L 100 0 L 100 100 L 0 100 Z M 30 30 L 70 30 L 70 70 L 30 70 Z',
    );
    plan.widthMm = 100;
    plan.heightMm = 100;
    plan.operations[0].colorHex = '#003da5';
    plan.operations.push({
      ...plan.operations[0],
      id: 'fill-overlay',
      objectId: 'obj-overlay',
      colorHex: '#ffffff',
      geometry: {
        pathData: 'M 30 30 L 70 30 L 70 70 L 30 70 Z',
        bounds: { x: 30, y: 30, width: 40, height: 40 },
      },
    });

    const coords = generateStitchCoordinates(plan, {
      logoFlatFill: true,
      pathAwareFill: true,
      defaultFillSpacingMm: 2,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
    });

    const blueStitchesInOverlay = coords.commands.filter((command) => command.type === 'stitch'
      && command.colorHex === '#003da5'
      && command.x > 30 && command.x < 70
      && command.y > 30 && command.y < 70);
    expect(blueStitchesInOverlay.length).toBeGreaterThan(0);
  });

  it('preserves compact light logo detail outlines after path-aware fill', () => {
    const plan = planWithFill(
      { x: 0, y: 0, width: 6, height: 2 },
      'M 0 0 L 6 0 L 4 2 L 0 2 Z',
    );
    plan.operations[0].colorHex = '#ffffff';
    plan.threadPalette[0].colorHex = '#ffffff';

    const coords = generateStitchCoordinates(plan, {
      pathAwareFill: true,
      logoFlatFill: true,
      defaultFillSpacingMm: 1,
      defaultFillAngleDeg: 0,
      maxFillStitchLengthMm: 1,
      fillEdgeMarginMm: 0,
    });

    expect(coords.warnings.some((warning) => warning.includes('Preserved 1 logo outline ring'))).toBe(true);
  });

  it('uses jumps between disconnected path-aware fill segments instead of stitching across whitespace', () => {
    const coords = generateStitchCoordinates(
      planWithFill(
        { x: 0, y: 0, width: 30, height: 10 },
        'M 0 0 L 10 0 L 10 10 L 0 10 Z M 20 0 L 30 0 L 30 10 L 20 10 Z',
      ),
      {
        pathAwareFill: true,
        logoFlatFill: true,
        defaultFillSpacingMm: 5,
        defaultFillAngleDeg: 45,
        maxFillStitchLengthMm: 20,
        fillEdgeMarginMm: 0,
      },
    );

    const jumps = coords.commands.filter((command) => command.type === 'jump');
    const disconnectedJumpFollowedByStitch = coords.commands.findIndex((command, index, commands) => {
      const previous = commands[index - 1];
      if (previous?.type !== 'jump' || command.type !== 'stitch') return false;
      return Math.hypot(command.x - previous.x, command.y - previous.y) < 0.001;
    });

    expect(jumps.length).toBeGreaterThan(1);
    expect(disconnectedJumpFollowedByStitch).toBeGreaterThan(-1);
  });

  it('trims a long travel inside one logo fill before sewing the next island', () => {
    const coords = generateStitchCoordinates(
      planWithFill(
        { x: 0, y: 0, width: 50, height: 10 },
        'M 0 0 L 10 0 L 10 10 L 0 10 Z M 40 0 L 50 0 L 50 10 L 40 10 Z',
      ),
      {
        pathAwareFill: true,
        logoFlatFill: true,
        defaultFillSpacingMm: 1,
        defaultFillAngleDeg: 0,
        maxFillStitchLengthMm: 3,
        fillEdgeMarginMm: 0,
      },
    );
    const commands = coords.commands;
    const crossIslandJump = commands.findIndex((command, index) => command.type === 'jump'
      && commands[index - 1]?.type === 'trim'
      && command.x >= 40);

    expect(crossIslandJump).toBeGreaterThan(-1);
    expect(commands.slice(crossIslandJump + 1).some((command) => command.type === 'stitch' && command.x >= 40)).toBe(true);
    const pes = writeDebugEmbroideryFile(toWriterInput(coords), 'pes');
    const readback = readPes(pes.bytes);
    expect(readback.blocks[0].stitches.some((stitch) => stitch.cmd === TRIM)).toBe(true);
  });

  it('omits a distant fill speck that collapses to one machine needle position', () => {
    const coords = generateStitchCoordinates(
      planWithFill(
        { x: 0, y: 0, width: 40.04, height: 10 },
        'M 0 0 L 10 0 L 10 10 L 0 10 Z M 40 0 L 40.04 0 L 40.04 0.04 L 40 0.04 Z',
      ),
      {
        pathAwareFill: true,
        logoFlatFill: true,
        defaultFillSpacingMm: 1,
        maxFillStitchLengthMm: 3,
      },
    );

    expect(coords.commands.some((command) => command.x >= 40)).toBe(false);
    expect(coords.summary.stitchCount).toBeGreaterThan(0);
  });

  it('leaves small logo-flat cutout subpaths unstitched', () => {
    const coords = generateStitchCoordinates(
      planWithFill(
        { x: 0, y: 0, width: 20, height: 20 },
        'M 0 0 L 20 0 L 20 20 L 0 20 Z M 9 5 L 11 5 L 11 15 L 9 15 Z',
      ),
      {
        pathAwareFill: true,
        logoFlatFill: true,
        defaultFillSpacingMm: 1,
        defaultFillAngleDeg: 0,
        maxFillStitchLengthMm: 1,
        fillEdgeMarginMm: 0,
      },
    );

    const stitches = coords.commands.filter((command) => command.type === 'stitch');
    const stitchesInCutout = stitches.filter((stitch) => stitch.x > 9 && stitch.x < 11 && stitch.y > 5 && stitch.y < 15);
    const stitchesLeftOfCutout = stitches.filter((stitch) => stitch.x < 8 && stitch.y > 5 && stitch.y < 15);
    const stitchesRightOfCutout = stitches.filter((stitch) => stitch.x > 12 && stitch.y > 5 && stitch.y < 15);

    expect(stitchesLeftOfCutout.length).toBeGreaterThan(0);
    expect(stitchesRightOfCutout.length).toBeGreaterThan(0);
    expect(stitchesInCutout).toHaveLength(0);
  });

  it('does not independently micro-fill small letterforms that own even-odd counters', () => {
    const coords = generateStitchCoordinates(
      planWithFill(
        { x: 0, y: 0, width: 20, height: 20 },
        'M 0 0 L 10 0 L 10 20 L 0 20 Z M 16 6 L 20 6 L 20 10 L 16 10 Z M 17 7 L 19 7 L 19 9 L 17 9 Z',
      ),
      {
        pathAwareFill: true,
        logoFlatFill: true,
        defaultFillSpacingMm: 1,
        defaultFillAngleDeg: 0,
        maxFillStitchLengthMm: 1,
        fillEdgeMarginMm: 0,
      },
    );

    const stitches = coords.commands.filter((command) => command.type === 'stitch');
    const stitchesInsideCounter = stitches.filter((stitch) => stitch.x > 17.1 && stitch.x < 18.9 && stitch.y > 7.1 && stitch.y < 8.9);
    const stitchesOnCounterOutline = stitches.filter((stitch) => (
      stitch.x >= 17 && stitch.x <= 19 && stitch.y >= 7 && stitch.y <= 9
      && (Math.abs(stitch.x - 17) < 0.1 || Math.abs(stitch.x - 19) < 0.1
        || Math.abs(stitch.y - 7) < 0.1 || Math.abs(stitch.y - 9) < 0.1)
    ));
    const stitchesInParent = stitches.filter((stitch) => stitch.x >= 16 && stitch.x <= 20 && stitch.y >= 6 && stitch.y <= 10);

    expect(stitchesInParent.length).toBeGreaterThan(0);
    expect(stitchesInsideCounter).toHaveLength(0);
    expect(stitchesOnCounterOutline.length).toBeGreaterThan(0);
  });

  it('jumps across a visible gap between adjacent letter spans instead of stitching through it', () => {
    const coords = generateStitchCoordinates(
      planWithFill(
        { x: 0, y: 0, width: 20, height: 10 },
        'M 0 0 L 7 0 L 7 10 L 0 10 Z M 11 0 L 18 0 L 18 10 L 11 10 Z',
      ),
      {
        pathAwareFill: true,
        logoFlatFill: true,
        defaultFillSpacingMm: 0.8,
        defaultFillAngleDeg: 0,
        maxFillStitchLengthMm: 1,
        fillEdgeMarginMm: 0,
      },
    );

    const stitches = coords.commands.filter((command) => command.type === 'stitch');
    const gapStitches = stitches.filter((stitch) => stitch.x > 8 && stitch.x < 10 && stitch.y >= 0 && stitch.y <= 10);
    const jumpCount = coords.commands.filter((command) => command.type === 'jump').length;

    expect(gapStitches).toHaveLength(0);
    expect(jumpCount).toBeGreaterThan(0);
  });

  it('fits logo-flat source path coordinates into millimeter operation bounds', () => {
    const coords = generateStitchCoordinates(
      planWithFill(
        { x: 10, y: 5, width: 20, height: 10 },
        'M 100 200 L 300 200 L 300 400 L 100 400 Z',
      ),
      {
        pathAwareFill: true,
        logoFlatFill: true,
        defaultFillSpacingMm: 2,
        defaultFillAngleDeg: 0,
        maxFillStitchLengthMm: 2,
        fillEdgeMarginMm: 0,
      },
    );

    const extent = stitchExtent(coords.commands);
    expect(extent.minX).toBeGreaterThanOrEqual(10);
    expect(extent.maxX).toBeLessThanOrEqual(30);
    expect(extent.minY).toBeGreaterThanOrEqual(5);
    expect(extent.maxY).toBeLessThanOrEqual(15);
    expect(extent.width).toBeGreaterThan(19);
    expect(extent.height).toBeGreaterThan(7.5);
    expect(
      coords.warnings.some((warning) => warning.includes('fill generated from bounds approximation')),
    ).toBe(false);
  });

  it('leaves non-logo path-aware coordinate-space behavior unchanged', () => {
    const coords = generateStitchCoordinates(
      planWithFill(
        { x: 10, y: 5, width: 20, height: 10 },
        'M 100 200 L 300 200 L 300 400 L 100 400 Z',
      ),
      {
        pathAwareFill: true,
        logoFlatFill: false,
        defaultFillSpacingMm: 50,
        defaultFillAngleDeg: 0,
        maxFillStitchLengthMm: 100,
        fillEdgeMarginMm: 0,
        maxCoordinateCommands: 1000,
      },
    );

    const extent = stitchExtent(coords.commands);
    expect(extent.minX).toBe(100);
    expect(extent.maxX).toBe(300);
    expect(extent.minY).toBe(200);
    expect(extent.maxY).toBe(350);
    expect(extent.height).toBeGreaterThan(140);
  });

  it('falls back with warning when path data is unsupported', () => {
    const coords = generateStitchCoordinates(
      planWithFill({ x: 0, y: 0, width: 20, height: 10 }, 'M 0 0 R 10 10 20 0 Z'),
      {
        pathAwareFill: true,
        fillEdgeMarginMm: 0,
      },
    );

    expect(coords.warnings.some((warning) => warning.includes('Unknown path command'))).toBe(true);
    expect(coords.warnings.some((warning) => warning.includes('used bounds-based fill fallback'))).toBe(true);
    expect(coords.warnings.some((warning) => warning.includes('fill generated from bounds approximation'))).toBe(true);
  });

  it('supports non-zero angle path-aware fill without angle fallback warning', () => {
    const plan = planWithFill();
    plan.operations[0].stitchSettings = { angleDeg: 90 };

    const coords = generateStitchCoordinates(plan, {
      pathAwareFill: true,
      fillEdgeMarginMm: 0,
    });

    expect(coords.commands.some((command) => command.type === 'stitch')).toBe(true);
    expect(coords.warnings.some((warning) => warning.includes('supports 0-degree fill only'))).toBe(false);
  });

  it('does not add an automatic crossfill pass to compact logo artwork', () => {
    const plan = planWithFill(
      { x: 20, y: 20, width: 60, height: 20 },
      'M 20 20 L 80 20 L 80 40 L 20 40 Z',
    );
    plan.operations[0].stitchSettings = { density: 0.9 };
    plan.operations[0].colorHex = '#0a55a3';
    plan.threadPalette[0].colorHex = '#0a55a3';

    const coords = generateStitchCoordinates(plan, {
      pathAwareFill: true,
      logoFlatFill: true,
      defaultFillSpacingMm: 4,
      defaultFillAngleDeg: 45,
      maxFillStitchLengthMm: 8,
      fillEdgeMarginMm: 0,
      minFillSpacingMm: 0.55,
    });

    expect(coords.commands.length).toBeGreaterThan(450);
    expect(coords.commands.length).toBeLessThan(550);
    expect(coords.commands.filter((command) => command.type === 'stitch').length)
      .toBeGreaterThan(450);
  });

  it('adds geometry-scaled contour passes for large thin logo border strokes', () => {
    const outer = Array.from({ length: 48 }, (_, index) => {
      const angle = (Math.PI * 2 * index) / 48;
      return { x: 50 + Math.cos(angle) * 25, y: 50 + Math.sin(angle) * 25 };
    });
    const inner = Array.from({ length: 48 }, (_, index) => {
      const angle = (Math.PI * 2 * (47 - index)) / 48;
      return { x: 50 + Math.cos(angle) * 24, y: 50 + Math.sin(angle) * 24 };
    });
    const pathData = [...outer, ...inner]
      .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(3)} ${point.y.toFixed(3)}`)
      .join(' ') + ' Z';
    const plan = planWithFill({ x: 25, y: 25, width: 50, height: 50 }, pathData);
    plan.operations[0].stitchSettings = { density: 0.9 };

    const coords = generateStitchCoordinates(plan, {
      pathAwareFill: true,
      logoFlatFill: true,
      defaultFillSpacingMm: 1.2,
      defaultFillAngleDeg: 45,
      maxFillStitchLengthMm: 2,
      fillEdgeMarginMm: 0,
      minFillSpacingMm: 0.6,
    });

    expect(coords.warnings.some((warning) => warning.includes('Preserved 1 large thin logo stroke contour pass.'))).toBe(true);
  });

  it('keeps fill/satin/running behavior unaffected when option is disabled', () => {
    const plan: StitchPlan = {
      id: 'plan-mixed-path-aware',
      sourceObjectIds: ['f', 's', 'r'],
      widthMm: 120,
      heightMm: 80,
      units: 'mm',
      threadPalette: [{ id: 'thread-1', colorHex: '#111111' }],
      operations: [
        {
          id: 'fill-1',
          type: 'fill',
          objectId: 'f',
          colorHex: '#111111',
          geometry: {
            pathData: 'M 0 0 L 30 0 L 30 10 L 0 10 Z',
            bounds: { x: 0, y: 0, width: 30, height: 10 },
          },
          stitchSettings: {},
          estimatedStitches: 120,
          warnings: [],
        },
        {
          id: 'sat-1',
          type: 'satin',
          objectId: 's',
          colorHex: '#111111',
          geometry: {
            pathData: 'M 0 20 L 30 20 L 30 24 L 0 24 Z',
            bounds: { x: 0, y: 20, width: 30, height: 4 },
          },
          stitchSettings: {},
          estimatedStitches: 100,
          warnings: [],
        },
        {
          id: 'run-1',
          type: 'running',
          objectId: 'r',
          colorHex: '#111111',
          geometry: {
            points: [{ x: 0, y: 40 }, { x: 30, y: 40 }],
          },
          stitchSettings: {},
          estimatedStitches: 30,
          warnings: [],
        },
      ],
      summary: {
        operationCount: 3,
        fillCount: 1,
        satinCount: 1,
        runningCount: 1,
        colorChangeCount: 0,
        trimCount: 0,
        estimatedStitchCount: 250,
        estimatedThreadChanges: 0,
      },
      warnings: [],
    };

    const coords = generateStitchCoordinates(plan, { pathAwareFill: false });
    expect(coords.warnings.some((warning) => warning.includes('fill generated from bounds approximation'))).toBe(true);
    expect(coords.warnings.some((warning) => warning.includes('satin bounds approximation skipped'))).toBe(true);
    expect(coords.commands.some((command) => command.sourceOperationId === 'run-1' && command.type === 'stitch')).toBe(true);
  });
});
