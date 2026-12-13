import { adaptSvgToEmbroideryObjects } from '@/lib/embroidery/object-adapter';
import { runLegacyPipelineSafely, runModernPipelineSafely } from '@/lib/embroidery/compare-pipelines';
import { readPes } from '@/lib/processing/embroidery-reader';

const heartOnWhitePage = `<svg xmlns="http://www.w3.org/2000/svg" width="1201" height="1309" viewBox="0 0 1201 1309">
  <g data-thread-color="#e30101"><path d="M 222 323 L 974 323 L 974 1037 L 222 1037 Z" fill="#e30101" /></g>
</svg>`;

test('requested artwork width stays 50 mm in a larger hoop', () => {
  const [object] = adaptSvgToEmbroideryObjects({
    svgContent: heartOnWhitePage,
    hoopWidthMm: 100,
    hoopHeightMm: 180,
    mode: 'logo-fill',
    fitArtworkToHoop: true,
    designWidthMm: 50,
  });

  expect(object.geometry.bounds.width).toBeCloseTo(50, 1);
  expect(object.geometry.bounds.height).toBeCloseTo(47.5, 1);
  expect(object.geometry.bounds.x).toBeCloseTo(25, 1);
  expect(object.geometry.bounds.y).toBeCloseTo(66.25, 1);
});

test('without a requested artwork width, fitting uses the hoop', () => {
  const [object] = adaptSvgToEmbroideryObjects({
    svgContent: heartOnWhitePage,
    hoopWidthMm: 100,
    hoopHeightMm: 180,
    mode: 'logo-fill',
    fitArtworkToHoop: true,
  });

  expect(object.geometry.bounds.width).toBeCloseTo(100, 1);
});

test('PES export keeps the requested design width inside the larger hoop', async () => {
  const result = await runModernPipelineSafely({
    svg: heartOnWhitePage,
    format: 'pes',
    options: {
      widthMm: 100,
      heightMm: 180,
      classificationMode: 'logo-fill',
      fitArtworkToHoop: true,
      designWidthMm: 50,
      pathAwareFill: true,
    },
  });
  expect(result.success).toBe(true);
  const plan = readPes(Buffer.from(result.fileBase64 ?? '', 'base64'));
  const sewn = plan.blocks.flatMap(block => block.stitches.filter(stitch => stitch.cmd === 0));
  const width = Math.max(...sewn.map(stitch => stitch.x)) - Math.min(...sewn.map(stitch => stitch.x));
  expect(width).toBeGreaterThan(47);
  expect(width).toBeLessThanOrEqual(50.5);
}, 30_000);

test('PES export uses the selected white thread color instead of the SVG source color', async () => {
  const result = await runModernPipelineSafely({
    svg: heartOnWhitePage.replaceAll('#e30101', '#111111'),
    format: 'pes',
    options: {
      widthMm: 100,
      heightMm: 180,
      classificationMode: 'logo-fill',
      fitArtworkToHoop: true,
      designWidthMm: 50,
      threadColors: ['#ffffff'],
    },
  });

  expect(result.success).toBe(true);
  const exportedPlan = readPes(Buffer.from(result.fileBase64 ?? '', 'base64'));
  expect(exportedPlan.blocks.length).toBeGreaterThan(0);
  expect(new Set(exportedPlan.blocks.map((block) => block.color.toLowerCase()))).toEqual(new Set(['#ffffff']));

  const legacyResult = await runLegacyPipelineSafely({
    svg: heartOnWhitePage.replaceAll('#e30101', '#111111'),
    format: 'pes',
    options: { widthMm: 100, heightMm: 180, stitchType: 'whitework', threadColors: ['#ffffff'] },
  });
  expect(legacyResult.success).toBe(true);
  const legacyExportedPlan = readPes(Buffer.from(legacyResult.fileBase64 ?? '', 'base64'));
  expect(legacyExportedPlan.blocks.length).toBeGreaterThan(0);
  expect(new Set(legacyExportedPlan.blocks.map((block) => block.color.toLowerCase()))).toEqual(new Set(['#ffffff']));
}, 30_000);
