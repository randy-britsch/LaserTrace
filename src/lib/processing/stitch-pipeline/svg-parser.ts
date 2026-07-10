import type { SvgGeometry, SvgPathData } from './types';

const CSS_NAMED_COLORS: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000',
  blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', purple: '#800080',
  gray: '#808080', grey: '#808080', navy: '#000080', maroon: '#800000',
  silver: '#c0c0c0', aqua: '#00ffff', fuchsia: '#ff00ff', lime: '#00ff00',
  teal: '#008080', olive: '#808000',
};

function normalizeColor(raw: string): string {
  return CSS_NAMED_COLORS[raw.toLowerCase()] ?? raw;
}

export function parseSvgGeometry(svgContent: string): SvgGeometry {
  const rootMatch = svgContent.match(/<svg\b([^>]*)>/i);
  const attrs = rootMatch?.[1] ?? '';

  const vbMatch = attrs.match(/viewBox\s*=\s*["']([^"']*)["']/i);
  const wMatch = attrs.match(/width\s*=\s*["']([\d.]+)\s*(mm|px|pt|in|cm|%)?["']/i);
  const hMatch = attrs.match(/height\s*=\s*["']([\d.]+)\s*(mm|px|pt|in|cm|%)?["']/i);

  let vbX = 0, vbY = 0, vbW = 100, vbH = 100;
  if (vbMatch) {
    const parts = vbMatch[1].trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      [vbX, vbY, vbW, vbH] = parts;
    }
  }

  const physicalWidth = wMatch ? parseFloat(wMatch[1]) : vbW;
  const physicalHeight = hMatch ? parseFloat(hMatch[1]) : vbH;

  return {
    viewBoxWidth: vbW,
    viewBoxHeight: vbH,
    physicalWidth,
    physicalHeight,
    offsetX: vbX,
    offsetY: vbY,
  };
}

export function extractPathsWithColors(svgContent: string): SvgPathData[] {
  const pathRegex = /<path\b([^>]*)\/?\s*>/gi;
  const results: SvgPathData[] = [];
  let match;

  while ((match = pathRegex.exec(svgContent)) !== null) {
    const attrs = match[1];
    const dMatch = attrs.match(/\bd\s*=\s*"([^"]*)"/i);
    if (!dMatch || !dMatch[1].trim()) continue;

    const fillAttr = attrs.match(/fill\s*=\s*"([^"]*)"/i);
    const strokeAttr = attrs.match(/stroke\s*=\s*"([^"]*)"/i);
    const styleAttr = attrs.match(/style\s*=\s*"([^"]*)"/i);

    let color = '';
    let paintType: SvgPathData['paintType'] = 'unknown';

    if (fillAttr && fillAttr[1] !== 'none') {
      color = fillAttr[1];
      paintType = 'fill';
    } else if (strokeAttr && strokeAttr[1] !== 'none') {
      color = strokeAttr[1];
      paintType = 'stroke';
    }

    // Fall back to inline style parsing if attributes didn't yield a color
    if (!color && styleAttr) {
      const style = styleAttr[1];
      const styleFill = style.match(/(?:^|;)\s*fill\s*:\s*([^;]+)/i);
      const styleStroke = style.match(/(?:^|;)\s*stroke\s*:\s*([^;]+)/i);
      const fillVal = styleFill?.[1]?.trim();
      const strokeVal = styleStroke?.[1]?.trim();

      if (fillVal && fillVal !== 'none') {
        color = fillVal;
        paintType = 'fill';
      } else if (strokeVal && strokeVal !== 'none') {
        color = strokeVal;
        paintType = 'stroke';
      }
    }

    if (!color) {
      color = '#000000';
    }

    const isText = /data-text\s*=\s*"true"/i.test(attrs);
    const hasSolidFillMode = /data-fill-mode\s*=\s*"solid"/i.test(attrs)
      || /data-solid-fill\s*=\s*"true"/i.test(attrs);
    const hasSparseFillMode = /data-fill-mode\s*=\s*"sparse"/i.test(attrs)
      || /data-sparse-fill\s*=\s*"true"/i.test(attrs);
    const hasLineArtFillOverlay = /data-line-art-fill-overlay\s*=\s*"true"/i.test(attrs);
    const hasLineArtSourceInk = /data-line-art-source-ink\s*=\s*"true"/i.test(attrs);
    const hasDetailLineMode = /data-detail-mode\s*=\s*"line"/i.test(attrs)
      || /data-stitch-role\s*=\s*"detail-line"/i.test(attrs);
    const hasCartoonTraceMode = /data-trace-mode\s*=\s*"cartoon[_-]render"/i.test(attrs);
    results.push({
      d: dMatch[1],
      color: normalizeColor(color),
      paintType,
      isText: isText || undefined,
      fillMode: hasSolidFillMode || hasLineArtSourceInk ? 'solid' : hasSparseFillMode ? 'sparse' : undefined,
      lineArtFillOverlay: hasLineArtFillOverlay || undefined,
      lineArtSourceInk: hasLineArtSourceInk || undefined,
      detailMode: hasDetailLineMode ? 'line' : undefined,
      traceMode: hasCartoonTraceMode ? 'cartoon_render' : undefined,
    });
  }

  return results;
}
