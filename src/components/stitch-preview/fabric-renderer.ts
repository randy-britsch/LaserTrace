export function renderFabricBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fabricColor: string,
): void {
  ctx.fillStyle = fabricColor;
  ctx.fillRect(0, 0, width, height);

  const r = parseInt(fabricColor.slice(1, 3), 16);
  const g = parseInt(fabricColor.slice(3, 5), 16);
  const b = parseInt(fabricColor.slice(5, 7), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const weaveColor = lum > 0.5 ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.06)';

  ctx.beginPath();
  ctx.strokeStyle = weaveColor;
  ctx.lineWidth = 0.5;
  for (let i = 0; i < Math.max(width, height); i += 4) {
    if (i < width) { ctx.moveTo(i, 0); ctx.lineTo(i, height); }
    if (i < height) { ctx.moveTo(0, i); ctx.lineTo(width, i); }
  }
  ctx.stroke();
}
