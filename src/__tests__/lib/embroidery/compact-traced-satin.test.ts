import { compactTracedSatinSvg } from '@/lib/embroidery/compact-traced-satin';
import { digitizeSatinTracedLines } from '@/lib/embroidery/traced-line-satin';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';

const generated = `<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="40mm" viewBox="0 0 100 100" data-source-width="100">
  <g id="engraving-paths">
    <path d="M10 90 V20 H90 V90" fill="none" stroke="#111111"/>
    <path d="M20 90 V30 H80 V90" fill="none" stroke="#111111"/>
    <path d="M10 90 H35" fill="none" stroke="#111111"/>
    <path d="M35 90 H65" fill="none" stroke="#111111"/>
    <path d="M65 90 H90" fill="none" stroke="#111111"/>
    <path d="M50 10 L51 12" fill="none" stroke="#111111"/>
    <path d="M45 60 H46" fill="none" stroke="#111111"/>
    <path d="M42 48 V60" fill="none" stroke="#111111"/>
  </g>
  <g data-text="true"><path d="M5 5 H15" stroke="#222222"/></g>
</svg>`;

it('keeps the building frame and joined base while reducing tiny generated details at 40 mm', () => {
  const compact = compactTracedSatinSvg(generated, 40);
  expect(compact.applied).toBe(true);
  expect(compact.retainedPaths).toBeLessThan(compact.originalPaths);
  expect(compact.svg).toContain('M10 90 L10 20 L90 20 L90 90');
  expect(compact.svg).toContain('M50 10 L51 12');
  expect(compact.svg).not.toContain('M45 60 L46 60');
  expect(compact.svg).toContain('data-text="true"');
  expect(compact.svg).toMatch(/M10 90 L90 90/);
});

it('does not alter larger designs or authored SVG', () => {
  expect(compactTracedSatinSvg(generated, 80).svg).toBe(generated);
  const authored = generated.replace(' data-source-width="100"', '');
  expect(compactTracedSatinSvg(authored, 40).svg).toBe(authored);
});

it('routes through a shared corner without dropping the branch or a nearby parallel rail', () => {
  const junction = `<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="40mm" viewBox="0 0 100 100" data-source-width="100">
    <g id="engraving-paths">
      <path d="M10 20 H50" stroke="#111"/>
      <path d="M50 20 H90" stroke="#111"/>
      <path d="M50 20 V90" stroke="#111"/>
      <path d="M10 25 H90" stroke="#111"/>
    </g>
  </svg>`;
  const result = compactTracedSatinSvg(junction, 40);
  expect(result.applied).toBe(true);
  expect(result.svg).toContain('M10 20 L50 20 L90 20');
  expect(result.svg).toContain('M50 20 L50 90');
  expect(result.svg).toContain('M10 25 L90 25');
});

it('joins a tiny straight trace gap without crossing a separate rail', () => {
  const gaps = `<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="40mm" viewBox="0 0 100 100" data-source-width="100">
    <g id="engraving-paths">
      <path d="M10 20 H50" stroke="#111"/>
      <path d="M50.2 20 H90" stroke="#111"/>
      <path d="M10 25 H90" stroke="#111"/>
    </g>
  </svg>`;
  const result = compactTracedSatinSvg(gaps, 40);
  expect(result.svg).toContain('M10 20 L50.2 20 L90 20');
  expect(result.svg).toContain('M10 25 L90 25');
});

it('does not pull a straight structural line sideways into a nearby edge', () => {
  const neighboringEdge = `<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="40mm" viewBox="0 0 100 100" data-source-width="100">
    <g id="engraving-paths">
      <path d="M20 10 V80" stroke="#111"/>
      <path d="M50 20 V60" stroke="#111"/>
      <path d="M51 62 H90" stroke="#111"/>
      <path d="M80 10 V80" stroke="#111"/>
    </g>
  </svg>`;
  const result = compactTracedSatinSvg(neighboringEdge, 40);
  expect(result.applied).toBe(true);
  expect(result.svg).toContain('M50 20 L50 60');
});

it('keeps a narrow arched opening when its cap attaches to a tall facade wall', () => {
  const facade = `<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="70mm" viewBox="0 0 100 175" data-source-width="100">
    <g id="engraving-paths">
      <path d="M10 10 V160" stroke="#111"/>
      <path d="M10 95 Q12.5 90 15 95" stroke="#111"/>
      <path d="M15 95 V105" stroke="#111"/>
      <path d="M5 160 H95" stroke="#111"/>
    </g>
  </svg>`;
  const result = compactTracedSatinSvg(facade, 40);
  expect(result.applied).toBe(true);
  expect(result.svg).toContain('L15 95 L15 105');
  expect(result.svg).toContain('M10 95');
});

it('uses compact geometry in the satin stitch plan', () => {
  const settings = { ...DEFAULT_EMBROIDERY_SETTINGS, stitchType: 'satin_traced_lines' as const,
    satinLineScope: 'all' as const };
  const full = digitizeSatinTracedLines(generated.replace(' data-source-width="100"', ''), settings, null, 40);
  const compact = digitizeSatinTracedLines(generated, settings, null, 40);
  expect(compact.stitchCount).toBeLessThan(full.stitchCount);
  expect(compact.stitchCount).toBeGreaterThan(0);
  const kept = digitizeSatinTracedLines(generated, { ...settings, satinSmallDesignDetail: 'keep' }, null, 40);
  expect(kept.stitchCount).toBe(full.stitchCount);
});
