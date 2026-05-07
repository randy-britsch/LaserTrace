import type { Point } from '../svg-path';

const MIN_PATH_LENGTH = 20;

const dx8 = [-1, 0, 1, -1, 1, -1, 0, 1];
const dy8 = [-1, -1, -1, 0, 0, 1, 1, 1];

export function traceEdgeChains(
  edgeMag: Float32Array,
  width: number,
  height: number,
  threshold: number,
): Point[][] {
  const binary = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    binary[i] = edgeMag[i] > threshold ? 1 : 0;
  }

  const visited = new Uint8Array(width * height);
  const paths: Point[][] = [];

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      if (!binary[idx] || visited[idx]) continue;

      const path: Point[] = [];
      let cx = x, cy = y;
      visited[idx] = 1;
      path.push({ x: cx, y: cy });

      let found = true;
      while (found) {
        found = false;
        let bestScore = -Infinity;
        let bx = cx, by = cy;

        for (let d = 0; d < 8; d++) {
          const nx = cx + dx8[d];
          const ny = cy + dy8[d];
          if (nx < 1 || nx >= width - 1 || ny < 1 || ny >= height - 1) continue;
          const ni = ny * width + nx;
          if (!binary[ni] || visited[ni]) continue;

          // Direction continuation bias for smoother chains
          let score = edgeMag[ni];
          if (path.length >= 2) {
            const prev = path[path.length - 2];
            const dirX = cx - prev.x;
            const dirY = cy - prev.y;
            score += (dirX * dx8[d] + dirY * dy8[d]) * 20;
          }
          if (score > bestScore) {
            bestScore = score;
            bx = nx;
            by = ny;
          }
        }

        if (bestScore > -Infinity) {
          visited[by * width + bx] = 1;
          path.push({ x: bx, y: by });
          cx = bx;
          cy = by;
          found = true;
        }
      }

      if (path.length >= MIN_PATH_LENGTH) {
        paths.push(path);
      }
    }
  }

  return paths;
}
