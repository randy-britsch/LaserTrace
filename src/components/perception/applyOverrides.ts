/**
 * Pure logic for applying per-layer user overrides to a LayeredSVG.
 *
 * Operates by string-transforming the original `svgXml`:
 *   - swap each <g>'s fill/stroke (and the duplicated per-child fill/stroke)
 *     to the override color
 *   - remove any <g> whose layer is disabled
 *   - reorder the <g> blocks to match the override stitchOrder
 *
 * Returns a fresh LayeredSVG. The original is untouched.
 */

import type { LayeredSVG, LayerMetadata } from '@/lib/perception';
import { EMBROIDERY_SVG_ATTR } from '@/lib/embroidery-svg-contract';

export interface LayerOverride {
  /** New hex thread color, e.g. "#ff0000". Undefined = keep original. */
  threadColor?: string;
  /** New stitch order. Undefined = keep original. */
  stitchOrder?: number;
  /** True = skip this layer in output. Undefined/false = keep. */
  disabled?: boolean;
}

export type OverrideMap = Record<string, LayerOverride>;

/**
 * Strict hex-color guard. Used at the substitution boundary because
 * `applyOverrides` injects the value into an SVG attribute via regex
 * replacement, and `LayeredSvgPreview` renders the result via
 * dangerouslySetInnerHTML. The browser `<input type="color">` element
 * only emits #rrggbb, but we validate here too as defense in depth
 * against tampered overrides arriving from any other source.
 */
export function isValidHexColor(s: unknown): s is string {
  return typeof s === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(s);
}

/** Extract <g id="..."> blocks from an SVG string. */
interface GroupBlock {
  id: string;
  /** Raw `<g ...>…</g>` text (including the opening tag and closing tag). */
  text: string;
  /** Start offset (inclusive) in the original svg string. */
  start: number;
  /** End offset (exclusive). */
  end: number;
}

function findGroups(svgXml: string): GroupBlock[] {
  const out: GroupBlock[] = [];
  const re = /<g\s[^>]*\bid="([^"]+)"[\s\S]*?<\/g>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(svgXml)) !== null) {
    out.push({ id: m[1], text: m[0], start: m.index, end: m.index + m[0].length });
  }
  return out;
}

function recolorGroup(groupText: string, color: string): string {
  const threadColorAttrPattern = new RegExp(`(\\b${EMBROIDERY_SVG_ATTR.threadColor}=)"[^"]+"`, 'g');
  // Group-level fill/stroke
  let out = groupText
    .replace(/(<g[^>]*?\bfill=)"[^"]+"/g, `$1"${color}"`)
    .replace(/(<g[^>]*?\bstroke=)"[^"]+"/g, `$1"${color}"`)
    .replace(threadColorAttrPattern, `$1"${color}"`);
  // Per-path fill/stroke (duplicated by svg-emit)
  out = out
    .replace(/(<path[^>]*\bfill=)"#[0-9a-fA-F]{3,8}"/g, `$1"${color}"`)
    .replace(/(<path[^>]*\bstroke=)"#[0-9a-fA-F]{3,8}"/g, `$1"${color}"`);
  return out;
}

function setStitchOrder(groupText: string, order: number): string {
  return groupText.replace(/(\bdata-stitch-order=)"[^"]+"/g, `$1"${order}"`);
}

export function applyOverrides(layered: LayeredSVG, overrides: OverrideMap): LayeredSVG {
  const groups = findGroups(layered.svgXml);
  if (groups.length === 0) return layered;

  // Header is everything before the first group; footer is everything after the last group.
  const header = layered.svgXml.slice(0, groups[0].start);
  const footer = layered.svgXml.slice(groups[groups.length - 1].end);

  // Build new metadata + transformed group texts, dropping disabled layers.
  const newMetadata: Record<string, LayerMetadata> = {};
  const survivors: Array<{ id: string; order: number; text: string }> = [];

  for (const g of groups) {
    const original = layered.metadata[g.id];
    const override = overrides[g.id] ?? {};
    if (override.disabled) continue;

    // Reject malformed thread colors at the substitution boundary. The
    // override flows into the SVG via regex replacement and the preview
    // renders the result inline — any non-hex value here is a tampered
    // input we should not echo into the document.
    const sanitizedColorOverride = isValidHexColor(override.threadColor)
      ? override.threadColor
      : undefined;
    // Same threat surface for stitchOrder: it flows into a regex
    // substitution. Reject anything that isn't a finite number at runtime
    // (TypeScript prevents this at compile time, but defense in depth).
    const sanitizedOrderOverride =
      typeof override.stitchOrder === 'number' && Number.isFinite(override.stitchOrder)
        ? override.stitchOrder
        : undefined;
    const color = sanitizedColorOverride ?? original?.threadColor ?? '#000000';
    const order = sanitizedOrderOverride ?? original?.stitchOrder ?? 0;

    let text = g.text;
    if (sanitizedColorOverride) text = recolorGroup(text, sanitizedColorOverride);
    if (sanitizedOrderOverride !== undefined) text = setStitchOrder(text, sanitizedOrderOverride);

    survivors.push({ id: g.id, order, text });

    newMetadata[g.id] = {
      id: g.id,
      threadColor: color,
      stitchOrder: order,
      sourceFeatureIds: original?.sourceFeatureIds ?? [],
    };
  }

  // Re-sort by new stitchOrder ascending, then re-stitch the document.
  survivors.sort((a, b) => a.order - b.order);
  const newSvg = header + survivors.map((s) => s.text).join('\n') + footer;

  return {
    svgXml: newSvg,
    metadata: newMetadata,
    category: layered.category,
  };
}
