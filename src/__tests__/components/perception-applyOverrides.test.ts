import { applyOverrides, isValidHexColor, type OverrideMap } from '@/components/perception/applyOverrides';
import type { LayeredSVG } from '@/lib/perception';

function fixture(): LayeredSVG {
  return {
    svgXml:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100mm" height="100mm">\n' +
      '<g id="petals" fill="#c85082" data-thread-color="#c85082" data-stitch-order="10">\n' +
      '  <path d="M0,0 L10,0 Z" fill="#c85082" />\n' +
      '</g>\n' +
      '<g id="center" fill="#fadc32" data-thread-color="#fadc32" data-stitch-order="20">\n' +
      '  <path d="M5,5 L8,8 Z" fill="#fadc32" />\n' +
      '</g>\n' +
      '<g id="stem" stroke="#32a03c" fill="none" data-thread-color="#32a03c" data-stitch-order="5">\n' +
      '  <path d="M50,80 L50,100" stroke="#32a03c" stroke-width="2" fill="none" />\n' +
      '</g>\n' +
      '</svg>',
    metadata: {
      petals: { id: 'petals', threadColor: '#c85082', stitchOrder: 10, sourceFeatureIds: ['petal-0'] },
      center: { id: 'center', threadColor: '#fadc32', stitchOrder: 20, sourceFeatureIds: ['flower-center-0'] },
      stem:   { id: 'stem',   threadColor: '#32a03c', stitchOrder: 5,  sourceFeatureIds: ['stem-0'] },
    },
    category: 'botanical',
  };
}

describe('applyOverrides', () => {
  it('no-op when overrides is empty', () => {
    const out = applyOverrides(fixture(), {});
    expect(out.metadata).toEqual(fixture().metadata);
    // Group order is preserved when no stitchOrder override touches anything.
    expect(out.svgXml).toContain('id="petals"');
    expect(out.svgXml).toContain('id="center"');
    expect(out.svgXml).toContain('id="stem"');
  });

  it('recolors a fill-based layer (group + child path)', () => {
    const overrides: OverrideMap = { petals: { threadColor: '#ff0000' } };
    const out = applyOverrides(fixture(), overrides);
    expect(out.metadata.petals.threadColor).toBe('#ff0000');
    // Group fill + path fill both updated
    expect(out.svgXml).toMatch(/<g id="petals" fill="#ff0000"/);
    expect(out.svgXml).toMatch(/<path[^>]*fill="#ff0000"[^>]*\/>/);
    // data-thread-color attribute also updated
    expect(out.svgXml).toContain('data-thread-color="#ff0000"');
    // No remnants of the original color in the petals group
    expect(out.svgXml.split('<g id="center"')[0]).not.toContain('#c85082');
  });

  it('recolors a stroke-based layer', () => {
    const overrides: OverrideMap = { stem: { threadColor: '#0000ff' } };
    const out = applyOverrides(fixture(), overrides);
    expect(out.metadata.stem.threadColor).toBe('#0000ff');
    expect(out.svgXml).toMatch(/<g id="stem"[^>]*stroke="#0000ff"/);
    expect(out.svgXml).toMatch(/<path d="M50,80 L50,100" stroke="#0000ff"/);
  });

  it('disables a layer (removes its <g> block)', () => {
    const overrides: OverrideMap = { center: { disabled: true } };
    const out = applyOverrides(fixture(), overrides);
    expect(out.metadata.center).toBeUndefined();
    expect(out.svgXml).not.toContain('id="center"');
    expect(out.svgXml).toContain('id="petals"');
    expect(out.svgXml).toContain('id="stem"');
  });

  it('reorders by overridden stitchOrder', () => {
    // Make stem land BETWEEN petals and center (currently stem=5, petals=10, center=20)
    // Move stem to order 15 — should now sit after petals, before center.
    const overrides: OverrideMap = { stem: { stitchOrder: 15 } };
    const out = applyOverrides(fixture(), overrides);
    const petalsIdx = out.svgXml.indexOf('id="petals"');
    const stemIdx = out.svgXml.indexOf('id="stem"');
    const centerIdx = out.svgXml.indexOf('id="center"');
    expect(petalsIdx).toBeLessThan(stemIdx);
    expect(stemIdx).toBeLessThan(centerIdx);
    expect(out.metadata.stem.stitchOrder).toBe(15);
  });

  it('combines color + order + disable on different layers', () => {
    const overrides: OverrideMap = {
      petals: { threadColor: '#aabbcc' },
      stem: { disabled: true },
      center: { stitchOrder: 1 }, // move to the front
    };
    const out = applyOverrides(fixture(), overrides);
    expect(out.metadata.petals.threadColor).toBe('#aabbcc');
    expect(out.metadata.stem).toBeUndefined();
    expect(out.metadata.center.stitchOrder).toBe(1);
    // center now first
    expect(out.svgXml.indexOf('id="center"')).toBeLessThan(out.svgXml.indexOf('id="petals"'));
  });

  it('preserves SVG root attributes (viewBox, width, height)', () => {
    const out = applyOverrides(fixture(), { petals: { threadColor: '#ff0000' } });
    expect(out.svgXml).toContain('viewBox="0 0 100 100"');
    expect(out.svgXml).toContain('width="100mm"');
    expect(out.svgXml).toContain('height="100mm"');
  });

  it('returns the input untouched when svg has no <g> blocks', () => {
    const empty: LayeredSVG = { svgXml: '<svg/>', metadata: {}, category: 'logo' };
    expect(applyOverrides(empty, { x: { threadColor: '#fff' } })).toBe(empty);
  });

  describe('isValidHexColor (security guard)', () => {
    it('accepts well-formed #rrggbb and shorthand', () => {
      expect(isValidHexColor('#ff0000')).toBe(true);
      expect(isValidHexColor('#abc')).toBe(true);
      expect(isValidHexColor('#FFCC00')).toBe(true);
      expect(isValidHexColor('#ff00ff00')).toBe(true); // 8-char w/ alpha
    });

    it('rejects attribute-escape attempts', () => {
      expect(isValidHexColor('" onload="alert(1)')).toBe(false);
      expect(isValidHexColor('#fff"></g><script>x</script>')).toBe(false);
      expect(isValidHexColor('javascript:alert(1)')).toBe(false);
      expect(isValidHexColor('red')).toBe(false);
      expect(isValidHexColor('rgb(255,0,0)')).toBe(false);
      expect(isValidHexColor('')).toBe(false);
      expect(isValidHexColor(undefined)).toBe(false);
      expect(isValidHexColor(null)).toBe(false);
      expect(isValidHexColor(0xff0000)).toBe(false);
    });
  });

  it('silently ignores a malformed threadColor override (keeps original color)', () => {
    const overrides: OverrideMap = {
      petals: { threadColor: '" onload="alert(1)' } as never,
    };
    const out = applyOverrides(fixture(), overrides);
    // Original petals color preserved; no injection in output
    expect(out.metadata.petals.threadColor).toBe('#c85082');
    expect(out.svgXml).not.toContain('onload');
    expect(out.svgXml).not.toContain('alert');
  });
});
