import {
  writeDebugEmbroideryFile,
  writerInputToEncodedPattern,
} from '@/lib/embroidery/coordinate-writer-adapter';
import type { WriterInput } from '@/lib/embroidery/writer-input';

function makeWriterInput(commands: WriterInput['commands']): WriterInput {
  return {
    units: 'mm',
    widthMm: 100,
    heightMm: 80,
    threads: [
      { hex: '#111111', name: 'Black', code: 'B01' },
      { hex: '#ff0000', name: 'Red', code: 'R01' },
    ],
    commands,
    metadata: {
      source: 'stitch-coordinate-plan',
      generatedAt: '2026-01-01T00:00:00.000Z',
      commandCount: commands.length,
      stitchCount: commands.filter((command) => command.type === 'stitch').length,
      colorChangeCount: commands.filter((command) => command.type === 'color-change').length,
      trimCount: commands.filter((command) => command.type === 'trim').length,
    },
    warnings: [],
  };
}

describe('coordinate-writer-adapter', () => {
  it('maps writer commands to encoded pattern', () => {
    const input = makeWriterInput([
      { type: 'color-change', x: 0, y: 0 },
      { type: 'jump', x: 0, y: 0 },
      { type: 'stitch', x: 1, y: 1 },
      { type: 'trim', x: 1, y: 1 },
      { type: 'end', x: 1, y: 1 },
    ]);

    const encoded = writerInputToEncodedPattern(input);

    expect(encoded.stitches.length).toBe(5);
    expect(encoded.colors).toEqual(['#111111', '#ff0000']);
  });

  it('appends end command if missing', () => {
    const input = makeWriterInput([
      { type: 'stitch', x: 1, y: 1 },
    ]);

    const encoded = writerInputToEncodedPattern(input);
    expect(encoded.stitches[encoded.stitches.length - 1].cmd).toBe(5);
  });

  it('rejects non-finite coordinates', () => {
    const input = makeWriterInput([
      { type: 'stitch', x: Number.NaN, y: 1 },
      { type: 'end', x: 0, y: 0 },
    ]);

    expect(() => writerInputToEncodedPattern(input)).toThrow('non-finite coordinates');
  });

  it('rejects empty command list', () => {
    const input = makeWriterInput([]);
    expect(() => writerInputToEncodedPattern(input)).toThrow('non-empty array');
  });

  it('writes at least one machine format payload', () => {
    const input = makeWriterInput([
      { type: 'jump', x: 0, y: 0 },
      { type: 'stitch', x: 1, y: 1 },
      { type: 'end', x: 1, y: 1 },
    ]);

    const result = writeDebugEmbroideryFile(input, 'dst');

    expect(result.extension).toBe('dst');
    expect(result.mimeType).toBe('application/octet-stream');
    expect(result.bytes.length).toBeGreaterThan(0);
  });
});
