import type { StitchCoordinatePlan } from './stitch-coordinates';

export type WriterCommandType =
  | 'stitch'
  | 'jump'
  | 'trim'
  | 'color-change'
  | 'stop'
  | 'end';

export interface WriterCommand {
  type: WriterCommandType;
  x: number;
  y: number;
  colorHex?: string;
  sourceOperationId?: string;
}

export interface WriterThread {
  hex: string;
  name?: string;
  code?: string;
}

export interface WriterInput {
  units: 'mm';
  widthMm: number;
  heightMm: number;
  threads: WriterThread[];
  commands: WriterCommand[];
  metadata: {
    source: 'stitch-coordinate-plan';
    generatedAt: string;
    commandCount: number;
    stitchCount: number;
    colorChangeCount: number;
    trimCount: number;
  };
  warnings: string[];
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function toWriterInput(coordinatePlan: StitchCoordinatePlan): WriterInput {
  if (coordinatePlan.units !== 'mm') {
    throw new Error('coordinatePlan.units must be mm.');
  }

  if (!Array.isArray(coordinatePlan.commands) || coordinatePlan.commands.length === 0) {
    throw new Error('coordinatePlan.commands must be a non-empty array.');
  }

  const warnings: string[] = [];

  const commands: WriterCommand[] = coordinatePlan.commands.map((command, index) => {
    if (!isFiniteNumber(command.x) || !isFiniteNumber(command.y)) {
      throw new Error(`coordinatePlan.commands[${index}] contains non-finite coordinates.`);
    }

    switch (command.type) {
      case 'stitch':
      case 'jump':
      case 'trim':
      case 'color-change':
      case 'stop':
        return {
          type: command.type,
          x: command.x,
          y: command.y,
          colorHex: command.colorHex,
          sourceOperationId: command.sourceOperationId,
        };
      default:
        warnings.push(`Unsupported command type dropped: ${(command as { type?: string }).type ?? 'unknown'}`);
        throw new Error(`Unsupported command type: ${(command as { type?: string }).type ?? 'unknown'}`);
    }
  });

  const tail = commands[commands.length - 1];
  commands.push({
    type: 'end',
    x: tail.x,
    y: tail.y,
    colorHex: tail.colorHex,
    sourceOperationId: tail.sourceOperationId,
  });

  const threads = coordinatePlan.threadPalette.map((thread) => ({
    hex: thread.colorHex,
    name: thread.threadName,
    code: thread.threadCode,
  }));

  const stitchCount = commands.filter((command) => command.type === 'stitch').length;
  const colorChangeCount = commands.filter((command) => command.type === 'color-change').length;
  const trimCount = commands.filter((command) => command.type === 'trim').length;

  return {
    units: 'mm',
    widthMm: coordinatePlan.widthMm,
    heightMm: coordinatePlan.heightMm,
    threads,
    commands,
    metadata: {
      source: 'stitch-coordinate-plan',
      generatedAt: new Date().toISOString(),
      commandCount: commands.length,
      stitchCount,
      colorChangeCount,
      trimCount,
    },
    warnings: [...coordinatePlan.warnings, ...warnings],
  };
}
