import { NextRequest, NextResponse } from 'next/server';
import {
  writeDebugEmbroideryFile,
  type DebugEmbroideryFormat,
} from '@/lib/embroidery/coordinate-writer-adapter';
import {
  toWriterInput,
  type WriterInput,
} from '@/lib/embroidery/writer-input';
import type { StitchCoordinatePlan } from '@/lib/embroidery/stitch-coordinates';

export const maxDuration = 20;

const MAX_BODY_SIZE = 10 * 1024 * 1024;
const SUPPORTED_FORMATS: DebugEmbroideryFormat[] = ['dst', 'pes', 'jef', 'vp3', 'exp'];

interface EmbroideryDebugExportRequest {
  coordinatePlan?: StitchCoordinatePlan;
  format?: DebugEmbroideryFormat;
}

export async function POST(request: NextRequest) {
  try {
    const contentLength = request.headers.get('content-length');
    if (contentLength && parseInt(contentLength, 10) > MAX_BODY_SIZE) {
      return NextResponse.json(
        { success: false, error: 'Payload too large. Maximum size is 10 MB.' },
        { status: 413 },
      );
    }

    const body = await request.json() as EmbroideryDebugExportRequest;

    if (!body.coordinatePlan || typeof body.coordinatePlan !== 'object') {
      return NextResponse.json(
        { success: false, error: 'coordinatePlan is required.' },
        { status: 400 },
      );
    }

    if (!body.format || !SUPPORTED_FORMATS.includes(body.format)) {
      return NextResponse.json(
        { success: false, error: 'format must be one of dst, pes, jef, vp3, exp.' },
        { status: 400 },
      );
    }

    let writerInput: WriterInput;
    try {
      writerInput = toWriterInput(body.coordinatePlan);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid coordinatePlan payload.';
      return NextResponse.json(
        { success: false, error: message },
        { status: 400 },
      );
    }

    const result = writeDebugEmbroideryFile(writerInput, body.format);
    const filename = `experimental-stitch-coordinate-plan.${result.extension}`;

    return NextResponse.json({
      success: true,
      writerInput,
      fileBase64: Buffer.from(result.bytes).toString('base64'),
      filename,
      mimeType: result.mimeType,
      warnings: writerInput.warnings,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { success: false, error: `Debug export failed: ${message}` },
      { status: 500 },
    );
  }
}
