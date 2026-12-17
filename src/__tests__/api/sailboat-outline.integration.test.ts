import { readFile } from 'node:fs/promises';
import { NextRequest } from 'next/server';
import { POST as colorTrace } from '@/app/api/color-trace/route';
import { POST as embroideryCompare } from '@/app/api/embroidery/compare/route';
import { adaptSvgToEmbroideryObjects } from '@/lib/embroidery/object-adapter';

function request(url: string, body: Record<string, unknown>): NextRequest {
  const jsonBody = JSON.stringify(body);
  return new NextRequest(url, {
    method: 'POST',
    body: jsonBody,
    headers: {
      'Content-Type': 'application/json',
      'content-length': String(jsonBody.length),
    },
  });
}

describe('sailboat outline embroidery integration', () => {
  jest.setTimeout(60_000);

  it('keeps the sail corners as closed outline geometry at 100 mm and 160 mm', async () => {
    const sample = await readFile('public/samples/sailboat.png');
    const traceResponse = await colorTrace(request('http://localhost/api/color-trace', {
      imageData: `data:image/png;base64,${sample.toString('base64')}`,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'logo',
    }));
    const traced = await traceResponse.json();

    expect(traceResponse.status).toBe(200);
    expect(traced.success).toBe(true);
    expect(traced.detectedColors).toContain('#80adcf');
    expect(traced.detectedColors).toContain('#e98679');

    const outlinePaths = [...traced.svg.matchAll(/<path\b[^>]*data-source-region-role="outline"[^>]*>/g)]
      .map(([path]) => path);
    expect(outlinePaths.length).toBeGreaterThan(0);
    expect(outlinePaths.every((path) => !path.includes('fill="none"'))).toBe(true);

    for (const widthMm of [100, 160]) {
      const objects = adaptSvgToEmbroideryObjects({
        svgContent: traced.svg,
        hoopWidthMm: widthMm,
        hoopHeightMm: widthMm,
        designWidthMm: widthMm,
        mode: 'logo-fill',
      });
      const outlines = objects.filter((object) => object.source.sourceRegionRole === 'outline');
      expect(outlines.length).toBeGreaterThan(0);
      expect(outlines.every((object) => object.source.kind === 'svg-path')).toBe(true);
      expect(outlines.every((object) => object.source.sourceOutlineWidthMm === undefined)).toBe(true);

      const compareResponse = await embroideryCompare(request('http://localhost/api/embroidery/compare', {
        svg: traced.svg,
        format: 'pes',
        options: {
          widthMm,
          heightMm: widthMm,
          includePreviewSvg: true,
          classificationMode: 'logo-fill',
          pathAwareFill: true,
          fillMethod: 'tatami',
          stitchType: 'auto_fill_outline',
          rowSpacingMm: 0.2,
          fillStitchLengthMm: 3,
        },
      }));
      const comparison = await compareResponse.json();

      expect(compareResponse.status).toBe(200);
      expect(comparison.modern?.success).toBe(true);
      expect(comparison.modern?.previewSvg?.length).toBeGreaterThan(0);
      expect(comparison.modern?.errors ?? []).toEqual([]);
      if (widthMm === 100) {
        expect(comparison.modern?.previewSvg?.includes('#1c2d3b')).toBe(true);
      }
    }
  });
});
