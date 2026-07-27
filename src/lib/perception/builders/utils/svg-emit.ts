/**
 * Emit a LayeredSVG from per-layer drafts. Two invariants:
 *
 *   1. Group fill duplicated onto every child <path>. The existing
 *      stitch-pipeline parser uses flat regex on <path> and does not
 *      resolve <g> attribute inheritance — duplication is the cheapest
 *      way to keep it working without changing the parser.
 *
 *   2. Groups emitted in stitchOrder ascending (lower first). Because
 *      the parser ignores group attributes, document order is the only
 *      stitch-order signal it sees. Sorting here pins the contract.
 */

import type { Category } from '../../types/category';
import type { LayerMetadata, LayeredSVG } from '../types';
import { EMBROIDERY_SVG_ATTR } from '../../../embroidery-svg-contract';

export interface PathDraft {
  /** SVG path "d" attribute value. */
  d: string;
  /** If true, this path uses stroke (no fill). Defaults to fill. */
  strokeOnly?: boolean;
  /** Stroke width in user-space units. Ignored when strokeOnly is false. */
  strokeWidth?: number;
}

export interface LayerDraft {
  id: string;
  threadColor: string;
  stitchOrder: number;
  sourceFeatureIds: string[];
  paths: PathDraft[];
}

export interface ImageDims {
  widthPx: number;
  heightPx: number;
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function emitPath(p: PathDraft, color: string): string {
  if (p.strokeOnly) {
    const sw = p.strokeWidth ?? 1;
    return `<path d="${escapeAttr(p.d)}" stroke="${color}" stroke-width="${sw}" fill="none" />`;
  }
  // fill-rule="evenodd" only when the path actually contains multiple
  // sub-paths (outer + holes). Heuristic: count "M" commands. A single
  // sub-path uses default nonzero — important for Douglas-Peucker-
  // simplified outlines which can have spurious self-intersections
  // that evenodd would turn into phantom cutouts.
  const subPaths = (p.d.match(/M/g) ?? []).length;
  const fillRule = subPaths > 1 ? ' fill-rule="evenodd"' : '';
  return `<path d="${escapeAttr(p.d)}" fill="${color}"${fillRule} />`;
}

function emitGroup(layer: LayerDraft): string {
  const attrs = [
    `id="${escapeAttr(layer.id)}"`,
    layer.paths[0]?.strokeOnly
      ? `stroke="${layer.threadColor}" fill="none"`
      : `fill="${layer.threadColor}"`,
    `${EMBROIDERY_SVG_ATTR.threadColor}="${layer.threadColor}"`,
    `data-stitch-order="${layer.stitchOrder}"`,
  ];
  const pathsXml = layer.paths.map((p) => emitPath(p, layer.threadColor)).join('\n  ');
  return `<g ${attrs.join(' ')}>\n  ${pathsXml}\n</g>`;
}

export function emitLayeredSvg(
  layers: readonly LayerDraft[],
  imageDims: ImageDims,
  hoopMm: { widthMm: number; heightMm: number },
  category: Category,
): LayeredSVG {
  const nonEmpty = layers.filter((l) => l.paths.length > 0);
  const sorted = [...nonEmpty].sort((a, b) => a.stitchOrder - b.stitchOrder);

  const groupsXml = sorted.map(emitGroup).join('\n');
  const svgXml =
    `<svg xmlns="http://www.w3.org/2000/svg" ` +
    `viewBox="0 0 ${imageDims.widthPx} ${imageDims.heightPx}" ` +
    `width="${hoopMm.widthMm}mm" height="${hoopMm.heightMm}mm">\n` +
    `${groupsXml}\n` +
    `</svg>`;

  const metadata: Record<string, LayerMetadata> = {};
  for (const l of sorted) {
    metadata[l.id] = {
      id: l.id,
      threadColor: l.threadColor,
      stitchOrder: l.stitchOrder,
      sourceFeatureIds: l.sourceFeatureIds,
    };
  }

  return { svgXml, metadata, category };
}
