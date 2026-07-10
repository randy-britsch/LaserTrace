export interface SatinPoint {
  x: number;
  y: number;
}

export interface SatinGenerationInput {
  bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  spacingMm: number;
  edgeInsetMm: number;
}

export interface SatinGenerationResult {
  points: SatinPoint[];
  majorAxis: 'horizontal' | 'vertical';
  majorLengthMm: number;
  minorWidthMm: number;
  sampleCount: number;
}

export function generateSatinStitches(input: SatinGenerationInput): SatinGenerationResult {
  const insetBounds = inset(input.bounds, Math.max(0, input.edgeInsetMm));
  const horizontal = insetBounds.width >= insetBounds.height;

  if (insetBounds.width <= 0 || insetBounds.height <= 0) {
    return {
      points: [],
      majorAxis: horizontal ? 'horizontal' : 'vertical',
      majorLengthMm: Math.max(insetBounds.width, insetBounds.height),
      minorWidthMm: Math.min(insetBounds.width, insetBounds.height),
      sampleCount: 0,
    };
  }

  const step = Math.max(0.05, input.spacingMm);
  const samples = buildAxisSamples(
    horizontal ? insetBounds.x : insetBounds.y,
    horizontal ? insetBounds.x + insetBounds.width : insetBounds.y + insetBounds.height,
    step,
  );

  const points: SatinPoint[] = [];

  if (horizontal) {
    const yTop = insetBounds.y;
    const yBottom = insetBounds.y + insetBounds.height;
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i];
      if (i % 2 === 0) {
        points.push({ x, y: yTop });
        points.push({ x, y: yBottom });
      } else {
        points.push({ x, y: yBottom });
        points.push({ x, y: yTop });
      }
    }
  } else {
    const xLeft = insetBounds.x;
    const xRight = insetBounds.x + insetBounds.width;
    for (let i = 0; i < samples.length; i++) {
      const y = samples[i];
      if (i % 2 === 0) {
        points.push({ x: xLeft, y });
        points.push({ x: xRight, y });
      } else {
        points.push({ x: xRight, y });
        points.push({ x: xLeft, y });
      }
    }
  }

  return {
    points: points.map(roundPoint),
    majorAxis: horizontal ? 'horizontal' : 'vertical',
    majorLengthMm: horizontal ? insetBounds.width : insetBounds.height,
    minorWidthMm: horizontal ? insetBounds.height : insetBounds.width,
    sampleCount: samples.length,
  };
}

function inset(
  bounds: { x: number; y: number; width: number; height: number },
  insetMm: number,
): { x: number; y: number; width: number; height: number } {
  return {
    x: bounds.x + insetMm,
    y: bounds.y + insetMm,
    width: Math.max(0, bounds.width - insetMm * 2),
    height: Math.max(0, bounds.height - insetMm * 2),
  };
}

function buildAxisSamples(start: number, end: number, step: number): number[] {
  if (end <= start) return [start];

  const samples: number[] = [];
  let value = start;
  const epsilon = step * 0.25;

  while (value <= end + epsilon) {
    samples.push(Math.min(value, end));
    value += step;
  }

  if (samples.length === 0) {
    samples.push(start);
  }

  return dedupeNearEqual(samples);
}

function dedupeNearEqual(values: number[]): number[] {
  if (values.length <= 1) return values;
  const output: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    if (Math.abs(values[i] - output[output.length - 1]) > 1e-6) {
      output.push(values[i]);
    }
  }
  return output;
}

function roundPoint(point: SatinPoint): SatinPoint {
  return {
    x: roundTo(point.x, 4),
    y: roundTo(point.y, 4),
  };
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
