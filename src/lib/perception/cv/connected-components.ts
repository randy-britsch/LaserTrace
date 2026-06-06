/**
 * 4-connected connected-component labeling for binary images.
 *
 * Two-pass union-find. Returns per-component statistics
 * (`bbox`, `area`, `centroid`) — sufficient for the cartoon detector's
 * blob-classification needs (eye/mouth/outline triage by size + position).
 * Pixels are foreground when `mask[i] === 1`.
 *
 * Status: M-perc-2.
 */

import type { BinaryImage } from './threshold';

export interface ComponentStats {
  label: number;
  area: number;
  /** Inclusive bbox in pixels. */
  bbox: { x: number; y: number; width: number; height: number };
  centroid: { x: number; y: number };
}

export interface ConnectedComponentsResult {
  /** width*height label image; 0 = background. */
  labels: Int32Array;
  width: number;
  height: number;
  /** Per-component stats (excludes background label 0). */
  components: ComponentStats[];
}

class DSU {
  private parent: number[] = [0]; // index 0 reserved for background
  make(): number {
    const id = this.parent.length;
    this.parent.push(id);
    return id;
  }
  find(x: number): number {
    while (this.parent[x] !== x) {
      this.parent[x] = this.parent[this.parent[x]];
      x = this.parent[x];
    }
    return x;
  }
  union(a: number, b: number): number {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return ra;
    const root = Math.min(ra, rb);
    const other = Math.max(ra, rb);
    this.parent[other] = root;
    return root;
  }
}

export function connectedComponents(mask: BinaryImage): ConnectedComponentsResult {
  const { data, width, height } = mask;
  const labels = new Int32Array(width * height);
  const dsu = new DSU();

  // First pass — assign provisional labels with N/W neighbor merge.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (data[i] === 0) continue;
      const north = y > 0 ? labels[i - width] : 0;
      const west = x > 0 ? labels[i - 1] : 0;
      if (north === 0 && west === 0) {
        labels[i] = dsu.make();
      } else if (north !== 0 && west === 0) {
        labels[i] = north;
      } else if (north === 0 && west !== 0) {
        labels[i] = west;
      } else if (north === west) {
        labels[i] = north;
      } else {
        labels[i] = dsu.union(north, west);
      }
    }
  }

  // Second pass — resolve labels and accumulate stats.
  const remap = new Map<number, number>();
  const stats = new Map<number, ComponentStats>();
  let nextOut = 1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (labels[i] === 0) continue;
      const root = dsu.find(labels[i]);
      let outLabel = remap.get(root);
      if (outLabel === undefined) {
        outLabel = nextOut++;
        remap.set(root, outLabel);
        stats.set(outLabel, {
          label: outLabel,
          area: 0,
          bbox: { x, y, width: 1, height: 1 },
          centroid: { x: 0, y: 0 },
        });
      }
      labels[i] = outLabel;
      const s = stats.get(outLabel)!;
      s.area++;
      const bx0 = s.bbox.x;
      const by0 = s.bbox.y;
      const bx1 = bx0 + s.bbox.width - 1;
      const by1 = by0 + s.bbox.height - 1;
      const nx0 = Math.min(bx0, x);
      const ny0 = Math.min(by0, y);
      const nx1 = Math.max(bx1, x);
      const ny1 = Math.max(by1, y);
      s.bbox = { x: nx0, y: ny0, width: nx1 - nx0 + 1, height: ny1 - ny0 + 1 };
      // Running centroid sums in raw pixel coords; divide after the pass.
      s.centroid.x += x;
      s.centroid.y += y;
    }
  }

  const components: ComponentStats[] = [];
  for (const s of stats.values()) {
    s.centroid.x /= s.area;
    s.centroid.y /= s.area;
    components.push(s);
  }
  components.sort((a, b) => b.area - a.area);
  return { labels, width, height, components };
}
