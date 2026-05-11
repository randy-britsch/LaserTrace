const THREAD_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function normalizeThreadColor(color: string): string | null {
  const trimmed = color.trim();
  return THREAD_COLOR_RE.test(trimmed) ? trimmed : null;
}

export function validThreadColors(colors: string[]): string[] {
  return colors
    .map(normalizeThreadColor)
    .filter((color): color is string => color != null);
}

export function singleThreadColor(colors: string[]): string | null {
  const valid = validThreadColors(colors);
  if (valid.length === 0) return null;

  const first = valid[0].toLowerCase();
  return valid.every((color) => color.toLowerCase() === first) ? valid[0] : null;
}

export function hasMultipleThreadColors(colors: string[]): boolean {
  return new Set(validThreadColors(colors).map((color) => color.toLowerCase())).size > 1;
}

export function safeFileName(fileName: string): string {
  const cleaned = fileName.trim().replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'embroidery-design';
}
