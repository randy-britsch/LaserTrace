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
  // fill-rule="evenodd": any sub-path enclosed by another is treated
  // as a hole regardless of winding direction. Lets detectors emit
  // PolygonWithHoles where the outer + holes share orientation.
  return `<path d="${escapeAttr(p.d)}" fill="${color}" fill-rule="evenodd" />`;
}

function emitGroup(layer: LayerDraft): string {
  const attrs = [
    `id="${escapeAttr(layer.id)}"`,
    layer.paths[0]?.strokeOnly
      ? `stroke="${layer.threadColor}" fill="none"`
      : `fill="${layer.threadColor}"`,
    `data-thread-color="${layer.threadColor}"`,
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
