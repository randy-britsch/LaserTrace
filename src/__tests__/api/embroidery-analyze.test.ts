import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { POST } from '@/app/api/embroidery/analyze/route';
import { classifyEmbroideryMetrics } from '@/lib/embroidery/analyze';
import { analyzeEmbroideryImage } from '@/lib/embroidery/analyze';
import fs from 'node:fs';
import path from 'node:path';
import type { EmbroideryImageMetrics } from '@/lib/embroidery/types';

function buildRequest(body: Record<string, unknown>, headers?: Record<string, string>): NextRequest {
  const jsonBody = JSON.stringify(body);
  return new NextRequest('http://localhost:3000/api/embroidery/analyze', {
    method: 'POST',
    body: jsonBody,
    headers: {
      'Content-Type': 'application/json',
      'content-length': String(jsonBody.length),
      ...headers,
    },
  });
}

async function createTransparentLogoDataUrl(): Promise<string> {
  const width = 80;
  const height = 80;
  const pixels = Buffer.alloc(width * height * 4, 0);

  for (let y = 20; y < 60; y++) {
    for (let x = 20; x < 60; x++) {
      const i = (y * width + x) * 4;
      pixels[i] = 18;
      pixels[i + 1] = 52;
      pixels[i + 2] = 86;
      pixels[i + 3] = 255;
    }
  }

  const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } }).png().toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

async function createLineArtDataUrl(): Promise<string> {
  const width = 96;
  const height = 96;
  const pixels = Buffer.alloc(width * height * 3, 255);

  for (let i = 10; i < 86; i++) {
    const horizontal = (48 * width + i) * 3;
    const vertical = (i * width + 48) * 3;
    pixels[horizontal] = pixels[horizontal + 1] = pixels[horizontal + 2] = 0;
    pixels[vertical] = pixels[vertical + 1] = pixels[vertical + 2] = 0;
  }

  const buffer = await sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

async function createGradientDataUrl(): Promise<string> {
  const width = 128;
  const height = 96;
  const pixels = Buffer.alloc(width * height * 3);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      pixels[i] = Math.round((x / (width - 1)) * 255);
      pixels[i + 1] = Math.round((y / (height - 1)) * 255);
      pixels[i + 2] = Math.round(((x + y) / (width + height - 2)) * 255);
    }
  }

  const buffer = await sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

describe('POST /api/embroidery/analyze', () => {
  it('does not guess logo-fill when no specialized artwork evidence matches', () => {
    const metrics: EmbroideryImageMetrics = {
      width: 1200,
      height: 320,
      format: 'png',
      hasAlpha: false,
      hasTransparentBackground: false,
      estimatedColorCount: 10,
      dominantColors: ['#434343', '#bdbdbd'],
      hasGradients: false,
      isMostlyMonochrome: false,
      edgeDensity: 0.42,
      tinyDetailScore: 0.98,
      connectedComponentCount: 240,
      dominantColorCount: 10,
      largeFlatRegionRatio: 0.12,
      gradientScore: 0.2,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 3.75,
      nearWhiteRatio: 0.12,
      chromaticForegroundRatio: 0.4,
      chromaticSolidInteriorRatio: 0.4,
      bakedCheckerboardScore: 0,
      subjectCoverage: 0.8,
      subjectComponentCount: 240,
      subjectTinyDetailScore: 0.98,
      subjectFlatColorShare: 0.12,
      subjectEffectiveColorCount: 10,
      letteringRowBandCount: 0,
    };

    expect(classifyEmbroideryMetrics(metrics)).toMatchObject({
      detectedType: 'illustration',
      recommendedPipeline: 'manual-review',
      confidence: 0.35,
      classificationReason: 'ambiguous-source',
    });
  });
  it('returns 400 for missing image data', async () => {
    const res = await POST(buildRequest({ imageData: '' }));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
  });

  it('returns 413 for oversized payload', async () => {
    const res = await POST(buildRequest(
      { imageData: 'x' },
      { 'content-length': String(12 * 1024 * 1024) },
    ));
    const data = await res.json();

    expect(res.status).toBe(413);
    expect(data.success).toBe(false);
  });

  it('classifies transparent low-color logo as logo-fill', async () => {
    const imageData = await createTransparentLogoDataUrl();
    const res = await POST(buildRequest({ imageData }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.analysis.detectedType).toBe('logo');
    expect(data.analysis.recommendedPipeline).toBe('logo-fill');
    expect(data.analysis.image.hasTransparentBackground).toBe(true);
  });

  it('classifies transparent multicolor text rows as lettering and graphics', async () => {
    const colors = ['#b38e56', '#cc8a03', '#627a0f', '#85001f'];
    const rows = Array.from({ length: 5 }, (_, row) =>
      Array.from({ length: 10 }, (_, column) =>
        `<rect x="${10 + column * 31}" y="${12 + row * 76}" width="20" height="28" fill="${colors[(row + column) % 4]}"/>`,
      ).join(''),
    ).join('');
    const png = await sharp(Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="400">${rows}</svg>`,
    )).png().toBuffer();
    const res = await POST(buildRequest({ imageData: `data:image/png;base64,${png.toString('base64')}` }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.analysis.detectedType).toBe('illustration');
    expect(data.analysis.recommendedPipeline).toBe('lettering-graphics');
    expect(data.analysis.recommendedLetteringGraphics).toBe(true);
  });

  it('classifies line-art sample as line-running', async () => {
    const imageData = await createLineArtDataUrl();
    const res = await POST(buildRequest({ imageData }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.analysis.recommendedPipeline).toBe('line-running');
  });

  it('classifies gradient artwork as patch-simplified or manual-review', async () => {
    const imageData = await createGradientDataUrl();
    const res = await POST(buildRequest({ imageData }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(['patch-simplified', 'manual-review']).toContain(data.analysis.recommendedPipeline);
    expect(data.analysis.color.hasGradients).toBe(true);
  });

  it('returns stable analysis schema', async () => {
    const imageData = await createLineArtDataUrl();
    const res = await POST(buildRequest({ imageData }));
    const data = await res.json();

    expect(data.analysis).toMatchObject({
      detectedType: expect.any(String),
      recommendedPipeline: expect.any(String),
      confidence: expect.any(Number),
      image: {
        width: expect.any(Number),
        height: expect.any(Number),
        hasAlpha: expect.any(Boolean),
        hasTransparentBackground: expect.any(Boolean),
      },
      color: {
        estimatedColorCount: expect.any(Number),
        dominantColors: expect.any(Array),
        hasGradients: expect.any(Boolean),
        isMostlyMonochrome: expect.any(Boolean),
      },
      geometry: {
        edgeDensity: expect.any(Number),
        tinyDetailScore: expect.any(Number),
      },
      stitchability: {
        score: expect.any(Number),
        recommendedMinWidthMm: expect.any(Number),
        warnings: expect.any(Array),
      },
    });
  });
});

describe('embroidery analyzer sample regressions', () => {
  it('recognizes the star logo and mountain badge as logo artwork', async () => {
    for (const sample of ['star-logo.png', 'mountain-badge.png']) {
      const image = fs.readFileSync(path.join(process.cwd(), 'public/samples', sample));
      const analysis = await analyzeEmbroideryImage(image);

      expect(analysis.recommendedPipeline).toBe('logo-fill');
      expect(analysis.detectedType).toBe('logo');
      if (sample === 'mountain-badge.png') {
        expect(analysis.color.estimatedColorCount).toBeLessThanOrEqual(8);
        expect(analysis.color.hasGradients).toBe(false);
        expect(analysis.stitchability.score).toBeGreaterThan(70);
      }
    }
  });

  it('recognizes open-stroke SVG artwork as line art and sends sparse strokes for review', async () => {
    const lineArt = fs.readFileSync(path.join(process.cwd(), 'test-fixtures/embroidery/line-art-simple.svg'));
    const openPaths = fs.readFileSync(path.join(process.cwd(), 'test-fixtures/embroidery/line-art-open-paths.svg'));
    const sparseArt = fs.readFileSync(path.join(process.cwd(), 'test-fixtures/embroidery/line-art-tiny-specks.svg'));

    expect(await analyzeEmbroideryImage(lineArt)).toMatchObject({
      detectedType: 'line-art',
      recommendedPipeline: 'line-running',
      classificationReason: 'svg-open-strokes',
    });
    expect(await analyzeEmbroideryImage(openPaths)).toMatchObject({
      detectedType: 'line-art',
      recommendedPipeline: 'line-running',
      classificationReason: 'svg-open-strokes',
    });
    expect(await analyzeEmbroideryImage(sparseArt)).toMatchObject({
      recommendedPipeline: 'manual-review',
      classificationReason: 'sparse-svg-strokes',
    });
  });

  it('flags a black-and-white checkerboard as a baked background', async () => {
    const image = fs.readFileSync(path.join(process.cwd(), 'e2e/fixtures/checkerboard.png'));
    expect(await analyzeEmbroideryImage(image)).toMatchObject({
      detectedType: 'photo',
      recommendedPipeline: 'manual-review',
      classificationReason: 'baked-checkerboard-background',
    });
  });
});
