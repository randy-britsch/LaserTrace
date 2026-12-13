import { NextRequest } from 'next/server';
import { POST } from '@/app/api/embroidery/compare/route';
import * as comparePipelines from '@/lib/embroidery/compare-pipelines';

function buildRequest(body: Record<string, unknown>): NextRequest {
  const jsonBody = JSON.stringify(body);
  return new NextRequest('http://localhost:3000/api/embroidery/compare', {
    method: 'POST',
    body: jsonBody,
    headers: {
      'Content-Type': 'application/json',
      'content-length': String(jsonBody.length),
    },
  });
}

const TINY_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M 0 0 L 5 5" stroke="#111111" fill="none"/></svg>';

describe('POST /api/embroidery/compare', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('validates missing svg input', async () => {
    const res = await POST(buildRequest({ format: 'dst' }));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
  });

  it('validates unsupported format', async () => {
    const res = await POST(buildRequest({ svg: TINY_SVG, format: 'xxx' }));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
  });

  it('returns both legacy and modern result containers', async () => {
    const res = await POST(buildRequest({ svg: TINY_SVG, format: 'dst' }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data).toMatchObject({
      legacy: {
        pipeline: 'legacy',
        success: expect.any(Boolean),
        metrics: {
          warningCount: expect.any(Number),
        },
        warnings: expect.any(Array),
        errors: expect.any(Array),
      },
      modern: {
        pipeline: 'modern',
        success: expect.any(Boolean),
        metrics: {
          warningCount: expect.any(Number),
        },
        warnings: expect.any(Array),
        errors: expect.any(Array),
      },
      comparison: {
        modernWarningsOnly: expect.any(Array),
        legacyWarningsOnly: expect.any(Array),
      },
    });
  });

  it('generates the dense fill and satin stitch plan once per comparison request', async () => {
    const legacySpy = jest.spyOn(comparePipelines, 'runLegacyPipelineSafely').mockResolvedValue({
      pipeline: 'legacy',
      success: true,
      filename: 'legacy.dst',
      fileBase64: 'Zm9v',
      mimeType: 'application/octet-stream',
      metrics: { stitchCount: 1234, warningCount: 0 },
      warnings: [],
      errors: [],
    });
    const modernSpy = jest.spyOn(comparePipelines, 'runModernPipelineSafely');

    const res = await POST(buildRequest({
      svg: TINY_SVG,
      format: 'dst',
      options: { classificationMode: 'logo-fill', stitchType: 'auto_fill_outline', rowSpacingMm: 0.2 },
    }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(legacySpy).toHaveBeenCalledTimes(1);
    expect(modernSpy).not.toHaveBeenCalled();
    expect(data.legacy.metrics.stitchCount).toBe(1234);
    expect(data.modern).toMatchObject({
      pipeline: 'modern',
      metrics: { stitchCount: 1234 },
      pipelineDebug: { fillCount: 0, satinCount: 0 },
    });
  });

  it('legacy failure does not suppress modern result', async () => {
    jest.spyOn(comparePipelines, 'runLegacyPipelineSafely').mockResolvedValue({
      pipeline: 'legacy',
      success: false,
      metrics: { warningCount: 0 },
      warnings: [],
      errors: ['legacy failed'],
    });

    jest.spyOn(comparePipelines, 'runModernPipelineSafely').mockResolvedValue({
      pipeline: 'modern',
      success: true,
      filename: 'modern.dst',
      fileBase64: 'Zm9v',
      mimeType: 'application/octet-stream',
      metrics: {
        fileSizeBytes: 10,
        commandCount: 2,
        stitchCount: 1,
        jumpCount: 0,
        trimCount: 0,
        colorChangeCount: 0,
        threadChanges: 0,
        warningCount: 0,
      },
      warnings: [],
      errors: [],
    });

    const res = await POST(buildRequest({ svg: TINY_SVG, format: 'dst' }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.legacy.success).toBe(false);
    expect(data.modern.success).toBe(true);
  });

  it('modern failure does not suppress legacy result', async () => {
    jest.spyOn(comparePipelines, 'runLegacyPipelineSafely').mockResolvedValue({
      pipeline: 'legacy',
      success: true,
      filename: 'legacy.dst',
      fileBase64: 'YmFy',
      mimeType: 'application/octet-stream',
      metrics: {
        fileSizeBytes: 11,
        commandCount: 2,
        stitchCount: 1,
        jumpCount: 0,
        trimCount: 0,
        colorChangeCount: 0,
        threadChanges: 0,
        warningCount: 0,
      },
      warnings: [],
      errors: [],
    });

    jest.spyOn(comparePipelines, 'runModernPipelineSafely').mockResolvedValue({
      pipeline: 'modern',
      success: false,
      metrics: { warningCount: 0 },
      warnings: [],
      errors: ['modern failed'],
    });

    const res = await POST(buildRequest({ svg: TINY_SVG, format: 'dst' }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.legacy.success).toBe(true);
    expect(data.modern.success).toBe(false);
  });
});
