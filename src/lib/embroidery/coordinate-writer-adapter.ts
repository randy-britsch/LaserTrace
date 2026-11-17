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
const TRIM_TRAVEL_DISTANCE_MM = 3;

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
  let previousSourceOperationId: string | undefined;

  input.commands.forEach((command, index) => {
    if (!Number.isFinite(command.x) || !Number.isFinite(command.y)) {
      throw new Error(`Writer command at index ${index} has non-finite coordinates.`);
    }

    switch (command.type) {
      case 'stitch':
        appendSegmentedCommand(stitches, currentX, currentY, command.x, command.y, STITCH);
        currentX = command.x;
        currentY = command.y;
        previousSourceOperationId = command.sourceOperationId;
        return;
      case 'jump':
        const travelDistance = Math.hypot(command.x - currentX, command.y - currentY);
        const previousCommand = stitches[stitches.length - 1];
        const isInternalOperationJump = command.sourceOperationId !== undefined
          && command.sourceOperationId === previousSourceOperationId;
        if (
          stitches.length > 0
          && travelDistance >= TRIM_TRAVEL_DISTANCE_MM
          && previousCommand?.cmd !== TRIM
          && previousCommand?.cmd !== COLOR_CHANGE
          && !isInternalOperationJump
        ) {
          stitches.push({ x: currentX, y: currentY, cmd: TRIM });
        }
        appendSegmentedCommand(stitches, currentX, currentY, command.x, command.y, JUMP);
        currentX = command.x;
        currentY = command.y;
        previousSourceOperationId = command.sourceOperationId;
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

  const colors = deriveThreadSequence(input);

  return {
    stitches,
    colors,
    width: input.widthMm,
    height: input.heightMm,
  };
}

function deriveThreadSequence(input: WriterInput): string[] {
  const palette = input.threads.map((thread) => thread.hex);
  const hasCommandColors = input.commands.some((command) => typeof command.colorHex === 'string' && command.colorHex.length > 0);
  if (!hasCommandColors) return palette;

  const colors: string[] = [];
  const firstColoredCommand = input.commands.find(
    (command) => command.type !== 'color-change' && typeof command.colorHex === 'string' && command.colorHex.length > 0,
  );
  colors.push(firstColoredCommand?.colorHex ?? palette[0] ?? '#000000');

  for (const command of input.commands) {
    if (command.type !== 'color-change') continue;
    const nextColor = command.colorHex ?? palette[colors.length];
    if (nextColor) colors.push(nextColor);
  }

  return colors;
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
        bytes: writePesV6(withPesTransitionTrims(pattern), {
          designName: 'LaserTrace embroidery',
          category: 'Lettering and artwork',
          author: 'LaserTrace',
          hoopWidthMm: input.widthMm,
          hoopHeightMm: input.heightMm,
        }),
        mimeType: 'application/octet-stream',
        extension: 'pes',
      };
    default:
      throw new Error(`Unsupported debug export format: ${format}`);
  }
}

function withPesTransitionTrims(pattern: EncodedPattern): EncodedPattern {
  const stitches: EncodedStitch[] = [];
  let threadConnected = false;
  let lastSewnStitchIndex = -1;
  for (const stitch of pattern.stitches) {
    if ((stitch.cmd === COLOR_CHANGE || stitch.cmd === END) && threadConnected) {
      const lastSewnStitch = stitches[lastSewnStitchIndex];
      stitches.splice(lastSewnStitchIndex + 1, 0, {
        x: lastSewnStitch.x,
        y: lastSewnStitch.y,
        cmd: TRIM,
      });
      threadConnected = false;
    }
    stitches.push(stitch);
    if (stitch.cmd === STITCH) {
      threadConnected = true;
      lastSewnStitchIndex = stitches.length - 1;
    }
    if (stitch.cmd === TRIM) threadConnected = false;
  }
  return { ...pattern, stitches };
}
