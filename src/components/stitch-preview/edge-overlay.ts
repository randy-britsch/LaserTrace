import type { StitchPlan } from '../../lib/processing/stitch-pipeline/types';
import type { StitchLayout } from '../../lib/stitch-renderer';

export function sobelEdgeDetect(
  imageData: ImageData,
  width: number,
  height: number,
): Uint8ClampedArray {
  const px = imageData.data;
  const gray = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const p = i * 4;
    gray[i] = 0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2];
  }

  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height * 4; i += 4) {
    out[i] = 255; out[i + 1] = 255; out[i + 2] = 255; out[i + 3] = 255;
  }

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const tl = gray[(y - 1) * width + (x - 1)];
      const tc = gray[(y - 1) * width + x];
      const tr = gray[(y - 1) * width + (x + 1)];
      const ml = gray[y * width + (x - 1)];
      const mr = gray[y * width + (x + 1)];
      const bl = gray[(y + 1) * width + (x - 1)];
      const bc = gray[(y + 1) * width + x];
      const br = gray[(y + 1) * width + (x + 1)];

      const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const mag = Math.sqrt(gx * gx + gy * gy);
      const v = Math.max(0, Math.min(255, 255 - mag * 3.5));

      const idx = (y * width + x) * 4;
      out[idx] = v;
      out[idx + 1] = v;
      out[idx + 2] = v;
    }
  }

  return out;
}

function getStitchBounds(plan: StitchPlan): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const block of plan.blocks) {
    for (const s of block.stitches) {
      if (s.x < minX) minX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.x > maxX) maxX = s.x;
      if (s.y > maxY) maxY = s.y;
    }
  }
  return { minX, minY, maxX, maxY };
}

export function renderEdgeOverlay(
  ctx: CanvasRenderingContext2D,
  sourceImageUrl: string,
  plan: StitchPlan,
  layout: StitchLayout,
  canvasWidth: number,
  canvasHeight: number,
  dpr: number,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason); return; }

    const { minX, minY, maxX, maxY } = getStitchBounds(plan);
    const imgX = layout.tx(minX);
    const imgY = layout.ty(minY);
    const imgW = (maxX - minX) * layout.scale;
    const imgH = (maxY - minY) * layout.scale;

    const sourceImg = new Image();

    const onAbort = () => {
      sourceImg.src = '';
      reject(signal!.reason);
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    sourceImg.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) { reject(signal.reason); return; }

      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = canvasWidth * dpr;
      maskCanvas.height = canvasHeight * dpr;
      const mctx = maskCanvas.getContext('2d')!;

      mctx.filter = 'grayscale(1) contrast(1.5)';
      mctx.drawImage(sourceImg, imgX * dpr, imgY * dpr, imgW * dpr, imgH * dpr);
      mctx.filter = 'none';

      const srcData = mctx.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
      const edgePixels = sobelEdgeDetect(srcData, maskCanvas.width, maskCanvas.height);

      const edgeOut = mctx.createImageData(maskCanvas.width, maskCanvas.height);
      edgeOut.data.set(edgePixels);
      mctx.putImageData(edgeOut, 0, 0);

      // Mask edges to source image silhouette
      const silCanvas = document.createElement('canvas');
      silCanvas.width = maskCanvas.width;
      silCanvas.height = maskCanvas.height;
      const sctx = silCanvas.getContext('2d')!;
      sctx.drawImage(sourceImg, imgX * dpr, imgY * dpr, imgW * dpr, imgH * dpr);
      mctx.globalCompositeOperation = 'destination-in';
      mctx.drawImage(silCanvas, 0, 0);

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = 0.25;
      ctx.drawImage(maskCanvas, 0, 0);
      ctx.restore();

      resolve();
    };

    sourceImg.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    };

    sourceImg.src = sourceImageUrl;
  });
}
