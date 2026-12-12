const MAX_TRACE_DIMENSION = 2048;
const MIN_SEPARATION_SCORE = 0.85;
const MAX_MIDTONE_RATIO = 0.1;
const MIN_FOREGROUND_RATIO = 0.005;
const MAX_FOREGROUND_RATIO = 0.78;

/**
 * Flatten layered grayscale SVG artwork into one traced foreground shape.
 * This turns light knockout paths into real holes in the dark base instead of
 * stitching the base underneath them and then dropping the light overlay.
 */
export async function compositeMonochromeSvgForEmbroidery(svg: string): Promise<string | null> {
  if (!hasOnlyNeutralPaints(svg)) return null;

  const sharp = (await import('sharp')).default;
  let raster: { data: Buffer; info: { width: number; height: number; channels: number } };
  try {
    raster = await sharp(Buffer.from(svg), { density: 144 })
      .resize({ width: MAX_TRACE_DIMENSION, height: MAX_TRACE_DIMENSION, fit: 'inside' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
  } catch {
    return null;
  }

  const { data, info } = raster;
  if (info.width < 16 || info.height < 16 || info.channels < 4) return null;

  const luminance = new Uint8Array(info.width * info.height);
  const histogram = new Uint32Array(256);
  const edgeSamples: number[] = [];
  let transparentEdges = 0;
  let totalEdges = 0;

  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      const pixel = y * info.width + x;
      const offset = pixel * info.channels;
      const alpha = data[offset + 3];
      const value = Math.round(data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114);
      luminance[pixel] = value;
      if (alpha >= 240) histogram[value] += 1;

      if (x === 0 || y === 0 || x === info.width - 1 || y === info.height - 1) {
        totalEdges += 1;
        if (alpha < 32) transparentEdges += 1;
        else if (alpha >= 240) edgeSamples.push(value);
      }
    }
  }

  if (totalEdges === 0) return null;
  const transparentCanvas = transparentEdges / totalEdges > 0.25;
  if (!transparentCanvas && edgeSamples.length === 0) return null;
  edgeSamples.sort((a, b) => a - b);
  const backgroundLuminance = edgeSamples[Math.floor(edgeSamples.length / 2)];
  const threshold = findOtsuThreshold(histogram);
  if (!threshold || threshold.separation < MIN_SEPARATION_SCORE || threshold.midtoneRatio > MAX_MIDTONE_RATIO) return null;

  let foregroundIsDark: boolean;
  if (transparentCanvas) {
    let darkPixels = 0;
    let lightPixels = 0;
    for (let value = 0; value < histogram.length; value += 1) {
      if (value <= threshold.value) darkPixels += histogram[value];
      else lightPixels += histogram[value];
    }
    foregroundIsDark = darkPixels >= lightPixels;
  } else {
    foregroundIsDark = backgroundLuminance > threshold.value;
    const edgeBackgroundPixels = edgeSamples.filter((value) => (
      foregroundIsDark ? value > threshold.value : value <= threshold.value
    )).length;
    if (edgeBackgroundPixels / edgeSamples.length < 0.75) return null;
  }

  const binaryPixels = Buffer.alloc(luminance.length);
  let foregroundCount = 0;
  for (let index = 0; index < luminance.length; index += 1) {
    const alpha = data[index * info.channels + 3];
    if (alpha < 32) {
      binaryPixels[index] = 255;
      continue;
    }
    const isForeground = foregroundIsDark
      ? luminance[index] <= threshold.value
      : luminance[index] > threshold.value;
    if (isForeground) {
      binaryPixels[index] = 0;
      foregroundCount += 1;
    } else {
      binaryPixels[index] = 255;
    }
  }

  const foregroundRatio = foregroundCount / luminance.length;
  if (foregroundRatio < MIN_FOREGROUND_RATIO || foregroundRatio > MAX_FOREGROUND_RATIO) return null;

  const binaryPng = await sharp(binaryPixels, {
    raw: { width: info.width, height: info.height, channels: 1 },
  }).png().toBuffer();
  const tracedSvg = await traceBinaryMask(binaryPng);
  if (!tracedSvg) return null;
  const pathData = tracedSvg.match(/<path\b[^>]*\bd=(['"])([\s\S]*?)\1/i)?.[2];
  if (!pathData) return null;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${info.width}" height="${info.height}" viewBox="0 0 ${info.width} ${info.height}"><path d="${pathData}" fill="#000000" fill-rule="evenodd"/></svg>`;
}

function hasOnlyNeutralPaints(svg: string): boolean {
  const attributePaints = [...svg.matchAll(/\b(?:fill|stroke)\s*=\s*(['"])(.*?)\1/gi)]
    .map((match) => match[2]);
  const stylePaints = [...svg.matchAll(/\bstyle\s*=\s*(['"])(.*?)\1/gi)]
    .flatMap((match) => [...match[2].matchAll(/(?:^|;)\s*(?:fill|stroke)\s*:\s*([^;]+)/gi)].map((paint) => paint[1]));
  const paintValues = [...attributePaints, ...stylePaints]
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value && value !== 'none' && value !== 'transparent');
  if (paintValues.length === 0) return false;
  return paintValues.every(isNeutralPaint);
}

function isNeutralPaint(value: string): boolean {
  if (value === 'black' || value === 'white' || value === 'gray' || value === 'grey') return true;
  const hex = value.match(/^#([\da-f]{3}|[\da-f]{6})(?:[\da-f]{2})?$/i)?.[1];
  if (hex) {
    const channels = hex.length === 3
      ? [...hex].map((channel) => Number.parseInt(channel + channel, 16))
      : [0, 2, 4].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
    return Math.max(...channels) - Math.min(...channels) <= 8;
  }
  const rgb = value.match(/^rgba?\(\s*([\d.]+)%?\s*,\s*([\d.]+)%?\s*,\s*([\d.]+)%?/i);
  if (!rgb) return false;
  const channels = rgb.slice(1, 4).map(Number);
  return Math.max(...channels) - Math.min(...channels) <= 8;
}

function findOtsuThreshold(histogram: Uint32Array): { value: number; separation: number; midtoneRatio: number } | null {
  const total = histogram.reduce((sum, count) => sum + count, 0);
  if (total === 0) return null;
  let weightedTotal = 0;
  for (let value = 0; value < histogram.length; value += 1) weightedTotal += value * histogram[value];
  const mean = weightedTotal / total;
  let totalVariance = 0;
  let midtoneCount = 0;
  for (let value = 0; value < histogram.length; value += 1) {
    totalVariance += histogram[value] * (value - mean) ** 2;
    if (value >= 35 && value <= 220) midtoneCount += histogram[value];
  }
  if (totalVariance <= 0) return null;

  let backgroundWeight = 0;
  let backgroundTotal = 0;
  let bestValue = 0;
  let bestVariance = 0;
  for (let value = 0; value < histogram.length - 1; value += 1) {
    backgroundWeight += histogram[value];
    backgroundTotal += value * histogram[value];
    const foregroundWeight = total - backgroundWeight;
    if (backgroundWeight === 0 || foregroundWeight === 0) continue;
    const backgroundMean = backgroundTotal / backgroundWeight;
    const foregroundMean = (weightedTotal - backgroundTotal) / foregroundWeight;
    const betweenVariance = backgroundWeight * foregroundWeight * (backgroundMean - foregroundMean) ** 2;
    if (betweenVariance > bestVariance) {
      bestVariance = betweenVariance;
      bestValue = value;
    }
  }
  return {
    value: bestValue,
    separation: bestVariance / (totalVariance * total),
    midtoneRatio: midtoneCount / total,
  };
}

async function traceBinaryMask(png: Buffer): Promise<string | null> {
  const imported = await import('potrace');
  const potrace = (imported as unknown as { default?: typeof imported }).default ?? imported;
  return new Promise((resolve) => {
    potrace.trace(png, {
      threshold: 128,
      turdSize: 1,
      alphaMax: 0.25,
      optTolerance: 0.15,
      color: '#000000',
      background: 'transparent',
      turnPolicy: 'minority',
    }, (error: Error | null, tracedSvg: string) => resolve(error ? null : tracedSvg));
  });
}
