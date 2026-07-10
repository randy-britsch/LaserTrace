import { toWriterInput } from '@/lib/embroidery/writer-input';
import type { StitchCoordinatePlan } from '@/lib/embroidery/stitch-coordinates';

function makeCoordinatePlan(
  commands: StitchCoordinatePlan['commands'],
): StitchCoordinatePlan {
  return {
    id: 'coords-1',
    units: 'mm',
    widthMm: 100,
    heightMm: 80,
    threadPalette: [
      { id: 'thread-1', colorHex: '#111111', threadName: 'Black', threadCode: 'B01' },
      { id: 'thread-2', colorHex: '#ff0000', threadName: 'Red', threadCode: 'R01' },
    ],
    commands,
    summary: {
      commandCount: commands.length,
      stitchCount: commands.filter((command) => command.type === 'stitch').length,
      jumpCount: commands.filter((command) => command.type === 'jump').length,
      trimCount: commands.filter((command) => command.type === 'trim').length,
      colorChangeCount: commands.filter((command) => command.type === 'color-change').length,
      stopCount: commands.filter((command) => command.type === 'stop').length,
      threadChanges: commands.filter((command) => command.type === 'color-change').length,
    },
    warnings: [],
  };
}

describe('toWriterInput', () => {
  it('maps coordinate commands and appends end command', () => {
    const coordinatePlan = makeCoordinatePlan([
      { type: 'color-change', x: 0, y: 0, colorHex: '#111111' },
      { type: 'jump', x: 0, y: 0 },
      { type: 'stitch', x: 1, y: 1, colorHex: '#111111' },
      { type: 'stitch', x: 2, y: 1, colorHex: '#111111' },
      { type: 'trim', x: 2, y: 1 },
    ]);

    const writerInput = toWriterInput(coordinatePlan);

    expect(writerInput.commands.map((command) => command.type)).toEqual([
      'color-change',
      'jump',
      'stitch',
      'stitch',
      'trim',
      'end',
    ]);
  });

  it('preserves thread palette', () => {
    const coordinatePlan = makeCoordinatePlan([
      { type: 'stitch', x: 0, y: 0, colorHex: '#111111' },
    ]);

    const writerInput = toWriterInput(coordinatePlan);

    expect(writerInput.threads).toEqual([
      { hex: '#111111', name: 'Black', code: 'B01' },
      { hex: '#ff0000', name: 'Red', code: 'R01' },
    ]);
  });

  it('rejects non-finite coordinates', () => {
    const coordinatePlan = makeCoordinatePlan([
      { type: 'stitch', x: Number.POSITIVE_INFINITY, y: 0 },
    ]);

    expect(() => toWriterInput(coordinatePlan)).toThrow('non-finite coordinates');
  });

  it('rejects empty command list', () => {
    const coordinatePlan = makeCoordinatePlan([]);

    expect(() => toWriterInput(coordinatePlan)).toThrow('non-empty array');
  });

  it('returns metadata counts', () => {
    const coordinatePlan = makeCoordinatePlan([
      { type: 'color-change', x: 0, y: 0 },
      { type: 'jump', x: 0, y: 0 },
      { type: 'stitch', x: 1, y: 1 },
      { type: 'trim', x: 1, y: 1 },
    ]);

    const writerInput = toWriterInput(coordinatePlan);

    expect(writerInput.metadata.source).toBe('stitch-coordinate-plan');
    expect(writerInput.metadata.commandCount).toBe(5);
    expect(writerInput.metadata.stitchCount).toBe(1);
    expect(writerInput.metadata.colorChangeCount).toBe(1);
    expect(writerInput.metadata.trimCount).toBe(1);
  });
});
