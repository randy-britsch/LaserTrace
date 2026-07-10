import type { StitchPlan, StitchOperation } from './stitch-plan';

export function buildStitchPlanPreviewSvg(plan: StitchPlan): string {
  const operationLayers = plan.operations
    .map((operation) => renderOperation(operation))
    .filter((segment): segment is string => Boolean(segment));

  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${plan.widthMm}mm" height="${plan.heightMm}mm" viewBox="0 0 ${plan.widthMm} ${plan.heightMm}">\n  <rect x="0" y="0" width="${plan.widthMm}" height="${plan.heightMm}" fill="#ffffff"/>\n  <g id="stitch-plan-preview">\n    ${operationLayers.join('\n    ')}\n  </g>\n</svg>`;
}

function renderOperation(operation: StitchOperation): string | null {
  if (!operation.geometry.pathData && !operation.geometry.points) {
    return null;
  }

  const pathData = operation.geometry.pathData
    ?? pointsToPath(operation.geometry.points ?? []);
  if (!pathData) return null;

  if (operation.type === 'fill') {
    return `<path d="${pathData}" fill="${operation.colorHex ?? '#0f766e'}" fill-opacity="0.35" stroke="${operation.colorHex ?? '#0f766e'}" stroke-width="0.3" data-op="fill"/>`;
  }

  if (operation.type === 'satin') {
    return `<path d="${pathData}" fill="none" stroke="${operation.colorHex ?? '#2563eb'}" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round" data-op="satin"/>`;
  }

  if (operation.type === 'running') {
    return `<path d="${pathData}" fill="none" stroke="${operation.colorHex ?? '#7c3aed'}" stroke-width="0.45" stroke-linejoin="round" stroke-linecap="round" data-op="running"/>`;
  }

  if (operation.type === 'stop') {
    return `<path d="${pathData}" fill="none" stroke="#ea580c" stroke-width="0.8" stroke-dasharray="1.2 0.8" data-op="stop"/>`;
  }

  return null;
}

function pointsToPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  const [first, ...rest] = points;
  const lines = rest.map((point) => `L ${point.x} ${point.y}`).join(' ');
  return `M ${first.x} ${first.y} ${lines}`.trim();
}
