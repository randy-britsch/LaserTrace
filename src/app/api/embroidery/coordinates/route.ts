import { NextRequest, NextResponse } from 'next/server';
import {
  generateStitchCoordinates,
  renderCoordinatePreviewSvg,
} from '@/lib/embroidery/generate-coordinates';
import type {
  EmbroideryCoordinatesRequest,
  EmbroideryCoordinatesResponse,
} from '@/lib/embroidery/stitch-coordinates';

export const maxDuration = 20;

const MAX_BODY_SIZE = 10 * 1024 * 1024;

export async function POST(request: NextRequest) {
  try {
    const contentLength = request.headers.get('content-length');
    if (contentLength && parseInt(contentLength, 10) > MAX_BODY_SIZE) {
      return NextResponse.json(
        { success: false, error: 'Payload too large. Maximum size is 10 MB.' },
        { status: 413 },
      );
    }

    const body = await request.json() as EmbroideryCoordinatesRequest;
    if (!body.plan || typeof body.plan !== 'object') {
      return NextResponse.json(
        { success: false, error: 'plan is required.' },
        { status: 400 },
      );
    }

    if (!Array.isArray(body.plan.operations)) {
      return NextResponse.json(
        { success: false, error: 'plan.operations must be an array.' },
        { status: 400 },
      );
    }

    const coordinatePlan = generateStitchCoordinates(body.plan, body.options);
    const response: EmbroideryCoordinatesResponse = {
      coordinatePlan,
      previewSvg: renderCoordinatePreviewSvg(coordinatePlan),
    };

    return NextResponse.json({
      success: true,
      ...response,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { success: false, error: `Embroidery coordinates failed: ${message}` },
      { status: 500 },
    );
  }
}
