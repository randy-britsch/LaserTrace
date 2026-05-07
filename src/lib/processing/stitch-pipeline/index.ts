export { STITCH, JUMP, TRIM, COLOR_CHANGE, STOP, END } from './types';
export type { Stitch, StitchBlock, StitchPlan } from './types';

import type { EmbroiderySettings } from '../../types';
import type { StitchPlan } from './types';
import { STITCH } from './types';
import { parseSvgGeometry, extractPathsWithColors } from './svg-parser';
import { createElements, normalizePalette } from './element-factory';
import { assemblePlan, computePlanStats } from './plan-assembler';
import { fitToHoop } from './hoop-fitter';
import { flattenPath, type Point } from '../svg-path';

export function digitize(svgContent: string, settings: EmbroiderySettings): StitchPlan {
  const geometry = parseSvgGeometry(svgContent);
  const paths = extractPathsWithColors(svgContent);
  const palette = normalizePalette(settings.threadColors);
  if (palette.length === 0) palette.push('#111827');

  const scaleX = geometry.physicalWidth / geometry.viewBoxWidth;
  const scaleY = geometry.physicalHeight / geometry.viewBoxHeight;
  const offsetX = geometry.offsetX;
  const offsetY = geometry.offsetY;

  // Pre-adjust stitch params so density is correct after fitToHoop shrinks
  const designW = geometry.physicalWidth;
  const designH = geometry.physicalHeight;
  const hoopScale = Math.min(settings.hoopWidth / designW, settings.hoopHeight / designH, 1);
  const eff: EmbroiderySettings = hoopScale < 1 ? {
    ...settings,
    rowSpacing: settings.rowSpacing / hoopScale,
    fillStitchLength: settings.fillStitchLength / hoopScale,
    runningStitchLength: settings.runningStitchLength / hoopScale,
    pullCompensation: settings.pullCompensation / hoopScale,
  } : settings;

  const polylinesByPath: Point[][][] = paths.map(path => {
    const polylines = flattenPath(path.d);
    return polylines.map(pl =>
      pl.map(pt => ({
        x: (pt.x - offsetX) * scaleX,
        y: (pt.y - offsetY) * scaleY,
      })),
    );
  });

  const elements = createElements(paths, polylinesByPath, eff, palette);
  const blocks = assemblePlan(elements, eff);
  const fitted = fitToHoop(blocks, settings.hoopWidth, settings.hoopHeight);
  const stats = computePlanStats(fitted.blocks);

  return {
    blocks: fitted.blocks,
    width: fitted.width,
    height: fitted.height,
    stitchCount: stats.stitchCount,
    colorChanges: stats.colorChanges,
  };
}

export function stitchPlanToSvg(plan: StitchPlan): string {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const block of plan.blocks) {
    for (const s of block.stitches) {
      if (s.x < minX) minX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.x > maxX) maxX = s.x;
      if (s.y > maxY) maxY = s.y;
    }
  }
  const pad = 2;
  const vx = minX - pad, vy = minY - pad;
  const vw = (maxX - minX) + pad * 2;
  const vh = (maxY - minY) + pad * 2;

  const targetLong = 1200;
  const pixelScale = targetLong / Math.max(vw, vh);
  const pxW = Math.round(vw * pixelScale);
  const pxH = Math.round(vh * pixelScale);

  const designW = (maxX - minX) || 1;
  const designH = (maxY - minY) || 1;
  const avgStitchGap = plan.stitchCount > 1
    ? Math.sqrt(designW * designH) / Math.sqrt(plan.stitchCount)
    : 1;
  const sw = Math.max(0.3, Math.min(1.5, avgStitchGap * 1.8));

  const pathElements = plan.blocks.map(block => {
    const segments: string[] = [];
    let penDown = false;
    for (const s of block.stitches) {
      if (s.cmd === STITCH) {
        segments.push(penDown ? `L${s.x.toFixed(2)},${s.y.toFixed(2)}` : `M${s.x.toFixed(2)},${s.y.toFixed(2)}`);
        penDown = true;
      } else {
        penDown = false;
      }
    }
    if (segments.length === 0) return '';
    return `<path d="${segments.join(' ')}" fill="none" stroke="${block.color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }).filter(Boolean);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${pxW}" height="${pxH}">${pathElements.join('\n')}</svg>`;
}
