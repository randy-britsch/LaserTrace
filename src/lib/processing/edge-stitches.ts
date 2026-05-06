'use client';

import { STITCH, JUMP, TRIM } from './stitch';
import type { Stitch } from './stitch';

interface Point { x: number; y: number }

const MAX_DIM = 400;
const EDGE_THRESHOLD = 70;
const MIN_PATH_LENGTH = 20;
const SIMPLIFY_TOLERANCE = 3.0;
const RESAMPLE_SPACING = 6.0;
const MAX_EDGE_STITCHES = 3000;

/**
 * Extract architectural edges from a source image and convert them
 * to running stitch paths. Returns stitches in image-pixel coordinates
 * (caller must scale to match the stitch plan's coordinate space).
 */
export async function generateEdgeStitches(
  imageDataUrl: string,
): Promise<{ stitches: Stitch[]; width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const origW = img.naturalWidth;
      const origH = img.naturalHeight;

      const scale = Math.min(1, MAX_DIM / Math.max(origW, origH));
      const pw = Math.round(origW * scale);
      const ph = Math.round(origH * scale);

      const canvas = document.createElement('canvas');
      canvas.width = pw;
      canvas.height = ph;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, pw, ph);

      const imageData = ctx.getImageData(0, 0, pw, ph);
      const raw = edgesToStitches(imageData, pw, ph);

      if (scale !== 1) {
        const inv = 1 / scale;
        for (const s of raw) { s.x *= inv; s.y *= inv; }
      }

      resolve({ stitches: raw, width: origW, height: origH });
    };
    img.onerror = () => resolve({ stitches: [], width: 0, height: 0 });
    img.src = imageDataUrl;
  });
}

function edgesToStitches(imageData: ImageData, w: number, h: number): Stitch[] {
  const px = imageData.data;

  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    gray[i] = 0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2];
  }

  const edgeMag = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const tl = gray[(y - 1) * w + (x - 1)], tc = gray[(y - 1) * w + x], tr = gray[(y - 1) * w + (x + 1)];
      const ml = gray[y * w + (x - 1)], mr = gray[y * w + (x + 1)];
      const bl = gray[(y + 1) * w + (x - 1)], bc = gray[(y + 1) * w + x], br = gray[(y + 1) * w + (x + 1)];
      const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      edgeMag[y * w + x] = Math.sqrt(gx * gx + gy * gy);
    }
  }

  const binary = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    binary[i] = (edgeMag[i] > EDGE_THRESHOLD && px[i * 4 + 3] > 128) ? 1 : 0;
  }

  const visited = new Uint8Array(w * h);
  const dx8 = [-1, 0, 1, -1, 1, -1, 0, 1];
  const dy8 = [-1, -1, -1, 0, 0, 1, 1, 1];
  const paths: Point[][] = [];

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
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
          if (nx < 1 || nx >= w - 1 || ny < 1 || ny >= h - 1) continue;
          const ni = ny * w + nx;
          if (!binary[ni] || visited[ni]) continue;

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
          visited[by * w + bx] = 1;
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

  const processed = paths
    .map(p => douglasPeucker(p, SIMPLIFY_TOLERANCE))
    .map(p => resamplePath(p, RESAMPLE_SPACING))
    .filter(p => p.length >= 2);

  const stitches: Stitch[] = [];
  let stitchCount = 0;
  for (const path of processed) {
    if (stitchCount >= MAX_EDGE_STITCHES) break;
    if (stitches.length > 0) {
      stitches.push({ x: path[0].x, y: path[0].y, cmd: TRIM });
    }
    stitches.push({ x: path[0].x, y: path[0].y, cmd: JUMP });
    for (let i = 0; i < path.length; i++) {
      stitches.push({ x: path[i].x, y: path[i].y, cmd: STITCH });
      stitchCount++;
    }
  }

  return stitches;
}

function douglasPeucker(points: Point[], epsilon: number): Point[] {
  if (points.length <= 2) return points;

  let maxDist = 0;
  let maxIdx = 0;
  const start = points[0];
  const end = points[points.length - 1];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lenSq = dx * dx + dy * dy;

  for (let i = 1; i < points.length - 1; i++) {
    let dist;
    if (lenSq === 0) {
      dist = Math.sqrt((points[i].x - start.x) ** 2 + (points[i].y - start.y) ** 2);
    } else {
      const t = Math.max(0, Math.min(1,
        ((points[i].x - start.x) * dx + (points[i].y - start.y) * dy) / lenSq));
      const projX = start.x + t * dx;
      const projY = start.y + t * dy;
      dist = Math.sqrt((points[i].x - projX) ** 2 + (points[i].y - projY) ** 2);
    }
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = douglasPeucker(points.slice(0, maxIdx + 1), epsilon);
    const right = douglasPeucker(points.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [start, end];
}

function resamplePath(points: Point[], spacing: number): Point[] {
  if (points.length < 2) return points;
  const result: Point[] = [points[0]];
  let accum = 0;

  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    accum += Math.sqrt(dx * dx + dy * dy);
    if (accum >= spacing) {
      result.push(points[i]);
      accum = 0;
    }
  }
  const last = points[points.length - 1];
  if (result.length < 2 || result[result.length - 1] !== last) {
    result.push(last);
  }
  return result;
}
