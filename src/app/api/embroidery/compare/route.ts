import { NextRequest, NextResponse } from 'next/server';
import * as comparePipelines from '@/lib/embroidery/compare-pipelines';
import { comparePipelineResults } from '@/lib/embroidery/compare-metrics';

export const maxDuration = 25;

const MAX_BODY_SIZE = 10 * 1024 * 1024;
const SUPPORTED_FORMATS: comparePipelines.EmbroideryComparisonFormat[] = ['dst', 'pes', 'jef', 'vp3', 'exp'];

export async function POST(request: NextRequest) {
  try {
    const contentLength = request.headers.get('content-length');
    if (contentLength && parseInt(contentLength, 10) > MAX_BODY_SIZE) {
      return NextResponse.json(
        { success: false, error: 'Payload too large. Maximum size is 10 MB.' },
        { status: 413 },
      );
    }

    const body = await request.json() as comparePipelines.EmbroideryPipelineComparisonRequest;

    if (!body.svg || typeof body.svg !== 'string' || body.svg.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: 'svg is required.' },
        { status: 400 },
      );
    }

    if (!body.format || !SUPPORTED_FORMATS.includes(body.format)) {
      return NextResponse.json(
        { success: false, error: 'format must be one of dst, pes, jef, vp3, exp.' },
        { status: 400 },
      );
    }

    const [legacy, modern] = await Promise.all([
      comparePipelines.runLegacyPipelineSafely(body),
      comparePipelines.runModernPipelineSafely(body),
    ]);

    return NextResponse.json({
      success: true,
      format: body.format,
      legacy,
      modern,
      comparison: comparePipelineResults(legacy, modern),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { success: false, error: `Embroidery comparison failed: ${message}` },
      { status: 500 },
    );
  }
}
