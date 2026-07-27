import {
  addEmbroiderySvgAttribute,
  EMBROIDERY_DETAIL_MODE,
  EMBROIDERY_FILL_MODE,
  EMBROIDERY_SOURCE_REGION_ROLE,
  EMBROIDERY_STITCH_ROLE,
  EMBROIDERY_SVG_ATTR,
  EMBROIDERY_TRACE_MODE,
  hasEmbroiderySvgFlag,
  hasEmbroiderySvgValue,
  isEmbroideryCartoonRenderTraceMode,
  isEmbroideryFillRegionRole,
  isEmbroideryLineworkRole,
  isEmbroiderySourceDetailRole,
  isEmbroiderySolidFillMode,
  isEmbroiderySparseFillMode,
  markCartoonRenderPath,
  markDetailLinePath,
  markSourceRegionGroupPath,
  markSourceRegionPath,
  markStitchRolePath,
} from '@/lib/embroidery-svg-contract';
import { extractPathsWithColors } from '@/lib/processing/stitch-pipeline/svg-parser';

describe('embroidery SVG contract', () => {
  it('emits canonical path attributes that the stitch parser consumes', () => {
    const path = markDetailLinePath(markCartoonRenderPath('<path d="M0 0 L10 0" fill="none" stroke="#060302"/>'));
    const svg = `<svg viewBox="0 0 10 10">${path}</svg>`;

    const [parsed] = extractPathsWithColors(svg);

    expect(path).toContain(`${EMBROIDERY_SVG_ATTR.traceMode}="${EMBROIDERY_TRACE_MODE.cartoonRender}"`);
    expect(path).toContain(`${EMBROIDERY_SVG_ATTR.detailMode}="${EMBROIDERY_DETAIL_MODE.line}"`);
    expect(path).toContain(`${EMBROIDERY_SVG_ATTR.stitchRole}="${EMBROIDERY_STITCH_ROLE.detailLine}"`);
    expect(parsed.traceMode).toBe(EMBROIDERY_TRACE_MODE.cartoonRender);
    expect(parsed.detailMode).toBe('line');
    expect(parsed.stitchRole).toBe(EMBROIDERY_STITCH_ROLE.detailLine);
    expect(parsed.paintType).toBe('stroke');
  });

  it('parses canonical stitch roles as stable semantic path meaning', () => {
    const roles = Object.values(EMBROIDERY_STITCH_ROLE);

    for (const role of roles) {
      const svg = `<svg><path d="M0 0 L1 1" fill="none" stroke="#000000" ${EMBROIDERY_SVG_ATTR.stitchRole}="${role}"/></svg>`;

      expect(extractPathsWithColors(svg)[0].stitchRole).toBe(role);
    }
  });

  it('treats source-outline roles as linework without losing the explicit role', () => {
    const svg = `<svg><path d="M0 0 L1 1" fill="none" stroke="#000000" ${EMBROIDERY_SVG_ATTR.stitchRole}="${EMBROIDERY_STITCH_ROLE.sourceOutline}"/></svg>`;

    const [parsed] = extractPathsWithColors(svg);

    expect(parsed.detailMode).toBe('line');
    expect(parsed.stitchRole).toBe(EMBROIDERY_STITCH_ROLE.sourceOutline);
  });

  it('owns role behavior categories for downstream stitch planning', () => {
    expect(isEmbroideryFillRegionRole(EMBROIDERY_STITCH_ROLE.fillRegion)).toBe(true);
    expect(isEmbroideryFillRegionRole(EMBROIDERY_STITCH_ROLE.underlayFill)).toBe(true);
    expect(isEmbroideryFillRegionRole(EMBROIDERY_STITCH_ROLE.sourceDetail)).toBe(false);
    expect(isEmbroideryLineworkRole(EMBROIDERY_STITCH_ROLE.detailLine)).toBe(true);
    expect(isEmbroideryLineworkRole(EMBROIDERY_STITCH_ROLE.sourceOutline)).toBe(true);
    expect(isEmbroideryLineworkRole(EMBROIDERY_STITCH_ROLE.finalOutline)).toBe(true);
    expect(isEmbroideryLineworkRole(EMBROIDERY_STITCH_ROLE.fillRegion)).toBe(false);
    expect(isEmbroideryLineworkRole(EMBROIDERY_STITCH_ROLE.underlayFill)).toBe(false);
    expect(isEmbroiderySourceDetailRole(EMBROIDERY_STITCH_ROLE.sourceDetail)).toBe(true);
    expect(isEmbroiderySourceDetailRole(EMBROIDERY_STITCH_ROLE.tinyDetail)).toBe(true);
    expect(isEmbroiderySourceDetailRole(EMBROIDERY_STITCH_ROLE.sourceOutline)).toBe(false);
    expect(isEmbroiderySourceDetailRole(EMBROIDERY_STITCH_ROLE.underlayFill)).toBe(false);
    expect(isEmbroiderySourceDetailRole(EMBROIDERY_STITCH_ROLE.detailLine)).toBe(false);
  });

  it('owns fill-mode behavior checks for downstream stitch planning', () => {
    expect(isEmbroiderySolidFillMode(EMBROIDERY_FILL_MODE.solid)).toBe(true);
    expect(isEmbroiderySolidFillMode(EMBROIDERY_FILL_MODE.sparse)).toBe(false);
    expect(isEmbroiderySparseFillMode(EMBROIDERY_FILL_MODE.sparse)).toBe(true);
    expect(isEmbroiderySparseFillMode(EMBROIDERY_FILL_MODE.solid)).toBe(false);
  });

  it('accepts legacy underscore trace-mode values while emitting canonical hyphen values', () => {
    const legacyAttrs = `${EMBROIDERY_SVG_ATTR.traceMode}="cartoon_render" ${EMBROIDERY_SVG_ATTR.fillMode}="${EMBROIDERY_FILL_MODE.solid}"`;

    expect(markCartoonRenderPath('<path d="M0 0"/>')).toContain(`${EMBROIDERY_SVG_ATTR.traceMode}="${EMBROIDERY_TRACE_MODE.cartoonRender}"`);
    expect(hasEmbroiderySvgValue(legacyAttrs, EMBROIDERY_SVG_ATTR.traceMode, EMBROIDERY_TRACE_MODE.cartoonRender)).toBe(true);
    expect(hasEmbroiderySvgValue(legacyAttrs, EMBROIDERY_SVG_ATTR.fillMode, EMBROIDERY_FILL_MODE.solid)).toBe(true);
    expect(isEmbroideryCartoonRenderTraceMode('cartoon_render')).toBe(true);
    expect(isEmbroideryCartoonRenderTraceMode(EMBROIDERY_TRACE_MODE.cartoonRender)).toBe(true);
  });

  it('keeps contract attribute insertion idempotent and parses boolean flags', () => {
    const once = addEmbroiderySvgAttribute('<path data-fill-mode="solid" d="M0 0"/>', EMBROIDERY_SVG_ATTR.fillMode, EMBROIDERY_FILL_MODE.sparse);

    expect(once.match(/data-fill-mode=/g)).toHaveLength(1);
    expect(once).toContain(`${EMBROIDERY_SVG_ATTR.fillMode}="${EMBROIDERY_FILL_MODE.solid}"`);
    expect(hasEmbroiderySvgFlag(`${EMBROIDERY_SVG_ATTR.lineArtSourceInk}="true"`, EMBROIDERY_SVG_ATTR.lineArtSourceInk)).toBe(true);
  });

  it('adds detail mode without replacing an existing semantic stitch role', () => {
    const sourceOutlinePath = markDetailLinePath(
      addEmbroiderySvgAttribute('<path d="M0 0"/>', EMBROIDERY_SVG_ATTR.stitchRole, EMBROIDERY_STITCH_ROLE.sourceOutline),
    );

    expect(sourceOutlinePath).toContain(`${EMBROIDERY_SVG_ATTR.detailMode}="${EMBROIDERY_DETAIL_MODE.line}"`);
    expect(sourceOutlinePath).toContain(`${EMBROIDERY_SVG_ATTR.stitchRole}="${EMBROIDERY_STITCH_ROLE.sourceOutline}"`);
    expect(sourceOutlinePath).not.toContain(`${EMBROIDERY_SVG_ATTR.stitchRole}="${EMBROIDERY_STITCH_ROLE.detailLine}"`);
  });

  it('marks source-region identity separately from stitch behavior', () => {
    const path = markSourceRegionPath(
      markStitchRolePath('<path d="M0 0 L10 0 L10 10 Z"/>', EMBROIDERY_STITCH_ROLE.fillRegion),
      'region-12',
      EMBROIDERY_SOURCE_REGION_ROLE.fill,
    );

    expect(path).toContain(`${EMBROIDERY_SVG_ATTR.sourceRegionId}="region-12"`);
    expect(path).toContain(`${EMBROIDERY_SVG_ATTR.sourceRegionRole}="${EMBROIDERY_SOURCE_REGION_ROLE.fill}"`);
    expect(path).toContain(`${EMBROIDERY_SVG_ATTR.stitchRole}="${EMBROIDERY_STITCH_ROLE.fillRegion}"`);

    const [parsed] = extractPathsWithColors(`<svg viewBox="0 0 10 10">${path}</svg>`);
    expect(parsed.sourceRegionId).toBe('region-12');
    expect(parsed.sourceRegionRole).toBe(EMBROIDERY_SOURCE_REGION_ROLE.fill);
    expect(parsed.stitchRole).toBe(EMBROIDERY_STITCH_ROLE.fillRegion);
  });

  it('marks source-region groups without pretending they are single regions', () => {
    const path = markSourceRegionGroupPath('<path d="M0 0 L10 0 L10 10 Z"/>', ['region-12', 'region-18']);

    expect(path).toContain(`${EMBROIDERY_SVG_ATTR.sourceRegionIds}="region-12 region-18"`);
    expect(path).not.toContain(`${EMBROIDERY_SVG_ATTR.sourceRegionId}="`);

    const [parsed] = extractPathsWithColors(`<svg viewBox="0 0 10 10">${path}</svg>`);
    expect(parsed.sourceRegionId).toBeUndefined();
    expect(parsed.sourceRegionIds).toEqual(['region-12', 'region-18']);
  });

  it('can mark source-region groups with a shared source role', () => {
    const path = markSourceRegionGroupPath(
      '<path d="M0 0 L10 0 L10 10 Z"/>',
      ['region-12', 'region-18'],
      EMBROIDERY_SOURCE_REGION_ROLE.detail,
    );

    expect(path).toContain(`${EMBROIDERY_SVG_ATTR.sourceRegionIds}="region-12 region-18"`);
    expect(path).toContain(`${EMBROIDERY_SVG_ATTR.sourceRegionRole}="${EMBROIDERY_SOURCE_REGION_ROLE.detail}"`);
    expect(path).not.toContain(`${EMBROIDERY_SVG_ATTR.sourceRegionId}="`);

    const [parsed] = extractPathsWithColors(`<svg viewBox="0 0 10 10">${path}</svg>`);
    expect(parsed.sourceRegionId).toBeUndefined();
    expect(parsed.sourceRegionIds).toEqual(['region-12', 'region-18']);
    expect(parsed.sourceRegionRole).toBe(EMBROIDERY_SOURCE_REGION_ROLE.detail);
  });
});
