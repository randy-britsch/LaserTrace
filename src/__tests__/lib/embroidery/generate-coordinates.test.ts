import { generateStitchCoordinates } from '@/lib/embroidery/generate-coordinates';
import type { StitchPlan } from '@/lib/embroidery/stitch-plan';

function basePlan(operations: StitchPlan['operations']): StitchPlan {
  return {
    id: 'plan-x',
    sourceObjectIds: ['a', 'b'],
    widthMm: 120,
    heightMm: 80,
    units: 'mm',
    threadPalette: [
      { id: 'thread-1', colorHex: '#111111' },
      { id: 'thread-2', colorHex: '#ff0000' },
    ],
    operations,
    summary: {
      operationCount: operations.length,
      fillCount: operations.filter((o) => o.type === 'fill').length,
      satinCount: operations.filter((o) => o.type === 'satin').length,
      runningCount: operations.filter((o) => o.type === 'running').length,
      colorChangeCount: operations.filter((o) => o.type === 'color-change').length,
      trimCount: operations.filter((o) => o.type === 'trim').length,
      estimatedStitchCount: operations.reduce((sum, o) => sum + o.estimatedStitches, 0),
      estimatedThreadChanges: operations.filter((o) => o.type === 'color-change').length,
    },
    warnings: [],
  };
}

describe('generate-stitch-coordinates', () => {
  it('maps color-change/trim/stop operations to commands', () => {
    const plan = basePlan([
      {
        id: 'run-1',
        type: 'running',
        objectId: 'a',
        colorHex: '#111111',
        geometry: { points: [{ x: 0, y: 0 }, { x: 10, y: 0 }] },
        stitchSettings: {},
        estimatedStitches: 10,
        warnings: [],
      },
      {
        id: 'cc-1',
        type: 'color-change',
        geometry: {},
        stitchSettings: {},
        estimatedStitches: 0,
        warnings: [],
      },
      {
        id: 'trim-1',
        type: 'trim',
        geometry: {},
        stitchSettings: {},
        estimatedStitches: 0,
        warnings: [],
      },
      {
        id: 'stop-1',
        type: 'stop',
        geometry: {},
        stitchSettings: {},
        estimatedStitches: 0,
        warnings: [],
      },
    ]);

    const coords = generateStitchCoordinates(plan);
    expect(coords.commands.some((c) => c.type === 'color-change')).toBe(true);
    expect(coords.commands.some((c) => c.type === 'trim')).toBe(true);
    expect(coords.commands.some((c) => c.type === 'stop')).toBe(true);
  });

  it('generates running stitch commands from points', () => {
    const plan = basePlan([
      {
        id: 'run-1',
        type: 'running',
        objectId: 'a',
        colorHex: '#111111',
        geometry: { points: [{ x: 0, y: 0 }, { x: 25, y: 0 }] },
        stitchSettings: {},
        estimatedStitches: 10,
        warnings: [],
      },
    ]);

    const coords = generateStitchCoordinates(plan);
    const stitches = coords.commands.filter((c) => c.type === 'stitch');
    expect(stitches.length).toBeGreaterThan(1);
  });

  it('honors jump markers in running operation points', () => {
    const plan = basePlan([
      {
        id: 'run-1',
        type: 'running',
        objectId: 'a',
        colorHex: '#111111',
        geometry: {
          points: [
            { x: 0, y: 0 },
            { x: 2, y: 0 },
            { x: 10, y: 10, jump: true } as { x: number; y: number },
            { x: 12, y: 10 },
          ],
        },
        stitchSettings: {},
        estimatedStitches: 10,
        warnings: [],
      },
    ]);

    const coords = generateStitchCoordinates(plan, { defaultRunningStitchLengthMm: 1 });
    const longConnector = coords.commands.some((command, index, commands) => {
      const previous = commands[index - 1];
      return previous?.type === 'stitch'
        && command.type === 'stitch'
        && Math.hypot(command.x - previous.x, command.y - previous.y) > 5;
    });

    expect(coords.commands.some((command) => command.type === 'jump' && command.x === 10 && command.y === 10)).toBe(true);
    expect(longConnector).toBe(false);
  });

  it('generates approximate fill commands from bounds', () => {
    const plan = basePlan([
      {
        id: 'fill-1',
        type: 'fill',
        objectId: 'a',
        colorHex: '#111111',
        geometry: {
          pathData: 'M 0 0 L 20 0 L 20 10 L 0 10 Z',
          bounds: { x: 0, y: 0, width: 20, height: 10 },
        },
        stitchSettings: {},
        estimatedStitches: 120,
        warnings: [],
      },
    ]);

    const coords = generateStitchCoordinates(plan);
    const stitches = coords.commands.filter((c) => c.type === 'stitch');
    expect(stitches.length).toBeGreaterThan(0);
    expect(coords.warnings.some((w) => w.toLowerCase().includes('fill generated from bounds approximation'))).toBe(true);
  });

  it('generates approximate satin commands from bounds', () => {
    const plan = basePlan([
      {
        id: 'satin-1',
        type: 'satin',
        objectId: 'a',
        colorHex: '#111111',
        geometry: {
          pathData: 'M 0 0 L 30 0 L 30 4 L 0 4 Z',
          bounds: { x: 0, y: 0, width: 30, height: 4 },
        },
        stitchSettings: {},
        estimatedStitches: 120,
        warnings: [],
      },
    ]);

    const coords = generateStitchCoordinates(plan);
    const stitches = coords.commands.filter((c) => c.type === 'stitch');
    expect(stitches.length).toBeGreaterThan(0);
    expect(coords.warnings.some((w) => w.toLowerCase().includes('satin generated from bounds approximation'))).toBe(true);
  });

  it('aggregates summary counts', () => {
    const plan = basePlan([
      {
        id: 'run-1',
        type: 'running',
        objectId: 'a',
        colorHex: '#111111',
        geometry: { points: [{ x: 0, y: 0 }, { x: 10, y: 0 }] },
        stitchSettings: {},
        estimatedStitches: 12,
        warnings: [],
      },
      {
        id: 'jump-1',
        type: 'jump',
        geometry: {},
        stitchSettings: {},
        estimatedStitches: 0,
        warnings: [],
      },
      {
        id: 'trim-1',
        type: 'trim',
        geometry: {},
        stitchSettings: {},
        estimatedStitches: 0,
        warnings: [],
      },
      {
        id: 'cc-1',
        type: 'color-change',
        geometry: {},
        stitchSettings: {},
        estimatedStitches: 0,
        warnings: [],
      },
    ]);

    const coords = generateStitchCoordinates(plan);
    expect(coords.summary.commandCount).toBe(coords.commands.length);
    expect(coords.summary.stitchCount).toBeGreaterThan(0);
    expect(coords.summary.jumpCount).toBe(1);
    expect(coords.summary.trimCount).toBe(1);
    expect(coords.summary.colorChangeCount).toBe(1);
  });
});
