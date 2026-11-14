import sharp from 'sharp';

/** Pick the main visible ink color, ignoring white fabric and antialiasing. */
export async function dominantLineColor(image: Buffer): Promise<string | null> {
  const { data, info } = await sharp(image)
    .resize({ width: 256, height: 256, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>();

  for (let index = 0; index < info.width * info.height; index++) {
    const r = data[index * info.channels];
    const g = data[index * info.channels + 1];
    const b = data[index * info.channels + 2];
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (luminance > 185 && chroma < 80) continue;
    const key = (Math.floor(r / 32) << 8) | (Math.floor(g / 32) << 4) | Math.floor(b / 32);
    const bucket = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    bucket.count++;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    buckets.set(key, bucket);
  }

  const best = [...buckets.values()].sort((a, b) => b.count - a.count)[0];
  if (!best || best.count < 8) return null;
  const hex = (value: number) => Math.round(value / best.count).toString(16).padStart(2, '0');
  return `#${hex(best.r)}${hex(best.g)}${hex(best.b)}`;
}
