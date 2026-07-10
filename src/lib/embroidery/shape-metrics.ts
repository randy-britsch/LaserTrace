export interface ShapeMetrics {
  bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  areaMm2: number;
  minWidthMm: number;
  maxWidthMm: number;
  aspectRatio: number;
  isTiny: boolean;
  isLongNarrow: boolean;
  isClosed: boolean;
}

export function computeShapeMetrics(input: {
  bounds: { x: number; y: number; width: number; height: number };
  areaMm2?: number;
  isClosed?: boolean;
  minWidthMm?: number;
  maxWidthMm?: number;
}): ShapeMetrics {
  const width = Math.max(0, input.bounds.width);
  const height = Math.max(0, input.bounds.height);
  const minWidthMm = input.minWidthMm ?? Math.min(width, height);
  const maxWidthMm = input.maxWidthMm ?? Math.max(width, height);
  const areaMm2 = input.areaMm2 ?? width * height;
  const aspectRatio =
    minWidthMm > 0 ? maxWidthMm / minWidthMm : Number.POSITIVE_INFINITY;

  return {
    bounds: {
      x: input.bounds.x,
      y: input.bounds.y,
      width,
      height,
    },
    areaMm2,
    minWidthMm,
    maxWidthMm,
    aspectRatio,
    isTiny: areaMm2 < 1.5,
    isLongNarrow: aspectRatio >= 4,
    isClosed: input.isClosed ?? false,
  };
}