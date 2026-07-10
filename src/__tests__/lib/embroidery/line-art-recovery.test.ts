import { adaptSvgToEmbroideryObjects } from '@/lib/embroidery/object-adapter';
import { summarizeEmbroideryObjects } from '@/lib/embroidery/stitchability';
import { createStitchPlan } from '@/lib/embroidery/plan-stitches';
import { generateStitchCoordinates } from '@/lib/embroidery/generate-coordinates';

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

const OPEN_LINE_LIKE_SVG = `
  <svg viewBox="0 0 120 40" xmlns="http://www.w3.org/2000/svg">
    <path id="temple-line" d="M 5 20 L 20 18 L 40 19 L 60 17 L 82 18 L 110 20" fill="#111111"/>
  </svg>
`;

const LARGE_AMBIGUOUS_OPEN_SVG = `
  <svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">
    <path id="ambiguous-open" d="M 10 10 L 90 12 L 100 50 L 70 95 L 22 108" fill="#111111"/>
  </svg>
`;

const TINY_OPEN_SVG = `
  <svg viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg">
    <path id="tiny-open" d="M 1 1 L 1.5 1.1 L 2 1" fill="#111111"/>
  </svg>
`;

describe('line-art recovery', () => {
  it('recovers manual-review line-art-like open paths into running objects', () => {
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: OPEN_LINE_LIKE_SVG,
      hoopWidthMm: 120,
      hoopHeightMm: 40,
      mode: 'generic',
      analysis: LINE_ART_ANALYSIS,
    } as never);

    expect(objects).toHaveLength(1);
    expect(objects[0].role).toBe('running');

    const summary = summarizeEmbroideryObjects(objects, {
      mode: 'line-running',
    });
    expect(summary.runningCount).toBeGreaterThan(0);
    expect(summary.warnings).toContain('1 open line-art paths were recovered as running stitches.');
  });

  it('produces coordinate output for recovered line-art geometry', () => {
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: OPEN_LINE_LIKE_SVG,
      hoopWidthMm: 120,
      hoopHeightMm: 40,
      mode: 'generic',
      analysis: LINE_ART_ANALYSIS,
    } as never);

    const plan = createStitchPlan(objects, {
      widthMm: 120,
      heightMm: 40,
      trimDistanceMm: 8,
      groupByColor: true,
    });
    const coordinatePlan = generateStitchCoordinates(plan, {
      defaultRunningStitchLengthMm: 2.5,
    });

    expect(plan.summary.runningCount).toBeGreaterThan(0);
    expect(coordinatePlan.summary.stitchCount).toBeGreaterThan(0);
  });

  it('keeps large ambiguous open paths in review', () => {
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: LARGE_AMBIGUOUS_OPEN_SVG,
      hoopWidthMm: 120,
      hoopHeightMm: 120,
      mode: 'generic',
      analysis: LINE_ART_ANALYSIS,
    } as never);

    expect(objects).toHaveLength(1);
    expect(objects[0].role).toBe('review');
    expect(objects[0].recovery).toBeUndefined();
  });

  it('does not recover tiny open specks as running geometry', () => {
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: TINY_OPEN_SVG,
      hoopWidthMm: 10,
      hoopHeightMm: 10,
      mode: 'generic',
      analysis: LINE_ART_ANALYSIS,
    } as never);

    expect(objects).toHaveLength(1);
    expect(objects[0].role).toBe('ignore');
    expect(objects[0].recovery).toBeUndefined();
  });
});