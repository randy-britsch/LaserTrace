import { NextRequest, NextResponse } from 'next/server';
import { analyzeEmbroideryImage } from '@/lib/embroidery/analyze';

export const maxDuration = 15;

const MAX_BODY_SIZE = 10 * 1024 * 1024;

interface AnalyzeEmbroideryRequest {
  imageData?: unknown;
}

export async function POST(request: NextRequest) {
  try {
    const contentLength = request.headers.get('content-length');
    if (contentLength && parseInt(contentLength, 10) > MAX_BODY_SIZE) {
      return NextResponse.json(
        { success: false, error: 'Image too large. Maximum size is 10 MB.' },
        { status: 413 },
      );
    }

    const body = await request.json() as AnalyzeEmbroideryRequest;
    if (typeof body.imageData !== 'string' || !body.imageData.trim()) {
      return NextResponse.json(
        { success: false, error: 'No image data provided.' },
        { status: 400 },
      );
    }

    const base64Data = body.imageData.replace(/^data:image\/\w+;base64,/, '');
    const imageBuffer = Buffer.from(base64Data, 'base64');

    const analysis = await analyzeEmbroideryImage(imageBuffer);

    return NextResponse.json({
      success: true,
      analysis,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { success: false, error: `Embroidery analysis failed: ${message}` },
      { status: 500 },
    );
  }
}
