import type { StitchPlan } from '../../lib/processing/stitch-pipeline/types';

export function setupCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): { ctx: CanvasRenderingContext2D; dpr: number } {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);

  return { ctx, dpr };
}

export function getCanvasDimensions(
  plan: StitchPlan,
  containerWidth: number,
  containerHeight: number,
  padding: number,
): { scale: number; offsetX: number; offsetY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const block of plan.blocks) {
    for (const s of block.stitches) {
      if (s.x < minX) minX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.x > maxX) maxX = s.x;
      if (s.y > maxY) maxY = s.y;
    }
  }

  const designW = (maxX - minX) || 1;
  const designH = (maxY - minY) || 1;
  const availW = containerWidth - padding * 2;
  const availH = containerHeight - padding * 2;
  const scale = Math.min(availW / designW, availH / designH);
  const offsetX = padding + (availW - designW * scale) / 2 - minX * scale;
  const offsetY = padding + (availH - designH * scale) / 2 - minY * scale;

  return { scale, offsetX, offsetY };
}
