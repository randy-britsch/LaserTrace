import type { StitchBlock } from './types';

type BoundingBox = { minX: number; minY: number; maxX: number; maxY: number };

export function computeBoundingBox(
  blocks: StitchBlock[],
): BoundingBox | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let hasValid = false;

  for (const block of blocks) {
    for (const s of block.stitches) {
      if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
      if (s.x < minX) minX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.x > maxX) maxX = s.x;
      if (s.y > maxY) maxY = s.y;
      hasValid = true;
    }
  }

  return hasValid ? { minX, minY, maxX, maxY } : null;
}

export function computeHoopScale(
  bbox: BoundingBox,
  hoopWidth: number,
  hoopHeight: number,
  margin = 0,
): number {
  const designW = bbox.maxX - bbox.minX || 1;
  const designH = bbox.maxY - bbox.minY || 1;
  const safeHoopW = Math.max(10, Math.min(400, hoopWidth));
  const safeHoopH = Math.max(10, Math.min(400, hoopHeight));
  const safeMargin = Math.max(0, Math.min(margin, (Math.min(safeHoopW, safeHoopH) - 10) / 2));
  return Math.min((safeHoopW - safeMargin * 2) / designW, (safeHoopH - safeMargin * 2) / designH, 1);
}

export function fitToHoop(
  blocks: StitchBlock[],
  hoopWidth: number,
  hoopHeight: number,
  margin = 0,
): { blocks: StitchBlock[]; width: number; height: number } {
  if (blocks.length === 0) return { blocks: [], width: 0, height: 0 };

  // Filter out blocks with any non-finite coordinates
  const validBlocks = blocks.filter(block => {
    const hasInvalid = block.stitches.some(s => !Number.isFinite(s.x) || !Number.isFinite(s.y));
    if (hasInvalid) {
      console.warn(`fitToHoop: filtered block with color ${block.color} — contains NaN/Infinity coordinates`);
    }
    return !hasInvalid;
  });

  if (validBlocks.length === 0) {
    console.warn('fitToHoop: no valid blocks remain after NaN filtering');
    return { blocks: [], width: 0, height: 0 };
  }

  const bbox = computeBoundingBox(validBlocks);
  if (!bbox) return { blocks: [], width: 0, height: 0 };

  const designW = bbox.maxX - bbox.minX || 1;
  const designH = bbox.maxY - bbox.minY || 1;
  const safeHoopW = Math.max(10, Math.min(400, hoopWidth));
  const safeHoopH = Math.max(10, Math.min(400, hoopHeight));
  const scale = computeHoopScale(bbox, hoopWidth, hoopHeight, margin);
  const finalW = designW * scale;
  const finalH = designH * scale;

  const offsetX = (safeHoopW - finalW) / 2 - bbox.minX * scale;
  const offsetY = (safeHoopH - finalH) / 2 - bbox.minY * scale;

  const fitted = validBlocks.map(block => ({
    ...block,
    stitches: block.stitches.map(s => ({
      x: s.x * scale + offsetX,
      y: s.y * scale + offsetY,
      cmd: s.cmd,
    })),
  }));

  return { blocks: fitted, width: finalW, height: finalH };
}
