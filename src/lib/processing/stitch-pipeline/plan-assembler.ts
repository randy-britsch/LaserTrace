import type { StitchElement, StitchBlock, Stitch } from './types';
import { STITCH, JUMP, TRIM, COLOR_CHANGE } from './types';
import type { EmbroiderySettings } from '../../types';
import { hexLuminance } from './element-factory';

function reorderNearestNeighbor(groups: Stitch[][]): Stitch[][] {
  if (groups.length <= 1) return groups;

  const ordered: Stitch[][] = [];
  const used = new Set<number>();

  ordered.push(groups[0]);
  used.add(0);

  while (ordered.length < groups.length) {
    const lastGroup = ordered[ordered.length - 1];
    const endPt = lastGroup[lastGroup.length - 1];

    let bestIdx = -1;
    let bestDist = Infinity;

    for (let i = 0; i < groups.length; i++) {
      if (used.has(i)) continue;
      const startPt = groups[i][0];
      const dx = startPt.x - endPt.x;
      const dy = startPt.y - endPt.y;
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }

    ordered.push(groups[bestIdx]);
    used.add(bestIdx);
  }

  return ordered;
}

export function assemblePlan(
  elements: StitchElement[],
  settings: EmbroiderySettings,
): StitchBlock[] {
  const colorGroups = new Map<string, Stitch[][]>();

  for (const element of elements) {
    const stitches = element.digitize(settings);
    if (stitches.length === 0) continue;

    const colorKey = element.color.toLowerCase();
    if (!colorGroups.has(colorKey)) {
      colorGroups.set(colorKey, []);
    }
    colorGroups.get(colorKey)!.push(stitches);
  }

  const blocks: StitchBlock[] = [];

  for (const [colorKey, groups] of colorGroups) {
    const ordered = reorderNearestNeighbor(groups);
    const merged: Stitch[] = [];

    for (let gi = 0; gi < ordered.length; gi++) {
      const group = ordered[gi];
      if (group.length === 0) continue;

      if (merged.length > 0) {
        const last = merged[merged.length - 1];
        const first = group[0];
        const dx = first.x - last.x;
        const dy = first.y - last.y;
        const gap = Math.sqrt(dx * dx + dy * dy);
        if (gap < 0.5) {
          // Sub-0.5mm gap: bridge directly without a jump
        } else if (gap > 3) {
          merged.push({ x: first.x, y: first.y, cmd: TRIM });
          merged.push({ x: first.x, y: first.y, cmd: JUMP });
        } else {
          merged.push({ x: first.x, y: first.y, cmd: JUMP });
        }
      }

      merged.push(...group);
    }

    if (merged.length === 0) continue;

    // Recover the original-case color from the first element that matches
    const originalColor = elements.find(
      e => e.color.toLowerCase() === colorKey,
    )?.color ?? colorKey;

    blocks.push({ stitches: merged, color: originalColor });
  }

  // Sort blocks: lightest colors first, darkest last (standard embroidery layering)
  if (blocks.length > 1) {
    blocks.sort((a, b) => hexLuminance(b.color) - hexLuminance(a.color));
  }

  // Add TRIM between color blocks
  for (let i = 0; i < blocks.length - 1; i++) {
    const lastStitch = blocks[i].stitches[blocks[i].stitches.length - 1];
    if (lastStitch && lastStitch.cmd !== TRIM) {
      blocks[i].stitches.push({ x: lastStitch.x, y: lastStitch.y, cmd: TRIM });
    }
  }

  return blocks.filter(b => b.stitches.length > 0);
}

const MAX_STITCH_LENGTH = 12.1;
const TIE_ON_STITCHES = 4;
const TIE_OFF_STITCHES = 3;

export function computePlanStats(
  blocks: StitchBlock[],
): { stitchCount: number; colorChanges: number } {
  let stitchCount = 0;
  for (const block of blocks) {
    let prevX: number | undefined;
    let prevY: number | undefined;
    let hasStitch = false;
    for (const s of block.stitches) {
      if (s.cmd === STITCH) {
        if (prevX !== undefined && prevY !== undefined) {
          const dx = s.x - prevX;
          const dy = s.y - prevY;
          const len = Math.sqrt(dx * dx + dy * dy);
          stitchCount += Math.max(1, Math.ceil(len / MAX_STITCH_LENGTH));
        } else {
          stitchCount += 1;
        }
        hasStitch = true;
      }
      if (s.cmd === STITCH || s.cmd === JUMP) {
        prevX = s.x;
        prevY = s.y;
      }
    }
    if (hasStitch) {
      stitchCount += TIE_ON_STITCHES + TIE_OFF_STITCHES;
    }
  }
  return {
    stitchCount,
    colorChanges: Math.max(0, blocks.length - 1),
  };
}
