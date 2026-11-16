import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { POST as trace } from '@/app/api/color-trace/route';
import { runModernPipelineSafely } from '@/lib/embroidery/compare-pipelines';
import { adaptSvgToEmbroideryObjects } from '@/lib/embroidery/object-adapter';
import { prepareLogoObjects } from '@/lib/embroidery/logo-object-prep';

test('Wildflower outline does not become a straight stitch through the bloom', async () => {
  const png = readFileSync('public/samples/wildflower.png');
  const response = await trace(new NextRequest('http://localhost:3000/api/color-trace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageData: `data:image/png;base64,${png.toString('base64')}`,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'logo',
      perceptionCategoryHint: 'logo',
    }),
  }));
  const traced = await response.json();
  expect(traced.success).toBe(true);

  const objects = adaptSvgToEmbroideryObjects({
    svgContent: traced.svg,
    hoopWidthMm: 100,
    hoopHeightMm: 100,
    mode: 'logo-fill',
  });
  const bloomOutline = objects.find((object) =>
    object.color.hex === '#6b3544'
    && object.source.sourceRegionRole === 'outline'
    && object.geometry.bounds.width > 40,
  );
  expect(bloomOutline?.role).toBe('fill');
  expect(prepareLogoObjects(objects).objects.find((object) => object.id === bloomOutline?.id)?.role).toBe('fill');

  const result = await runModernPipelineSafely({
    svg: traced.svg,
    format: 'pes',
    options: {
      widthMm: 100,
      heightMm: 100,
      includePreviewSvg: true,
      fabricColor: '#ffffff',
      classificationMode: 'logo-fill',
      pathAwareFill: true,
      defaultFillAngleDeg: 45,
    },
  });
  expect(result.success).toBe(true);
  expect(result.fileBase64).toBeTruthy();
  expect(result.pipelineDebug?.warnings).not.toEqual(expect.arrayContaining([
    expect.stringContaining('running path skipped'),
  ]));

  const paths = [...(result.previewSvg ?? '').matchAll(/<path\b[^>]*\bd="([^"]+)"/g)];
  const straightLinesAcrossBloom = paths.filter((path) => {
    const points = [...path[1].matchAll(/[ML]\s*(-?[\d.]+)\s+(-?[\d.]+)/g)]
      .map((point) => ({ x: Number(point[1]), y: Number(point[2]) }));
    if (points.length < 2) return false;
    const xSpan = Math.max(...points.map((point) => point.x)) - Math.min(...points.map((point) => point.x));
    const ySpan = Math.max(...points.map((point) => point.y)) - Math.min(...points.map((point) => point.y));
    return xSpan > 30 && ySpan < 0.1;
  });
  expect(straightLinesAcrossBloom).toHaveLength(0);
}, 120_000);
