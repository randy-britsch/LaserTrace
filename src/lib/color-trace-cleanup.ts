export type Rgb = readonly [number, number, number];

function isMidGreyLike([r, g, b]: Rgb): boolean {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return (mx - mn) < 20 && lum > 25 && lum < 235;
}

export function getGreyNearBlackAbsorptionMask(
  palette: readonly Rgb[],
  greyAntiAliasCandidates: readonly boolean[],
  usingProvidedColors: boolean,
): boolean[] {
  if (usingProvidedColors) {
    return palette.map(() => false);
  }

  return palette.map((color, index) => {
    return Boolean(greyAntiAliasCandidates[index]) && isMidGreyLike(color);
  });
}

export function absorbGreyNearBlackPixels({
  assignment,
  width,
  height,
  isBlackIdx,
  absorbGreyIdx,
  passes = 8,
}: {
  assignment: Uint8Array;
  width: number;
  height: number;
  isBlackIdx: readonly boolean[];
  absorbGreyIdx: readonly boolean[];
  passes?: number;
}): void {
  if (!absorbGreyIdx.some(Boolean)) return;

  for (let pass = 0; pass < passes; pass++) {
    let changed = 0;
    const next = new Uint8Array(assignment);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const c = assignment[idx];
        if (c === 255 || !absorbGreyIdx[c]) continue;

        let touchesBlack = false;
        const colorVotes: Record<number, number> = {};
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const nc = assignment[ny * width + nx];
            if (nc === 255) continue;
            if (isBlackIdx[nc]) {
              touchesBlack = true;
              continue;
            }
            if (absorbGreyIdx[nc]) continue;
            colorVotes[nc] = (colorVotes[nc] || 0) + 1;
          }
        }

        if (!touchesBlack) continue;

        let bestColor = -1;
        let bestCount = 0;
        for (const [color, count] of Object.entries(colorVotes)) {
          if (count > bestCount) {
            bestCount = count;
            bestColor = parseInt(color);
          }
        }
        if (bestColor >= 0) {
          next[idx] = bestColor;
          changed++;
        } else {
          const blackIdx = isBlackIdx.findIndex(Boolean);
          if (blackIdx >= 0) {
            next[idx] = blackIdx;
            changed++;
          }
        }
      }
    }

    assignment.set(next);
    if (changed === 0) break;
  }
}

export function fillSmallMaskHoles(
  mask: Uint8Array,
  width: number,
  height: number,
  maxHolePixels: number,
  options: { preserveElongatedHoles?: boolean; minElongatedHoleAspect?: number } = {},
): void {
  const visited = new Uint8Array(mask.length);
  const neighbors = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ] as const;

  for (let i = 0; i < mask.length; i++) {
    if (visited[i] || mask[i] === 0) continue;

    const component: number[] = [];
    const stack = [i];
    let touchesEdge = false;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    visited[i] = 1;

    while (stack.length > 0) {
      const current = stack.pop() as number;
      component.push(current);
      const x = current % width;
      const y = (current - x) / width;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        touchesEdge = true;
      }

      for (const [dx, dy] of neighbors) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const next = ny * width + nx;
        if (visited[next] || mask[next] === 0) continue;
        visited[next] = 1;
        stack.push(next);
      }
    }

    if (touchesEdge || component.length > maxHolePixels) continue;
    if (options.preserveElongatedHoles) {
      const holeWidth = maxX - minX + 1;
      const holeHeight = maxY - minY + 1;
      const aspect = Math.max(holeWidth, holeHeight) / Math.max(1, Math.min(holeWidth, holeHeight));
      if (aspect >= (options.minElongatedHoleAspect ?? 1.6)) continue;
    }

    for (const index of component) {
      mask[index] = 0;
    }
  }
}

export function removeSmallMaskComponents(
  mask: Uint8Array,
  width: number,
  height: number,
  minComponentPixels: number,
): void {
  const visited = new Uint8Array(mask.length);
  const neighbors = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ] as const;

  for (let i = 0; i < mask.length; i++) {
    if (visited[i] || mask[i] !== 0) continue;

    const component: number[] = [];
    const stack = [i];
    visited[i] = 1;

    while (stack.length > 0) {
      const current = stack.pop() as number;
      component.push(current);
      const x = current % width;
      const y = (current - x) / width;

      for (const [dx, dy] of neighbors) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const next = ny * width + nx;
        if (visited[next] || mask[next] !== 0) continue;
        visited[next] = 1;
        stack.push(next);
      }
    }

    if (component.length >= minComponentPixels) continue;

    for (const index of component) {
      mask[index] = 255;
    }
  }
}
