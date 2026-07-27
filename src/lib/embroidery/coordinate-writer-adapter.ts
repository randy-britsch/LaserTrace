import { writeDst } from '@/lib/processing/dst-writer';
import { writeExp } from '@/lib/processing/exp-writer';
import { writeJef } from '@/lib/processing/jef-writer';
import { writePesV6 } from '@/lib/processing/pes-writer';
import { writeVp3 } from '@/lib/processing/vp3-writer';
import type { EncodedPattern, EncodedStitch } from '@/lib/processing/stitch-encoder';
import { COLOR_CHANGE, END, JUMP, STITCH, STOP, TRIM } from '@/lib/processing/stitch';
import type { WriterInput } from './writer-input';

export type DebugEmbroideryFormat = 'dst' | 'pes' | 'jef' | 'vp3' | 'exp';

const MAX_MACHINE_SEGMENT_MM = 12.1;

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

  const stitches: EncodedStitch[] = [];
  let currentX = 0;
  let currentY = 0;

  input.commands.forEach((command, index) => {
    if (!Number.isFinite(command.x) || !Number.isFinite(command.y)) {
      throw new Error(`Writer command at index ${index} has non-finite coordinates.`);
    }

    switch (command.type) {
      case 'stitch':
        appendSegmentedCommand(stitches, currentX, currentY, command.x, command.y, STITCH);
        currentX = command.x;
        currentY = command.y;
        return;
      case 'jump':
        appendSegmentedCommand(stitches, currentX, currentY, command.x, command.y, JUMP);
        currentX = command.x;
        currentY = command.y;
        return;
      case 'trim':
        stitches.push({ x: currentX, y: currentY, cmd: TRIM });
        return;
      case 'color-change':
        stitches.push({ x: currentX, y: currentY, cmd: COLOR_CHANGE });
        return;
      case 'stop':
        stitches.push({ x: currentX, y: currentY, cmd: STOP });
        return;
      case 'end':
        stitches.push({ x: currentX, y: currentY, cmd: END });
        return;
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

function appendSegmentedCommand(
  target: EncodedStitch[],
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  cmd: typeof STITCH | typeof JUMP,
): void {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const distance = Math.hypot(dx, dy);
  const segments = Math.max(1, Math.ceil(distance / MAX_MACHINE_SEGMENT_MM));

  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    target.push({
      x: fromX + dx * t,
      y: fromY + dy * t,
      cmd,
    });
  }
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
        bytes: writePesV6(pattern, {
          designName: 'LaserTrace',
          author: 'LaserTrace',
          category: 'Embroidery',
        }),
        mimeType: 'application/octet-stream',
        extension: 'pes',
      };
    default:
      throw new Error(`Unsupported debug export format: ${format}`);
  }
}
