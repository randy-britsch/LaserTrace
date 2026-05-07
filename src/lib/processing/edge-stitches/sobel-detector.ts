export function imageDataToGrayscale(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Float32Array {
  const gray = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const p = i * 4;
    gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }
  return gray;
}

export function sobelEdgeDetect(
  grayscale: Float32Array,
  width: number,
  height: number,
): Float32Array {
  const edgeMag = new Float32Array(width * height);

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const tl = grayscale[(y - 1) * width + (x - 1)];
      const tc = grayscale[(y - 1) * width + x];
      const tr = grayscale[(y - 1) * width + (x + 1)];
      const ml = grayscale[y * width + (x - 1)];
      const mr = grayscale[y * width + (x + 1)];
      const bl = grayscale[(y + 1) * width + (x - 1)];
      const bc = grayscale[(y + 1) * width + x];
      const br = grayscale[(y + 1) * width + (x + 1)];

      const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      edgeMag[y * width + x] = Math.sqrt(gx * gx + gy * gy);
    }
  }

  return edgeMag;
}
