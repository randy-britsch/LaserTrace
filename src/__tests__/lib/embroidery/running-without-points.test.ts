import { generateStitchCoordinates } from '@/lib/embroidery/generate-coordinates';
import type { StitchPlan } from '@/lib/embroidery/stitch-plan';

test('a running path without needle points never sews across its bounds', () => {
  const plan: StitchPlan = {
    id: 'missing-points',
    sourceObjectIds: ['outline'],
    widthMm: 100,
    heightMm: 100,
    units: 'mm',
    threadPalette: [{ id: 'thread-1', colorHex: '#6b3544' }],
    operations: [{
      id: 'run-without-points',
      type: 'running',
      objectId: 'outline',
      colorHex: '#6b3544',
      geometry: {
        pathData: 'M 0 0 L 40 0 L 40 20 L 0 20 Z',
        bounds: { x: 0, y: 0, width: 40, height: 20 },
      },
      stitchSettings: {},
      estimatedStitches: 20,
      warnings: [],
    }],
    summary: {
      operationCount: 1,
      fillCount: 0,
      satinCount: 0,
      runningCount: 1,
      colorChangeCount: 0,
      trimCount: 0,
      estimatedStitchCount: 20,
      estimatedThreadChanges: 0,
    },
    warnings: [],
  };

  const coordinates = generateStitchCoordinates(plan);
  expect(coordinates.commands.filter((command) => command.type === 'stitch')).toHaveLength(0);
  expect(coordinates.warnings).toEqual(expect.arrayContaining([
    expect.stringContaining('running path skipped because it has no needle points'),
  ]));
});
