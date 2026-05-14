import type { StitchBlock, Stitch } from './types';
import { STITCH, JUMP } from './types';
import { computeBoundingBox } from './hoop-fitter';

export function generateSatinBorder(
  blocks: StitchBlock[],
  borderColor: string,
  columnWidth = 2.0,
  zigzagSpacing = 0.4,
): StitchBlock | null {
  const bbox = computeBoundingBox(blocks);
  if (!bbox) return null;

  const margin = columnWidth / 2 + 0.5;
  const left = bbox.minX - margin;
  const top = bbox.minY - margin;
  const right = bbox.maxX + margin;
  const bottom = bbox.maxY + margin;

  const halfW = columnWidth / 2;

  const corners: [number, number][] = [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
    [left, top],
  ];

  const stitches: Stitch[] = [];

  for (let seg = 0; seg < corners.length - 1; seg++) {
    const [x0, y0] = corners[seg];
    const [x1, y1] = corners[seg + 1];

    const dx = x1 - x0;
    const dy = y1 - y0;
    const segLen = Math.sqrt(dx * dx + dy * dy);
    if (segLen < 0.1) continue;

    const ux = dx / segLen;
    const uy = dy / segLen;
    const nx = -uy;
    const ny = ux;

    if (seg > 0 && stitches.length > 0) {
      stitches.push({
        x: x0 + nx * halfW,
        y: y0 + ny * halfW,
        cmd: JUMP,
      });
    }

    // Center underlay
    const underSteps = Math.max(2, Math.round(segLen / (zigzagSpacing * 3)));
    for (let i = 0; i <= underSteps; i++) {
      const t = i / underSteps;
      stitches.push({
        x: x0 + dx * t,
        y: y0 + dy * t,
        cmd: STITCH,
      });
    }

    stitches.push({
      x: x0 + nx * halfW,
      y: y0 + ny * halfW,
      cmd: JUMP,
    });

    // Satin zigzag
    const numPairs = Math.max(4, Math.round(segLen / zigzagSpacing));
    for (let i = 0; i <= numPairs; i++) {
      const t = i / numPairs;
      const cx = x0 + dx * t;
      const cy = y0 + dy * t;

      if (i % 2 === 0) {
        stitches.push({ x: cx + nx * halfW, y: cy + ny * halfW, cmd: STITCH });
        stitches.push({ x: cx - nx * halfW, y: cy - ny * halfW, cmd: STITCH });
      } else {
        stitches.push({ x: cx - nx * halfW, y: cy - ny * halfW, cmd: STITCH });
        stitches.push({ x: cx + nx * halfW, y: cy + ny * halfW, cmd: STITCH });
      }
    }
  }

  if (stitches.length === 0) return null;
  return { stitches, color: borderColor };
}
