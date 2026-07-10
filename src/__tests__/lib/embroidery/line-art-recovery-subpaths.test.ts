import { adaptSvgToEmbroideryObjects } from '@/lib/embroidery/object-adapter';
import { summarizeEmbroideryObjects } from '@/lib/embroidery/stitchability';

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

const MULTI_SUBPATH_OPEN_SVG = `
  <svg viewBox="0 0 80 40" xmlns="http://www.w3.org/2000/svg">
    <path
      id="compound-open"
      d="M 2 8 L 26 8 M 4 18 C 12 12, 22 24, 34 18 M 1 30 L 1.4 30.1 M 48 4 L 58 4 L 58 12 L 48 12 Z"
      fill="#111111"
    />
  </svg>
`;

describe('line-art recovery subpaths', () => {
  it('creates multiple recovered running objects from one svg path', () => {
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: MULTI_SUBPATH_OPEN_SVG,
      hoopWidthMm: 80,
      hoopHeightMm: 40,
      mode: 'generic',
      analysis: LINE_ART_ANALYSIS,
    } as never);

    expect(objects).toHaveLength(2);
    expect(objects.every((object) => object.role === 'running')).toBe(true);
    expect(objects[0].source.kind).toBe('centerline');
    expect(objects[0].source.sourceId).toBe('compound-open:subpath:1');
    expect(objects[1].source.sourceId).toBe('compound-open:subpath:2');
    expect(objects.every((object) => (object.geometry.points?.length ?? 0) >= 2)).toBe(true);

    const summary = summarizeEmbroideryObjects(objects, {
      mode: 'line-running',
    });
    expect(summary.runningCount).toBe(2);
    expect(summary.warnings).toContain('Recovered 2 open line-art subpaths as running stitch candidates.');
    expect(summary.warnings).toContain('Skipped 1 tiny line-art subpaths.');
  });

  it('respects maxRecoveredSubpaths and leaves a warning trail', () => {
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: MULTI_SUBPATH_OPEN_SVG,
      hoopWidthMm: 80,
      hoopHeightMm: 40,
      mode: 'generic',
      analysis: LINE_ART_ANALYSIS,
      recoveryOptions: {
        maxRecoveredSubpaths: 1,
      },
    } as never);

    expect(objects).toHaveLength(1);
    expect(objects[0].role).toBe('running');

    const summary = summarizeEmbroideryObjects(objects, {
      mode: 'line-running',
    });
    expect(summary.warnings).toContain('Line-art recovery reached subpath limit; remaining subpaths were left for review.');
  });
});