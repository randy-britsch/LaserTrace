import { adaptSvgToEmbroideryObjects } from '@/lib/embroidery/object-adapter';

const LINE_ART_ANALYSIS = {
  detectedType: 'line-art',
  recommendedPipeline: 'manual-review',
  confidence: 0.72,
  image: {
    width: 1200,
    height: 800,
    hasAlpha: false,
    hasTransparentBackground: false,
  },
  color: {
    estimatedColorCount: 2,
    dominantColors: ['#111111', '#ffffff'],
    hasGradients: false,
    isMostlyMonochrome: true,
  },
  geometry: {
    edgeDensity: 0.18,
    tinyDetailScore: 0.14,
    connectedComponentCount: 1,
  },
  stitchability: {
    score: 68,
    recommendedMinWidthMm: 55,
    warnings: [],
  },
} as const;

const CLEANUP_SVG = `
  <svg viewBox="0 0 40 20" xmlns="http://www.w3.org/2000/svg">
    <path
      id="cleanup-case"
      d="M 0 5 L 4 5 M 4.5 5.1 L 9 5.2 M 10 5 L 11.2 5 M 20 5 L 24 5 M 24.4 5.1 L 29 5.1"
      fill="#111111"
    />
  </svg>
`;

describe('line-art recovery cleanup integration', () => {
  it('reduces recovered running object count after cleanup while preserving line-art recovery', () => {
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: CLEANUP_SVG,
      hoopWidthMm: 40,
      hoopHeightMm: 20,
      mode: 'generic',
      analysis: LINE_ART_ANALYSIS,
    } as never);

    expect(objects.every((object) => object.role === 'running')).toBe(true);
    expect(objects.length).toBe(2);
    expect(objects[0].warnings).toContain('Merged 2 recovered line-art fragments.');
    expect(objects[0].warnings).toContain('Running paths after cleanup: 2');
  });
});