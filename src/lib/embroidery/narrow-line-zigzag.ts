import { JUMP, STITCH, TRIM, type Stitch, type StitchPlan } from '../processing/stitch';

/** Use a short running stitch between nearby same-color paths after widening them. */
export function connectShortLineArtJumps(plan: StitchPlan, maxGapMm = 5): StitchPlan {
  return {
    ...plan,
    blocks: plan.blocks.map(block => {
      const stitches: Stitch[] = [];
      for (let index = 0; index < block.stitches.length; index++) {
        const stitch = block.stitches[index];
        if (stitch.cmd === STITCH) {
          stitches.push(stitch);
          continue;
        }
        const previous = stitches[stitches.length - 1];
        const jumpIndex = stitch.cmd === TRIM ? index + 1 : index;
        const jump = block.stitches[jumpIndex];
        const next = block.stitches[jumpIndex + 1];
        if (previous?.cmd === STITCH && jump?.cmd === JUMP && next?.cmd === STITCH
          && Math.hypot(next.x - previous.x, next.y - previous.y) <= maxGapMm) {
          index = jumpIndex;
          continue;
        }
        stitches.push(stitch);
      }
      return { ...block, stitches };
    }),
  };
}

/** Leave space around an automatically fitted design while retaining its hoop metadata. */
export function insetStitchPlan(plan: StitchPlan, marginRatio = 0.03): StitchPlan {
  const factor = 1 - 2 * marginRatio;
  if (factor <= 0 || factor >= 1) return plan;
  const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const block of plan.blocks) for (const stitch of block.stitches) {
    if (stitch.cmd !== STITCH) continue;
    bounds.minX = Math.min(bounds.minX, stitch.x);
    bounds.maxX = Math.max(bounds.maxX, stitch.x);
    bounds.minY = Math.min(bounds.minY, stitch.y);
    bounds.maxY = Math.max(bounds.maxY, stitch.y);
  }
  if (!Number.isFinite(bounds.minX)) return plan;
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  return {
    ...plan,
    width: plan.width * factor,
    height: plan.height * factor,
    blocks: plan.blocks.map(block => ({
      ...block,
      stitches: block.stitches.map(stitch => ({
        ...stitch,
        x: centerX + (stitch.x - centerX) * factor,
        y: centerY + (stitch.y - centerY) * factor,
      })),
    })),
  };
}

/** Add a narrow satin-like zigzag to an already routed running-stitch plan. */
export function addNarrowLineZigzag(
  plan: StitchPlan,
  widthMm = 0.7,
  spacingMm = 0.4,
): StitchPlan {
  const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const block of plan.blocks) for (const stitch of block.stitches) {
    if (stitch.cmd !== STITCH) continue;
    bounds.minX = Math.min(bounds.minX, stitch.x);
    bounds.maxX = Math.max(bounds.maxX, stitch.x);
    bounds.minY = Math.min(bounds.minY, stitch.y);
    bounds.maxY = Math.max(bounds.maxY, stitch.y);
  }
  if (!Number.isFinite(bounds.minX)) return plan;
  const limits = {
    minX: bounds.maxX - bounds.minX < widthMm ? Math.max(0, bounds.minX - widthMm / 2) : bounds.minX,
    maxX: bounds.maxX - bounds.minX < widthMm ? bounds.maxX + widthMm / 2 : bounds.maxX,
    minY: bounds.maxY - bounds.minY < widthMm ? Math.max(0, bounds.minY - widthMm / 2) : bounds.minY,
    maxY: bounds.maxY - bounds.minY < widthMm ? bounds.maxY + widthMm / 2 : bounds.maxY,
  };
  let stitchCount = 0;
  const blocks = plan.blocks.map(block => {
    const stitches: Stitch[] = [];
    let previous: Stitch | null = null;
    let phase = 0;

    for (const stitch of block.stitches) {
      if (stitch.cmd !== STITCH || !previous || previous.cmd !== STITCH) {
        stitches.push({ ...stitch });
        if (stitch.cmd === STITCH) stitchCount++;
        if (stitch.cmd !== STITCH) phase = 0;
        previous = stitch;
        continue;
      }

      const dx = stitch.x - previous.x;
      const dy = stitch.y - previous.y;
      const length = Math.hypot(dx, dy);
      if (length < 0.3) {
        stitches.push({ ...stitch });
        stitchCount++;
        previous = stitch;
        continue;
      }

      const count = Math.max(1, Math.ceil(length / spacingMm));
      const normalX = -dy / length;
      const normalY = dx / length;
      for (let index = 1; index <= count; index++) {
        const fraction = index / count;
        const offset = (phase++ % 2 === 0 ? 1 : -1) * widthMm / 2;
        stitches.push({
          x: Math.max(limits.minX, Math.min(limits.maxX, previous.x + dx * fraction + normalX * offset)),
          y: Math.max(limits.minY, Math.min(limits.maxY, previous.y + dy * fraction + normalY * offset)),
          cmd: STITCH,
        });
        stitchCount++;
      }
      previous = stitch;
    }

    return { ...block, stitches };
  });

  return { ...plan, blocks, stitchCount };
}
