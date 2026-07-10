import { generateLightBurnProject } from '@/lib/lightburn-export';
import type { LaserRecommendation } from '@/lib/types';

// ─── Helpers ─────────────────────────────────────────────────────────────────

const makeSvg = (groups: { id: string; label: string; paths: string[] }[], w = 200, h = 150): string => {
  const gs = groups.map(g => {
    const pathEls = g.paths.map(d => `<path d="${d}" fill="#000"/>`).join('\n');
    return `<g id="${g.id}" inkscape:groupmode="layer" inkscape:label="${g.label}" opacity="1">\n${pathEls}\n</g>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
${gs}
</svg>`;
};

const makeRec = (power: number, speed: number, passes: number): LaserRecommendation => ({
  power_percent: power,
  speed_mm_min: speed,
  passes,
  confidence: 'calibrated',
});

const singleLayerSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><path d="M10 10L90 10L90 90L10 90Z" fill="#000"/></svg>`;

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('lightburn-export', () => {
  describe('generateLightBurnProject', () => {
    it('generates valid XML with correct root element', () => {
      const result = generateLightBurnProject({
        svgContent: singleLayerSvg,
        profile: 'general',
      });
      expect(result).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(result).toContain('<LightBurnProject');
      expect(result).toContain('FormatVersion="1"');
      expect(result).toContain('</LightBurnProject>');
    });

    it('creates CutSetting for each SVG layer', () => {
      const svg = makeSvg([
        { id: 'layer-1', label: 'Light Pass', paths: ['M0 0L10 0L10 10Z'] },
        { id: 'layer-2', label: 'Mid Tones', paths: ['M20 20L30 20L30 30Z'] },
        { id: 'layer-3', label: 'Deep Pass', paths: ['M40 40L50 40L50 50Z'] },
      ]);
      const result = generateLightBurnProject({
        svgContent: svg,
        profile: 'general',
      });

      // Should have 3 CutSettings
      const cutSettingCount = (result.match(/<CutSetting/g) || []).length;
      expect(cutSettingCount).toBe(3);

      // Each should have correct index
      expect(result).toContain('<index Value="0"/>');
      expect(result).toContain('<index Value="1"/>');
      expect(result).toContain('<index Value="2"/>');
    });

    it('applies falcon recommendations when profile is falcon', () => {
      const svg = makeSvg([
        { id: 'layer-1', label: 'Light', paths: ['M0 0L10 0L10 10Z'] },
      ]);
      const falconRec = makeRec(30, 6000, 1); // 6000 mm/min = 100 mm/s
      const result = generateLightBurnProject({
        svgContent: svg,
        falconRecs: [falconRec],
        generalRecs: [makeRec(15, 800, 1)],
        profile: 'falcon',
      });

      // Power should be 30%
      expect(result).toContain('<maxPower Value="30"/>');
      // Speed should be 100 mm/s (6000/60)
      expect(result).toContain('<speed Value="100"/>');
    });

    it('applies general recommendations when profile is general', () => {
      const svg = makeSvg([
        { id: 'layer-1', label: 'Light', paths: ['M0 0L10 0L10 10Z'] },
      ]);
      const result = generateLightBurnProject({
        svgContent: svg,
        falconRecs: [makeRec(30, 6000, 1)],
        generalRecs: [makeRec(15, 600, 2)],
        profile: 'general',
      });

      // Power should be 15%
      expect(result).toContain('<maxPower Value="15"/>');
      // Speed should be 10 mm/s (600/60)
      expect(result).toContain('<speed Value="10"/>');
      // Passes should be 2
      expect(result).toContain('<numPasses Value="2"/>');
    });

    it('converts speed from mm/min to mm/s correctly', () => {
      const svg = makeSvg([
        { id: 'layer-1', label: 'Test', paths: ['M0 0L10 10'] },
      ]);
      // 3600 mm/min = 60 mm/s
      const result = generateLightBurnProject({
        svgContent: svg,
        generalRecs: [makeRec(50, 3600, 1)],
        profile: 'general',
      });
      expect(result).toContain('<speed Value="60"/>');
    });

    it('falls back to defaults when no recommendations provided', () => {
      const svg = makeSvg([
        { id: 'layer-1', label: 'Layer 1', paths: ['M0 0L10 10'] },
        { id: 'layer-2', label: 'Layer 2', paths: ['M20 20L30 30'] },
      ]);
      const result = generateLightBurnProject({
        svgContent: svg,
        profile: 'general',
      });

      // Should still generate valid XML with CutSettings
      const cutSettingCount = (result.match(/<CutSetting/g) || []).length;
      expect(cutSettingCount).toBe(2);
      // Default power increases per layer
      expect(result).toContain('<maxPower Value="20"/>');
      expect(result).toContain('<maxPower Value="40"/>');
    });

    it('generates Shape elements with CutIndex matching layer', () => {
      const svg = makeSvg([
        { id: 'layer-1', label: 'L1', paths: ['M0 0L10 0L10 10Z'] },
        { id: 'layer-2', label: 'L2', paths: ['M20 20L30 20L30 30Z'] },
      ]);
      const result = generateLightBurnProject({
        svgContent: svg,
        profile: 'general',
      });

      expect(result).toContain('CutIndex="0"');
      expect(result).toContain('CutIndex="1"');
    });

    it('handles single-layer (non-deep-relief) SVGs', () => {
      const result = generateLightBurnProject({
        svgContent: singleLayerSvg,
        profile: 'general',
      });

      const cutSettingCount = (result.match(/<CutSetting/g) || []).length;
      expect(cutSettingCount).toBe(1);
      expect(result).toContain('<Shape Type="Path"');
    });

    it('includes VertList and PrimList in path shapes', () => {
      const result = generateLightBurnProject({
        svgContent: singleLayerSvg,
        profile: 'general',
      });

      expect(result).toContain('<VertList>');
      expect(result).toContain('<PrimList>');
    });

    it('includes Notes with settings summary', () => {
      const svg = makeSvg([
        { id: 'layer-1', label: 'Light Pass', paths: ['M0 0L10 10'] },
      ]);
      const result = generateLightBurnProject({
        svgContent: svg,
        generalRecs: [makeRec(15, 800, 1)],
        profile: 'general',
      });

      expect(result).toContain('<Notes');
      expect(result).toContain('General profile');
      expect(result).toContain('15%');
    });

    it('uses Scan type for fill layers', () => {
      const svg = makeSvg([
        { id: 'layer-1', label: 'Fill Layer', paths: ['M0 0L10 0L10 10Z'] },
      ]);
      const result = generateLightBurnProject({
        svgContent: svg,
        profile: 'general',
      });

      expect(result).toContain('<CutSetting type="Scan">');
      expect(result).toContain('<interval Value="0.1"/>');
    });

    it('includes UIPrefs for optimization', () => {
      const result = generateLightBurnProject({
        svgContent: singleLayerSvg,
        profile: 'general',
      });

      expect(result).toContain('<UIPrefs>');
      expect(result).toContain('<Optimize_ByLayer Value="1"/>');
    });

    it('handles cubic bezier paths (C commands)', () => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><path d="M10 80C20 70 40 70 50 80" fill="none"/></svg>`;
      const result = generateLightBurnProject({
        svgContent: svg,
        profile: 'general',
      });

      // Should have B (bezier) primitives
      expect(result).toContain('<PrimList>');
      expect(result).toMatch(/B\d+ \d+/);
    });

    it('creates closed paths with LineClosed when all segments are lines', () => {
      // Triangle: M → L → L → Z (all lines, closed)
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><path d="M0 0L50 0L25 40Z" fill="#000"/></svg>`;
      const result = generateLightBurnProject({
        svgContent: svg,
        profile: 'general',
      });

      expect(result).toContain('LineClosed');
    });

    it('handles relative commands (m, l, c)', () => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><path d="m10 10l20 0l0 20l-20 0z" fill="#000"/></svg>`;
      const result = generateLightBurnProject({
        svgContent: svg,
        profile: 'general',
      });

      expect(result).toContain('<Shape Type="Path"');
      expect(result).toContain('<VertList>');
    });

    it('escapes XML special characters in layer names', () => {
      const svg = makeSvg([
        { id: 'layer-1', label: 'Power <50% & Speed >100', paths: ['M0 0L10 10'] },
      ]);
      const result = generateLightBurnProject({
        svgContent: svg,
        profile: 'general',
      });

      expect(result).not.toContain('<50%');
      expect(result).toContain('&lt;50%');
      expect(result).toContain('&amp;');
    });
  });
});
