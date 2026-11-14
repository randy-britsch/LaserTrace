interface Component {
  ink: boolean;
  touchesEdge: boolean;
  adjacent: Set<number>;
}

/**
 * Fill closed outlines using nesting parity, preserving enclosed counters.
 * The input is a manually isolated binary mask (1 = outline, 0 = background).
 */
export function fillOutlinedLetterMask(
  outline: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)
    || width < 1 || height < 1 || width * height !== outline.length) {
    throw new Error('Outlined-letter mask dimensions must match its pixel count.');
  }
  const labels = new Int32Array(outline.length).fill(-1);
  const queue = new Int32Array(outline.length);
  const components: Component[] = [];

  for (let index = 0; index < outline.length; index++) {
    if (outline[index] !== 0 && outline[index] !== 1) {
      throw new Error('Outlined-letter mask pixels must be 0 or 1.');
    }
    if (labels[index] !== -1) continue;
    const id = components.length;
    const component: Component = { ink: outline[index] === 1, touchesEdge: false, adjacent: new Set() };
    components.push(component);
    let head = 0;
    let tail = 0;
    labels[index] = id;
    queue[tail++] = index;
    while (head < tail) {
      const current = queue[head++];
      const x = current % width;
      const y = Math.floor(current / width);
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) component.touchesEdge = true;
      const neighbors = [
        ...(x > 0 ? [current - 1] : []),
        ...(x + 1 < width ? [current + 1] : []),
        ...(y > 0 ? [current - width] : []),
        ...(y + 1 < height ? [current + width] : []),
      ];
      for (const neighbor of neighbors) {
        if (labels[neighbor] === -1 && outline[neighbor] === outline[current]) {
          labels[neighbor] = id;
          queue[tail++] = neighbor;
        }
      }
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const id = labels[index];
      for (const neighbor of [
        ...(x + 1 < width ? [index + 1] : []),
        ...(y + 1 < height ? [index + width] : []),
      ]) {
        const other = labels[neighbor];
        if (id !== other) {
          components[id].adjacent.add(other);
          components[other].adjacent.add(id);
        }
      }
    }
  }

  if (!components.some(component => component.ink)) {
    throw new Error('Outlined-letter mask contains no outlines.');
  }
  if (components.some(component => component.ink && component.touchesEdge)) {
    throw new Error('Outlined-letter mask touches the image boundary.');
  }
  const depth = new Int32Array(components.length).fill(-1);
  const pending: number[] = [];
  components.forEach((component, id) => {
    if (!component.ink && component.touchesEdge) {
      depth[id] = 0;
      pending.push(id);
    }
  });
  for (let index = 0; index < pending.length; index++) {
    const id = pending[index];
    for (const neighbor of components[id].adjacent) {
      if (depth[neighbor] === -1) {
        depth[neighbor] = depth[id] + 1;
        pending.push(neighbor);
      }
    }
  }
  for (let id = 0; id < components.length; id++) {
    const component = components[id];
    if (depth[id] < 0 || component.ink !== (depth[id] % 2 === 1)) {
      throw new Error('Outlined-letter mask has ambiguous nesting.');
    }
    if (component.ink) {
      const levels = [...component.adjacent].map(neighbor => depth[neighbor]).sort((a, b) => a - b);
      if (levels.length !== 2 || levels[0] !== depth[id] - 1 || levels[1] !== depth[id] + 1) {
        throw new Error('Outlined-letter mask contains an open or ambiguous contour.');
      }
    }
  }

  const componentFill = components.map((component, id) => {
    const filled = component.ink
      ? [...component.adjacent].some(neighbor => depth[neighbor] % 4 === 2)
      : depth[id] % 4 === 2;
    return filled ? 1 : 0;
  });
  return Uint8Array.from(labels, id => componentFill[id]);
}
