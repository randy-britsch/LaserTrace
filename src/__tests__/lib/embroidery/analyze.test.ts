import sharp from 'sharp';
import { analyzeEmbroideryImage, classifyEmbroideryMetrics, createEmbroideryAnalysis } from '@/lib/embroidery/analyze';
import type { EmbroideryImageMetrics } from '@/lib/embroidery/types';

function makeMetrics(overrides: Partial<EmbroideryImageMetrics> = {}): EmbroideryImageMetrics {
  return {
    width: 400,
    height: 300,
    format: 'png',
    hasAlpha: false,
    hasTransparentBackground: false,
    estimatedColorCount: 8,
    dominantColors: ['#111111', '#eeeeee'],
    hasGradients: false,
    isMostlyMonochrome: false,
    edgeDensity: 0.08,
    tinyDetailScore: 0.2,
    connectedComponentCount: 20,
    dominantColorCount: 6,
    largeFlatRegionRatio: 0.34,
    gradientScore: 0.48,
    textOrMarkLikeShapeCount: 4,
    aspectRatio: 400 / 300,
    nearWhiteRatio: 0,
    ...overrides,
  };
}

describe('embroidery analyzer classifier', () => {
  it('routes bold multicolor lettering on white to the lettering preview', () => {
    const metrics = makeMetrics({
      width: 1254,
      height: 1254,
      aspectRatio: 1,
      estimatedColorCount: 331,
      hasGradients: true,
      edgeDensity: 0.1777,
      connectedComponentCount: 31,
      largeFlatRegionRatio: 0.6888,
      gradientScore: 0.5038,
      nearWhiteRatio: 0.6113,
      chromaticForegroundRatio: 0.3561,
      chromaticSolidInteriorRatio: 0.7838,
      subjectCoverage: 0.405,
      subjectComponentCount: 32,
      subjectTinyDetailScore: 0.2,
      subjectFlatColorShare: 0.6576,
      subjectEffectiveColorCount: 8,
      letteringRowBandCount: 1,
    });
    const analysis = createEmbroideryAnalysis(metrics);
    expect(analysis.detectedType).toBe('illustration');
    expect(analysis.recommendedPipeline).toBe('lettering-graphics');
    expect(analysis.recommendedLetteringGraphics).toBe(true);
    expect(analysis.classificationReason).toBe('opaque-bold-lettering');
    expect(analysis.color.estimatedColorCount).toBe(8);
    expect(analysis.color.hasGradients).toBe(true);

    expect(createEmbroideryAnalysis({ ...metrics, subjectTinyDetailScore: 0.8 })
      .classificationReason).not.toBe('opaque-bold-lettering');
    expect(createEmbroideryAnalysis({ ...metrics, nearWhiteRatio: 0.4 })
      .classificationReason).not.toBe('opaque-bold-lettering');
  });

  it('fills a wide monochrome quote with many separate letters on white paper', () => {
    const quote = createEmbroideryAnalysis(makeMetrics({
      width: 1400,
      height: 872,
      estimatedColorCount: 90,
      dominantColors: ['#fefefe', '#ffffff', '#fdfdfd'],
      isMostlyMonochrome: true,
      edgeDensity: 0.2483,
      tinyDetailScore: 1,
      connectedComponentCount: 339,
      largeFlatRegionRatio: 0.9006,
      nearWhiteRatio: 0.8082,
      subjectCoverage: 0.1936,
      subjectComponentCount: 137,
      subjectTinyDetailScore: 0.9195,
      subjectFlatColorShare: 0.8345,
      subjectEffectiveColorCount: 6,
      letteringRowBandCount: 3,
    }));

    expect(quote.detectedType).toBe('illustration');
    expect(quote.recommendedPipeline).toBe('lettering-graphics');
    expect(quote.recommendedLetteringGraphics).toBe(true);
    expect(quote.classificationReason).toBe('opaque-monochrome-lettering');
    expect(quote.color.estimatedColorCount).toBe(6);

    const singleRow = classifyEmbroideryMetrics(makeMetrics({
      nearWhiteRatio: 0.8082,
      isMostlyMonochrome: true,
      edgeDensity: 0.2483,
      subjectCoverage: 0.1936,
      subjectComponentCount: 137,
      subjectFlatColorShare: 0.8345,
      subjectEffectiveColorCount: 6,
      letteringRowBandCount: 1,
    }));
    expect(singleRow.classificationReason).not.toBe('opaque-monochrome-lettering');
  });

  it('classifies bold two-row wording as lettering while preserving horizontal wordmark logos', () => {
    const trophyHusbandMetrics = makeMetrics({
      width: 1536,
      height: 1024,
      estimatedColorCount: 92,
      dominantColors: ['#fefefe', '#ffffff', '#000000', '#010101'],
      isMostlyMonochrome: true,
      edgeDensity: 0.162,
      tinyDetailScore: 0,
      connectedComponentCount: 13,
      dominantColorCount: 2,
      largeFlatRegionRatio: 0.9513,
      gradientScore: 0.0219,
      textOrMarkLikeShapeCount: 13,
      aspectRatio: 1.5,
      nearWhiteRatio: 0.5539,
      subjectCoverage: 0.4544,
      subjectComponentCount: 13,
      subjectTinyDetailScore: 0,
      subjectFlatColorShare: 0.957,
      subjectEffectiveColorCount: 6,
      letteringRowBandCount: 2,
    });

    const lettering = classifyEmbroideryMetrics(trophyHusbandMetrics);
    expect(lettering.recommendedPipeline).toBe('lettering-graphics');
    expect(lettering.classificationReason).toBe('opaque-bold-multiline-lettering');

    const singleLine = classifyEmbroideryMetrics({ ...trophyHusbandMetrics, letteringRowBandCount: 1 });
    expect(singleLine.classificationReason).not.toBe('opaque-bold-multiline-lettering');

    const horizontalWordmark = classifyEmbroideryMetrics({
      ...trophyHusbandMetrics,
      aspectRatio: 2.1,
    });
    expect(horizontalWordmark.classificationReason).toBe('opaque-monochrome-wordmark-logo');
  });

  it('recognizes separated light multicolor lettering on transparency', async () => {
    const colors = ['#b38e56', '#cc8a03', '#627a0f', '#85001f'];
    const image = (rowCount: number) => {
      const rows = Array.from({ length: rowCount }, (_, row) =>
        Array.from({ length: 10 }, (_, column) =>
          `<rect x="${10 + column * 31}" y="${12 + row * 76}" width="20" height="28" fill="${colors[(row + column) % 4]}"/>`,
        ).join(''),
      ).join('');
      return sharp(Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="400">${rows}</svg>`,
      )).png().toBuffer();
    };

    const lettering = await analyzeEmbroideryImage(await image(5));
    expect(lettering.classificationReason).toBe('transparent-multicolor-lettering');
    expect(lettering.detectedType).toBe('illustration');
    expect(lettering.recommendedPipeline).toBe('lettering-graphics');
    expect(lettering.recommendedLetteringGraphics).toBe(true);
    expect(lettering.color.hasGradients).toBe(false);
    expect(lettering.geometry.connectedComponentCount).toBeGreaterThanOrEqual(35);

    const shortGraphic = await analyzeEmbroideryImage(await image(4));
    expect(shortGraphic.recommendedLetteringGraphics).toBe(false);
  });

  it('routes the measured Kitchen palette metrics to lettering without promoting detailed gradients', () => {
    const kitchen = makeMetrics({
      width: 1120,
      height: 1400,
      hasAlpha: true,
      hasTransparentBackground: true,
      estimatedColorCount: 41,
      hasGradients: true,
      edgeDensity: 0.2037,
      tinyDetailScore: 0,
      connectedComponentCount: 5,
      subjectComponentCount: 57,
      letteringRowBandCount: 5,
      dominantColorCount: 7,
      largeFlatRegionRatio: 0.5427,
      gradientScore: 0.694,
      aspectRatio: 0.8,
    });
    const analysis = createEmbroideryAnalysis(kitchen);
    expect(analysis.classificationReason).toBe('transparent-multicolor-lettering');
    expect(analysis.detectedType).toBe('illustration');
    expect(analysis.recommendedPipeline).toBe('lettering-graphics');
    expect(analysis.recommendedLetteringGraphics).toBe(true);

    expect(createEmbroideryAnalysis({ ...kitchen, gradientScore: 0.96 })
      .recommendedLetteringGraphics).toBe(false);
  });

  it('recognizes text-dense transparent art when tight line spacing merges broad text rows', () => {
    const kitchen = makeMetrics({
      width: 1121,
      height: 1403,
      hasAlpha: true,
      hasTransparentBackground: true,
      estimatedColorCount: 27,
      hasGradients: true,
      isMostlyMonochrome: false,
      edgeDensity: 0.2081,
      tinyDetailScore: 0.9783,
      connectedComponentCount: 188,
      dominantColorCount: 6,
      largeFlatRegionRatio: 0.5356,
      gradientScore: 0.6272,
      aspectRatio: 0.799,
      subjectComponentCount: 50,
      letteringRowBandCount: 3,
    });
    const analysis = createEmbroideryAnalysis(kitchen);

    expect(analysis.detectedType).toBe('illustration');
    expect(analysis.recommendedPipeline).toBe('lettering-graphics');
    expect(analysis.recommendedLetteringGraphics).toBe(true);
    expect(analysis.classificationReason).toBe('transparent-multicolor-lettering');

    const simpleRows = classifyEmbroideryMetrics({
      ...kitchen,
      connectedComponentCount: 40,
      tinyDetailScore: 0.2,
      subjectComponentCount: 40,
    });
    expect(simpleRows.recommendedPipeline).not.toBe('lettering-graphics');
  });

  it('recommends lettering-safe routing for separated rows of transparent text shapes', async () => {
    const colors = ['#5c000a', '#284b24', '#1a3a75'];
    const drawRows = (rowCount: number) => Array.from({ length: rowCount }, (_, row) =>
      Array.from({ length: 8 }, (_, column) =>
        `<rect x="${10 + column * 38}" y="${15 + row * 58}" width="22" height="25" fill="${colors[(row + column) % 3]}"/>`,
      ).join(''),
    ).join('');
    const image = (rows: number) => sharp(Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="384">${drawRows(rows)}</svg>`,
    )).png().toBuffer();

    const quote = await analyzeEmbroideryImage(await image(6));
    expect(quote.recommendedPipeline).toBe('lettering-graphics');
    expect(quote.recommendedLetteringGraphics).toBe(true);

    const compactLogo = await analyzeEmbroideryImage(await image(2));
    expect(compactLogo.recommendedLetteringGraphics).toBe(false);
  });

  it('routes multicolor flat lettering on white to individual logo fills', () => {
    const metrics = makeMetrics({
      width: 1120,
      height: 1400,
      estimatedColorCount: 154,
      hasGradients: true,
      edgeDensity: 0.1956,
      tinyDetailScore: 0.9405,
      connectedComponentCount: 100,
      dominantColorCount: 3,
      largeFlatRegionRatio: 0.8744,
      gradientScore: 0.0565,
      textOrMarkLikeShapeCount: 0,
      nearWhiteRatio: 0.8146,
      chromaticForegroundRatio: 0.0947,
      chromaticSolidInteriorRatio: 0.4124,
      subjectCoverage: 0.1961,
      subjectComponentCount: 54,
      subjectTinyDetailScore: 0.2632,
      subjectFlatColorShare: 0.67976,
      subjectEffectiveColorCount: 13,
    });

    const analysis = createEmbroideryAnalysis(metrics);
    expect(analysis.recommendedPipeline).toBe('logo-fill');
    expect(analysis.classificationReason).toBe('flat-chromatic-print-on-white');
    expect(analysis.color.estimatedColorCount).toBe(3);
    expect(analysis.color.hasGradients).toBe(false);
    expect(classifyEmbroideryMetrics(makeMetrics({
      ...metrics,
      gradientScore: 0.42,
      subjectFlatColorShare: 0.38,
    })).recommendedPipeline).not.toBe('logo-fill');
  });

  it('routes pale flowers on a white background to fill embroidery', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="384" height="384" viewBox="0 0 384 384">
      <rect width="384" height="384" fill="#fefefe"/>
      <g fill="#748323"><path d="M190 310 Q187 215 191 144 L197 144 Q193 230 197 310Z"/>
        <path d="M192 260 Q150 205 111 230 Q140 257 192 260Z"/>
        <path d="M195 270 Q230 220 268 228 Q242 262 195 270Z"/></g>
      <g fill="#faf1df"><ellipse cx="192" cy="102" rx="14" ry="30"/>
        <ellipse cx="192" cy="102" rx="14" ry="30" transform="rotate(60 192 102)"/>
        <ellipse cx="192" cy="102" rx="14" ry="30" transform="rotate(120 192 102)"/>
        <ellipse cx="121" cy="190" rx="11" ry="24"/>
        <ellipse cx="121" cy="190" rx="11" ry="24" transform="rotate(60 121 190)"/>
        <ellipse cx="121" cy="190" rx="11" ry="24" transform="rotate(120 121 190)"/></g>
      <g fill="#efb300"><circle cx="192" cy="102" r="13"/><circle cx="121" cy="190" r="10"/></g>
    </svg>`;
    const image = await sharp(Buffer.from(svg)).png().toBuffer();
    const analysis = await analyzeEmbroideryImage(image);

    expect(analysis.classificationReason).toBe('pale-graphic-on-white');
    expect(analysis.recommendedPipeline).toBe('logo-fill');
    expect(analysis.geometry.tinyDetailScore).toBeLessThan(0.2);
    expect(analysis.color.estimatedColorCount).toBeLessThan(12);
  });

  it('classifies transparent low-color graphics as logo-fill', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      hasAlpha: true,
      hasTransparentBackground: true,
      estimatedColorCount: 6,
      hasGradients: false,
      tinyDetailScore: 0.1,
      dominantColorCount: 3,
      largeFlatRegionRatio: 0.62,
      gradientScore: 0.08,
      textOrMarkLikeShapeCount: 2,
      aspectRatio: 2,
    }));

    expect(result.detectedType).toBe('logo');
    expect(result.recommendedPipeline).toBe('logo-fill');
    expect(result.confidence).toBeGreaterThan(0.8);
  });

  it('keeps detailed transparent emblem logos on the logo-fill path', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 2400,
      height: 2400,
      hasAlpha: true,
      hasTransparentBackground: true,
      estimatedColorCount: 83,
      hasGradients: true,
      isMostlyMonochrome: false,
      edgeDensity: 0.1737,
      tinyDetailScore: 0.9643,
      connectedComponentCount: 28,
      dominantColorCount: 6,
      largeFlatRegionRatio: 0.6128,
      gradientScore: 0.484,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 1,
    }));

    expect(result.detectedType).toBe('logo');
    expect(result.recommendedPipeline).toBe('logo-fill');
    expect(result.classificationReason).toBe('detailed-transparent-logo');
  });

  it('routes high-resolution transparent mascot logos to logo-fill instead of patch illustration', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 1186,
      height: 1156,
      format: 'png',
      hasAlpha: true,
      hasTransparentBackground: true,
      estimatedColorCount: 166,
      hasGradients: true,
      isMostlyMonochrome: false,
      edgeDensity: 0.2165,
      tinyDetailScore: 0.8571,
      connectedComponentCount: 9,
      dominantColorCount: 7,
      largeFlatRegionRatio: 0.755,
      gradientScore: 0.35,
      textOrMarkLikeShapeCount: 9,
      aspectRatio: 1186 / 1156,
      nearWhiteRatio: 0,
    }));

    expect(result.detectedType).toBe('logo');
    expect(result.recommendedPipeline).toBe('logo-fill');
    expect(result.classificationReason).toBe('transparent-mascot-logo');
  });

  it('keeps severely low-resolution JPEG mascot logos on logo-fill after patch route rejection', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 225,
      height: 225,
      format: 'jpeg',
      hasAlpha: false,
      hasTransparentBackground: false,
      estimatedColorCount: 390,
      hasGradients: true,
      isMostlyMonochrome: false,
      edgeDensity: 0.2762,
      tinyDetailScore: 0.9524,
      connectedComponentCount: 23,
      dominantColorCount: 7,
      largeFlatRegionRatio: 0.7555,
      gradientScore: 0.3501,
      textOrMarkLikeShapeCount: 23,
      aspectRatio: 1,
      nearWhiteRatio: 0.6071,
    }));

    expect(result.detectedType).toBe('logo');
    expect(result.recommendedPipeline).toBe('logo-fill');
    expect(result.classificationReason).toBe('low-resolution-jpeg-logo');
  });

  it('keeps higher-resolution JPEG-style logos on white backgrounds on the logo-fill path', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 1000,
      height: 1000,
      format: 'jpeg',
      hasAlpha: false,
      hasTransparentBackground: false,
      estimatedColorCount: 390,
      hasGradients: true,
      isMostlyMonochrome: false,
      edgeDensity: 0.2762,
      tinyDetailScore: 0.9524,
      connectedComponentCount: 23,
      dominantColorCount: 7,
      largeFlatRegionRatio: 0.7555,
      gradientScore: 0.3501,
      textOrMarkLikeShapeCount: 23,
      aspectRatio: 1,
      nearWhiteRatio: 0.6071,
    }));

    expect(result.detectedType).toBe('logo');
    expect(result.recommendedPipeline).toBe('logo-fill');
    expect(result.classificationReason).toBe('opaque-white-background-logo');
  });

  it('routes flat monochrome silhouette marks despite antialias color noise', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 1254,
      height: 1254,
      estimatedColorCount: 72,
      isMostlyMonochrome: true,
      edgeDensity: 0.0473,
      tinyDetailScore: 0.5,
      connectedComponentCount: 2,
      dominantColorCount: 2,
      largeFlatRegionRatio: 0.9,
      gradientScore: 0.05,
      aspectRatio: 1,
      nearWhiteRatio: 0.8,
    }));

    expect(result.detectedType).toBe('logo');
    expect(result.recommendedPipeline).toBe('logo-fill');
    expect(result.classificationReason).toBe('opaque-monochrome-silhouette-mark');
  });

  it('routes a monochrome silhouette with a separate caption to lettering graphics', () => {
    const analysis = createEmbroideryAnalysis(makeMetrics({
      width: 1254,
      height: 1254,
      estimatedColorCount: 90,
      isMostlyMonochrome: true,
      edgeDensity: 0.0915,
      tinyDetailScore: 0.3333,
      connectedComponentCount: 9,
      dominantColorCount: 4,
      largeFlatRegionRatio: 0.9,
      gradientScore: 0.02,
      aspectRatio: 1,
      nearWhiteRatio: 0.8,
      letteringRowBandCount: 2,
      subjectCoverage: 0.35,
      subjectComponentCount: 9,
      subjectTinyDetailScore: 0.3333,
      subjectFlatColorShare: 0.98,
      subjectEffectiveColorCount: 2,
    }));

    expect(analysis.detectedType).toBe('illustration');
    expect(analysis.recommendedPipeline).toBe('lettering-graphics');
    expect(analysis.recommendedLetteringGraphics).toBe(true);
    expect(analysis.classificationReason).toBe('opaque-monochrome-graphic-with-lettering');
    expect(analysis.color.estimatedColorCount).toBe(4);
    expect(analysis.stitchability.warnings).not.toContain(
      'High color count detected; reducing thread colors is recommended for cleaner stitching.',
    );
  });

  it('does not treat antialiased RGB noise in flat monochrome artwork as dozens of thread colors', () => {
    const analysis = createEmbroideryAnalysis(makeMetrics({
      width: 1086,
      height: 1448,
      estimatedColorCount: 74,
      isMostlyMonochrome: true,
      hasGradients: false,
      edgeDensity: 0.0794,
      tinyDetailScore: 0.4167,
      connectedComponentCount: 13,
      dominantColorCount: 2,
      largeFlatRegionRatio: 0.9745,
      gradientScore: 0.0115,
      nearWhiteRatio: 0.6484,
      subjectCoverage: 0.359,
      subjectTinyDetailScore: 0,
      subjectEffectiveColorCount: 5,
      aspectRatio: 1086 / 1448,
    }));

    expect(analysis.detectedType).toBe('logo');
    expect(analysis.recommendedPipeline).toBe('logo-fill');
    expect(analysis.classificationReason).toBe('opaque-monochrome-silhouette-mark');
    expect(analysis.color.estimatedColorCount).toBe(1);
    expect(analysis.stitchability.warnings).not.toContain(
      'High color count detected; reducing thread colors is recommended for cleaner stitching.',
    );
  });

  it('classifies monochrome edge-heavy images as line-running', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      estimatedColorCount: 2,
      isMostlyMonochrome: true,
      edgeDensity: 0.14,
      hasGradients: false,
      dominantColorCount: 2,
      largeFlatRegionRatio: 0.14,
      gradientScore: 0,
      textOrMarkLikeShapeCount: 0,
    }));

    expect(result.detectedType).toBe('line-art');
    expect(result.recommendedPipeline).toBe('line-running');
  });

  it('routes thin colored outlines to line-running without treating filled logos as line art', () => {
    const outline = classifyEmbroideryMetrics(makeMetrics({
      hasGradients: true,
      estimatedColorCount: 25,
      isMostlyMonochrome: false,
      nearWhiteRatio: 0.82,
      chromaticForegroundRatio: 0.13,
      chromaticSolidInteriorRatio: 0.001,
      edgeDensity: 0.12,
    }));
    const filledLogo = classifyEmbroideryMetrics(makeMetrics({
      hasGradients: true,
      estimatedColorCount: 25,
      isMostlyMonochrome: false,
      nearWhiteRatio: 0.87,
      chromaticForegroundRatio: 0.08,
      chromaticSolidInteriorRatio: 0.91,
      edgeDensity: 0.12,
    }));

    expect(outline.classificationReason).toBe('thin-chromatic-line-art');
    expect(outline.recommendedPipeline).toBe('line-running');
    expect(filledLogo.recommendedPipeline).not.toBe('line-running');
  });

  it('classifies anti-aliased monochrome architecture line art as line-running', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 1016,
      height: 1548,
      format: 'png',
      estimatedColorCount: 105,
      dominantColors: ['#fdfdfd', '#ffffff', '#000000', '#fefefe', '#fcfcfc', '#fbfbfb', '#fefefd', '#fdfdfc'],
      hasGradients: false,
      isMostlyMonochrome: true,
      edgeDensity: 0.4358,
      tinyDetailScore: 0.8,
      connectedComponentCount: 10,
      dominantColorCount: 8,
      largeFlatRegionRatio: 0.12,
      gradientScore: 0,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 1016 / 1548,
      nearWhiteRatio: 0.82,
    }));

    expect(result.detectedType).toBe('line-art');
    expect(result.recommendedPipeline).toBe('line-running');
    expect(result.classificationReason).toBe('antialiased-monochrome-line-art');
  });

  it('routes transparent monochrome architectural renderings to source-faithful line art', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 719,
      height: 875,
      format: 'png',
      hasAlpha: true,
      hasTransparentBackground: true,
      estimatedColorCount: 64,
      dominantColors: ['#e7e7e5', '#e9e9e7', '#e9e8e6', '#e8e8e6', '#eae9e7', '#e8e7e5', '#e6e6e4', '#e9e8e7'],
      hasGradients: false,
      isMostlyMonochrome: true,
      edgeDensity: 0.2597,
      tinyDetailScore: 1,
      connectedComponentCount: 40,
      dominantColorCount: 8,
      largeFlatRegionRatio: 0.4,
      gradientScore: 0,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 719 / 875,
      nearWhiteRatio: 0.08,
    }));

    expect(result.detectedType).toBe('line-art');
    expect(result.recommendedPipeline).toBe('line-running');
    expect(result.classificationReason).toBe('antialiased-monochrome-line-art');
  });

  it('blocks artwork over a baked neutral checkerboard with an actionable warning', () => {
    const result = createEmbroideryAnalysis(makeMetrics({
      width: 2048,
      height: 2048,
      format: 'png',
      hasAlpha: true,
      hasTransparentBackground: false,
      estimatedColorCount: 105,
      dominantColors: ['#000000', '#e1e1e1', '#a3a3a3', '#e0e0e0', '#ffffff', '#f6f6f5', '#a4a4a4', '#a2a2a2'],
      hasGradients: false,
      isMostlyMonochrome: true,
      edgeDensity: 0.4599,
      tinyDetailScore: 0.7667,
      connectedComponentCount: 31,
      dominantColorCount: 7,
      largeFlatRegionRatio: 0.7018,
      gradientScore: 0.38,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 1,
      nearWhiteRatio: 0.1261,
      bakedCheckerboardScore: 0.755,
    }));

    expect(result.detectedType).toBe('photo');
    expect(result.recommendedPipeline).toBe('manual-review');
    expect(result.classificationReason).toBe('baked-checkerboard-background');
    expect(result.stitchability.warnings[0]).toBe(
      'This image appears to contain a baked checkerboard or plaid background. Use a truly transparent PNG or place the artwork on a solid white background.',
    );
  });

  it('allows monochrome architectural line art on a solid white background', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 1254,
      height: 1254,
      format: 'png',
      hasAlpha: false,
      hasTransparentBackground: false,
      estimatedColorCount: 105,
      dominantColors: ['#ffffff', '#000000', '#f8f8f8', '#101010'],
      hasGradients: false,
      isMostlyMonochrome: true,
      edgeDensity: 0.26,
      tinyDetailScore: 0.8,
      connectedComponentCount: 31,
      dominantColorCount: 4,
      largeFlatRegionRatio: 0.82,
      gradientScore: 0.2,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 1,
      nearWhiteRatio: 0.8054,
      bakedCheckerboardScore: 0.025,
    }));

    expect(result.detectedType).toBe('line-art');
    expect(result.recommendedPipeline).toBe('line-running');
    expect(result.classificationReason).toBe('antialiased-monochrome-line-art');
  });

  it('classifies gradient-rich artwork as patch-simplified', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      estimatedColorCount: 36,
      hasGradients: true,
      isMostlyMonochrome: false,
      dominantColorCount: 16,
      largeFlatRegionRatio: 0.18,
      gradientScore: 0.78,
      textOrMarkLikeShapeCount: 0,
    }));

    expect(result.detectedType).toBe('illustration');
    expect(result.recommendedPipeline).toBe('patch-simplified');
  });

  it('routes wide low-component gradient wordmarks to logo-fill', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 4177,
      height: 1053,
      format: 'png',
      hasAlpha: true,
      hasTransparentBackground: true,
      estimatedColorCount: 42,
      hasGradients: true,
      isMostlyMonochrome: false,
      edgeDensity: 0.101,
      tinyDetailScore: 0.7333,
      connectedComponentCount: 15,
      dominantColorCount: 6,
      largeFlatRegionRatio: 0.5268,
      gradientScore: 0.6435,
      textOrMarkLikeShapeCount: 15,
      aspectRatio: 4177 / 1053,
      nearWhiteRatio: 0.27,
    }));

    expect(result.detectedType).toBe('logo');
    expect(result.recommendedPipeline).toBe('logo-fill');
    expect(result.classificationReason).toBe('gradient-wordmark-logo');
  });

  it('routes cleaner transparent rendered character art to patch-simplified', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 944,
      height: 1200,
      format: 'webp',
      hasAlpha: true,
      hasTransparentBackground: true,
      estimatedColorCount: 144,
      dominantColors: ['#912257', '#6f1841', '#7ba3ba', '#a2336b'],
      hasGradients: true,
      isMostlyMonochrome: false,
      edgeDensity: 0.0405,
      tinyDetailScore: 0.82,
      connectedComponentCount: 57,
      dominantColorCount: 9,
      largeFlatRegionRatio: 0.42,
      gradientScore: 0.72,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 944 / 1200,
      nearWhiteRatio: 0,
    }));

    expect(result.detectedType).toBe('illustration');
    expect(result.recommendedPipeline).toBe('patch-simplified');
    expect(result.classificationReason).toBe('transparent-rendered-character');
  });

  it('routes over-detailed transparent rendered character art to manual review', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 944,
      height: 1200,
      format: 'webp',
      hasAlpha: true,
      hasTransparentBackground: true,
      estimatedColorCount: 252,
      dominantColors: ['#912257', '#6f1841', '#711942', '#811e4d', '#7ba3ba', '#942259', '#731a43', '#701942'],
      hasGradients: true,
      isMostlyMonochrome: false,
      edgeDensity: 0.0405,
      tinyDetailScore: 0.9821,
      connectedComponentCount: 57,
      dominantColorCount: 12,
      largeFlatRegionRatio: 0.42,
      gradientScore: 0.72,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 944 / 1200,
      nearWhiteRatio: 0,
    }));

    expect(result.detectedType).toBe('illustration');
    expect(result.recommendedPipeline).toBe('manual-review');
    expect(result.classificationReason).toBe('over-detailed-transparent-render');
  });

  it('routes flat transparent character art to patch-simplified', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 506,
      height: 890,
      format: 'png',
      hasAlpha: true,
      hasTransparentBackground: true,
      estimatedColorCount: 295,
      dominantColors: ['#bd3d70', '#72a4bd', '#bd3e71', '#992c56'],
      hasGradients: true,
      isMostlyMonochrome: false,
      edgeDensity: 0.1297,
      tinyDetailScore: 0.9787,
      connectedComponentCount: 47,
      dominantColorCount: 7,
      largeFlatRegionRatio: 0.629,
      gradientScore: 0.5597,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 506 / 890,
      nearWhiteRatio: 0.0004,
    }));

    expect(result.detectedType).toBe('illustration');
    expect(result.recommendedPipeline).toBe('patch-simplified');
    expect(result.classificationReason).toBe('flat-transparent-character');
  });

  it('routes high-resolution flat opaque cartoon characters on white backgrounds to patch-simplified', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 1254,
      height: 1254,
      format: 'png',
      hasAlpha: false,
      hasTransparentBackground: false,
      estimatedColorCount: 249,
      dominantColors: ['#fefefe', '#000000', '#e71215', '#f4c088', '#199039', '#f3d21b'],
      hasGradients: true,
      isMostlyMonochrome: false,
      edgeDensity: 0.1701,
      tinyDetailScore: 0.975,
      connectedComponentCount: 40,
      dominantColorCount: 10,
      largeFlatRegionRatio: 0.58,
      gradientScore: 0.66,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 1,
      nearWhiteRatio: 0.52,
    }));

    expect(result.detectedType).toBe('illustration');
    expect(result.recommendedPipeline).toBe('patch-simplified');
    expect(result.classificationReason).toBe('flat-opaque-character');
  });

  it('routes high-color monochrome-antialiased outlined illustrations to patch-simplified', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 1299,
      height: 1211,
      format: 'png',
      hasAlpha: false,
      hasTransparentBackground: false,
      estimatedColorCount: 440,
      dominantColors: ['#fefefe', '#fdfdfd', '#ffffff', '#fcf7f1', '#000000', '#aea8a4', '#fefdfe', '#fefdfd'],
      hasGradients: false,
      isMostlyMonochrome: true,
      edgeDensity: 0.1975,
      tinyDetailScore: 0.9441,
      connectedComponentCount: 150,
      dominantColorCount: 10,
      largeFlatRegionRatio: 0.58,
      gradientScore: 0.58,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 1299 / 1211,
      nearWhiteRatio: 0.45,
    }));

    expect(result.detectedType).toBe('illustration');
    expect(result.recommendedPipeline).toBe('patch-simplified');
    expect(result.classificationReason).toBe('flat-opaque-illustration');
  });

  it.each([
    {
      label: 'near-white-dominated botanical artwork',
      overrides: {
        width: 1024,
        height: 1024,
        estimatedColorCount: 521,
        dominantColors: ['#fdfdfd', '#fdfdfc', '#fcfcfc', '#ffffff', '#fdfcfc', '#fefefe', '#fefefd', '#fefdfd'],
        edgeDensity: 0.2106,
        tinyDetailScore: 0.9893,
        connectedComponentCount: 378,
        dominantColorCount: 16,
        largeFlatRegionRatio: 0.39,
        gradientScore: 0.58,
        aspectRatio: 1,
        nearWhiteRatio: 0.48,
      },
    },
    {
      label: 'landscape outlined craft illustration',
      overrides: {
        width: 1600,
        height: 1100,
        estimatedColorCount: 186,
        dominantColors: ['#f9f9f7', '#1d1d1b', '#e65368', '#4f9b55', '#f2c94c', '#6b77b9'],
        edgeDensity: 0.142,
        tinyDetailScore: 0.72,
        connectedComponentCount: 96,
        dominantColorCount: 10,
        largeFlatRegionRatio: 0.47,
        gradientScore: 0.36,
        aspectRatio: 1600 / 1100,
        nearWhiteRatio: 0.34,
      },
    },
    {
      label: 'portrait outlined decorative illustration',
      overrides: {
        width: 900,
        height: 1400,
        estimatedColorCount: 112,
        dominantColors: ['#ffffff', '#242424', '#db7968', '#50865b', '#9b72bc'],
        edgeDensity: 0.11,
        tinyDetailScore: 0.64,
        connectedComponentCount: 58,
        dominantColorCount: 8,
        largeFlatRegionRatio: 0.53,
        gradientScore: 0.29,
        aspectRatio: 900 / 1400,
        nearWhiteRatio: 0.41,
      },
    },
  ])('routes $label to patch-simplified', ({ overrides }) => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      format: 'png',
      hasAlpha: false,
      hasTransparentBackground: false,
      hasGradients: true,
      isMostlyMonochrome: false,
      textOrMarkLikeShapeCount: 0,
      ...overrides,
    }));

    expect(result.detectedType).toBe('illustration');
    expect(result.recommendedPipeline).toBe('patch-simplified');
    expect(result.classificationReason).toBe('flat-opaque-illustration');
  });

  it('flags very high complexity as manual-review', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      estimatedColorCount: 72,
      hasGradients: true,
      tinyDetailScore: 0.8,
      dominantColorCount: 22,
      largeFlatRegionRatio: 0.16,
      gradientScore: 0.86,
      textOrMarkLikeShapeCount: 0,
    }));

    expect(result.detectedType).toBe('photo');
    expect(result.recommendedPipeline).toBe('manual-review');
  });

  it('builds stitchability warnings from detail and gradients', () => {
    const analysis = createEmbroideryAnalysis(makeMetrics({
      estimatedColorCount: 40,
      hasGradients: true,
      tinyDetailScore: 0.9,
      edgeDensity: 0.25,
    }));

    expect(analysis.stitchability.score).toBeLessThan(70);
    expect(analysis.stitchability.warnings.length).toBeGreaterThan(1);
    expect(analysis.stitchability.recommendedMinWidthMm).toBeGreaterThan(100);
  });

  it('warns clearly for low-resolution JPEG logo sources', () => {
    const analysis = createEmbroideryAnalysis(makeMetrics({
      width: 225,
      height: 225,
      format: 'jpeg',
      estimatedColorCount: 390,
      hasGradients: true,
      tinyDetailScore: 0.95,
      edgeDensity: 0.27,
      hasTransparentBackground: false,
      dominantColorCount: 7,
      largeFlatRegionRatio: 0.76,
      gradientScore: 0.35,
      nearWhiteRatio: 0.61,
      aspectRatio: 1,
    }));

    expect(analysis.recommendedPipeline).toBe('logo-fill');
    expect(analysis.stitchability.warnings).toEqual(expect.arrayContaining([
      'This looks like a low-resolution JPEG logo/mascot. Use a PNG or SVG logo at least 1000 px wide for cleaner embroidery.',
      'JPEG compression artifacts may become blotchy stitch regions. Prefer SVG or transparent PNG for logos.',
    ]));
  });
});
