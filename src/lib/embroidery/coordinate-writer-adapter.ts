import { writeDst } from '@/lib/processing/dst-writer';
import { writeExp } from '@/lib/processing/exp-writer';
import { writeJef } from '@/lib/processing/jef-writer';
import { writePes } from '@/lib/processing/pes-writer';
import { writeVp3 } from '@/lib/processing/vp3-writer';
import type { EncodedPattern, EncodedStitch } from '@/lib/processing/stitch-encoder';
import { COLOR_CHANGE, END, JUMP, STITCH, STOP, TRIM } from '@/lib/processing/stitch';
import type { WriterInput } from './writer-input';

export type DebugEmbroideryFormat = 'dst' | 'pes' | 'jef' | 'vp3' | 'exp';

export interface DebugWriterResult {
  bytes: Uint8Array;
  mimeType: string;
  extension: DebugEmbroideryFormat;
}

export function writerInputToEncodedPattern(input: WriterInput): EncodedPattern {
  if (input.units !== 'mm') {
    throw new Error('Writer input units must be mm.');
  }

  if (!Array.isArray(input.commands) || input.commands.length === 0) {
    throw new Error('Writer input commands must be a non-empty array.');
  }

  const stitches: EncodedStitch[] = input.commands.map((command, index) => {
    if (!Number.isFinite(command.x) || !Number.isFinite(command.y)) {
      throw new Error(`Writer command at index ${index} has non-finite coordinates.`);
    }

    switch (command.type) {
      case 'stitch':
        return { x: command.x, y: command.y, cmd: STITCH };
      case 'jump':
        return { x: command.x, y: command.y, cmd: JUMP };
      case 'trim':
        return { x: command.x, y: command.y, cmd: TRIM };
      case 'color-change':
        return { x: command.x, y: command.y, cmd: COLOR_CHANGE };
      case 'stop':
        return { x: command.x, y: command.y, cmd: STOP };
      case 'end':
        return { x: command.x, y: command.y, cmd: END };
      default:
        throw new Error(`Unsupported writer command type: ${(command as { type?: string }).type ?? 'unknown'}`);
    }
  });

  const hasEnd = stitches.some((stitch) => stitch.cmd === END);
  if (!hasEnd) {
    const tail = stitches[stitches.length - 1] ?? { x: 0, y: 0, cmd: STITCH };
    stitches.push({ x: tail.x, y: tail.y, cmd: END });
  }

  const colors = input.threads.map((thread) => thread.hex);

  return {
    stitches,
    colors,
    width: input.widthMm,
    height: input.heightMm,
  };
}

export function writeDebugEmbroideryFile(input: WriterInput, format: DebugEmbroideryFormat): DebugWriterResult {
  const pattern = writerInputToEncodedPattern(input);

  switch (format) {
    case 'dst':
      return {
        bytes: writeDst(pattern),
        mimeType: 'application/octet-stream',
        extension: 'dst',
      };
    case 'jef':
      return {
        bytes: writeJef(pattern),
        mimeType: 'application/octet-stream',
        extension: 'jef',
      };
    case 'vp3':
      return {
        bytes: writeVp3(pattern),
        mimeType: 'application/octet-stream',
        extension: 'vp3',
      };
    case 'exp':
      return {
        bytes: writeExp(pattern),
        mimeType: 'application/octet-stream',
        extension: 'exp',
      };
    case 'pes':
      return {
        bytes: writePes(pattern),
        mimeType: 'application/octet-stream',
        extension: 'pes',
      };
    default:
      throw new Error(`Unsupported debug export format: ${format}`);
  }
}
