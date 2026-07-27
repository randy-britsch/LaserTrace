import {
  writeDebugEmbroideryFile,
  writerInputToEncodedPattern,
} from '@/lib/embroidery/coordinate-writer-adapter';
import { readPes } from '@/lib/processing/embroidery-reader';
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

  it('splits long stitch and jump commands into machine-safe segments', () => {
    const input = makeWriterInput([
      { type: 'jump', x: 50, y: 0 },
      { type: 'stitch', x: 50, y: 50 },
      { type: 'end', x: 50, y: 50 },
    ]);

    const encoded = writerInputToEncodedPattern(input);

    expect(encoded.stitches.filter((stitch) => stitch.cmd === 1)).toHaveLength(5);
    expect(encoded.stitches.filter((stitch) => stitch.cmd === 0)).toHaveLength(5);
    expect(encoded.stitches[encoded.stitches.length - 1]).toMatchObject({ x: 50, y: 50, cmd: 5 });
  });

  it('keeps non-movement commands at the current needle position', () => {
    const input = makeWriterInput([
      { type: 'stitch', x: 10, y: 10 },
      { type: 'trim', x: 90, y: 90 },
      { type: 'color-change', x: 90, y: 90 },
      { type: 'stitch', x: 12, y: 10 },
      { type: 'end', x: 12, y: 10 },
    ]);

    const encoded = writerInputToEncodedPattern(input);

    expect(encoded.stitches.find((stitch) => stitch.cmd === 2)).toMatchObject({ x: 10, y: 10 });
    expect(encoded.stitches.find((stitch) => stitch.cmd === 3)).toMatchObject({ x: 10, y: 10 });
    expect(encoded.stitches[encoded.stitches.length - 2]).toMatchObject({ x: 12, y: 10, cmd: 0 });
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

  it('writes PES with v6 RGB thread metadata for color-preserving readers', () => {
    const input = makeWriterInput([
      { type: 'stitch', x: 0, y: 0 },
      { type: 'stitch', x: 1, y: 1 },
      { type: 'color-change', x: 1, y: 1 },
      { type: 'stitch', x: 2, y: 2 },
      { type: 'end', x: 2, y: 2 },
    ]);

    const result = writeDebugEmbroideryFile(input, 'pes');
    const signature = String.fromCharCode(...result.bytes.slice(0, 8));
    const readback = readPes(result.bytes);

    expect(signature).toBe('#PES0060');
    expect(readback.blocks.map((block) => block.color)).toEqual(['#111111', '#ff0000']);
  });
});
