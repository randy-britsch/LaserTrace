export const EMBROIDERY_SVG_ATTR = {
  traceMode: 'data-trace-mode',
  traceProfile: 'data-trace-profile',
  fillMode: 'data-fill-mode',
  detailMode: 'data-detail-mode',
  stitchRole: 'data-stitch-role',
  threadColor: 'data-thread-color',
  threadOrder: 'data-thread-order',
  sourceColorRamp: 'data-source-color-ramp',
  solidFill: 'data-solid-fill',
  sparseFill: 'data-sparse-fill',
  lineArtFillOverlay: 'data-line-art-fill-overlay',
  lineArtSourceInk: 'data-line-art-source-ink',
  sourceRegionId: 'data-source-region-id',
  sourceRegionIds: 'data-source-region-ids',
  sourceRegionRole: 'data-source-region-role',
  sourceOutlineWidth: 'data-source-outline-width',
} as const;

export const EMBROIDERY_TRACE_PROFILE = {
  flatOutlinedIllustration: 'flat-outlined-illustration',
} as const;

export const EMBROIDERY_TRACE_MODE = {
  cartoonRender: 'cartoon-render',
  sourceDetail: 'source-detail',
} as const;

export const EMBROIDERY_FILL_MODE = {
  solid: 'solid',
  sparse: 'sparse',
} as const;

export const EMBROIDERY_DETAIL_MODE = {
  line: 'line',
} as const;

export const EMBROIDERY_STITCH_ROLE = {
  fillRegion: 'fill-region',
  underlayFill: 'underlay-fill',
  detailLine: 'detail-line',
  finalOutline: 'final-outline',
  tinyDetail: 'tiny-detail',
  sourceOutline: 'source-outline',
  sourceDetail: 'source-detail',
} as const;

export const EMBROIDERY_SOURCE_REGION_ROLE = {
  background: 'background',
  fill: 'fill',
  detail: 'detail',
  outline: 'outline',
  highlight: 'highlight',
  suppress: 'suppress',
} as const;

export type EmbroiderySvgFillMode = typeof EMBROIDERY_FILL_MODE[keyof typeof EMBROIDERY_FILL_MODE];
export type EmbroiderySvgTraceMode = typeof EMBROIDERY_TRACE_MODE[keyof typeof EMBROIDERY_TRACE_MODE];
export type EmbroiderySvgTraceModeCompat = EmbroiderySvgTraceMode | 'cartoon_render';
export type EmbroiderySvgStitchRole = typeof EMBROIDERY_STITCH_ROLE[keyof typeof EMBROIDERY_STITCH_ROLE];
export type EmbroiderySvgSourceRegionRole = typeof EMBROIDERY_SOURCE_REGION_ROLE[keyof typeof EMBROIDERY_SOURCE_REGION_ROLE];

export function addEmbroiderySvgAttribute(pathElement: string, name: string, value: string): string {
  if (pathElement.includes(`${name}=`)) return pathElement;
  return pathElement.replace('<path', `<path ${name}="${value}"`);
}

export function hasEmbroiderySvgFlag(attrs: string, name: string): boolean {
  return new RegExp(`${escapeRegExp(name)}\\s*=\\s*"true"`, 'i').test(attrs);
}

export function hasEmbroiderySvgValue(attrs: string, name: string, value: string): boolean {
  const escapedValue = escapeRegExp(value).replace(/-/g, '[-_]');
  return new RegExp(`${escapeRegExp(name)}\\s*=\\s*"${escapedValue}"`, 'i').test(attrs);
}

export function isEmbroideryFillRegionRole(role: EmbroiderySvgStitchRole | undefined): boolean {
  return role === EMBROIDERY_STITCH_ROLE.fillRegion
    || role === EMBROIDERY_STITCH_ROLE.underlayFill;
}

export function isEmbroideryLineworkRole(role: EmbroiderySvgStitchRole | undefined): boolean {
  return role === EMBROIDERY_STITCH_ROLE.detailLine
    || role === EMBROIDERY_STITCH_ROLE.sourceOutline
    || role === EMBROIDERY_STITCH_ROLE.finalOutline;
}

export function isEmbroiderySourceOutlineRole(role: EmbroiderySvgStitchRole | undefined): boolean {
  return role === EMBROIDERY_STITCH_ROLE.sourceOutline;
}

export function isEmbroiderySourceDetailRole(role: EmbroiderySvgStitchRole | undefined): boolean {
  return role === EMBROIDERY_STITCH_ROLE.sourceDetail
    || role === EMBROIDERY_STITCH_ROLE.tinyDetail;
}

export function isEmbroideryCartoonRenderTraceMode(traceMode: EmbroiderySvgTraceModeCompat | undefined): boolean {
  return traceMode === EMBROIDERY_TRACE_MODE.cartoonRender || traceMode === 'cartoon_render';
}

export function isEmbroiderySolidFillMode(fillMode: EmbroiderySvgFillMode | undefined): boolean {
  return fillMode === EMBROIDERY_FILL_MODE.solid;
}

export function isEmbroiderySparseFillMode(fillMode: EmbroiderySvgFillMode | undefined): boolean {
  return fillMode === EMBROIDERY_FILL_MODE.sparse;
}

export function markCartoonRenderPath(pathElement: string): string {
  return addEmbroiderySvgAttribute(pathElement, EMBROIDERY_SVG_ATTR.traceMode, EMBROIDERY_TRACE_MODE.cartoonRender);
}

export function markSourceDetailPath(pathElement: string): string {
  return addEmbroiderySvgAttribute(pathElement, EMBROIDERY_SVG_ATTR.traceMode, EMBROIDERY_TRACE_MODE.sourceDetail);
}

export function markStitchRolePath(pathElement: string, role: EmbroiderySvgStitchRole): string {
  return addEmbroiderySvgAttribute(pathElement, EMBROIDERY_SVG_ATTR.stitchRole, role);
}

export function markSourceRegionPath(
  pathElement: string,
  regionId: string,
  role: EmbroiderySvgSourceRegionRole,
): string {
  return addEmbroiderySvgAttribute(
    addEmbroiderySvgAttribute(pathElement, EMBROIDERY_SVG_ATTR.sourceRegionId, regionId),
    EMBROIDERY_SVG_ATTR.sourceRegionRole,
    role,
  );
}

export function markSourceRegionGroupPath(
  pathElement: string,
  regionIds: readonly string[],
  role?: EmbroiderySvgSourceRegionRole,
): string {
  const groupedPath = addEmbroiderySvgAttribute(pathElement, EMBROIDERY_SVG_ATTR.sourceRegionIds, regionIds.join(' '));
  return role
    ? addEmbroiderySvgAttribute(groupedPath, EMBROIDERY_SVG_ATTR.sourceRegionRole, role)
    : groupedPath;
}

export function markDetailLinePath(pathElement: string): string {
  return markStitchRolePath(
    addEmbroiderySvgAttribute(pathElement, EMBROIDERY_SVG_ATTR.detailMode, EMBROIDERY_DETAIL_MODE.line),
    EMBROIDERY_STITCH_ROLE.detailLine,
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
