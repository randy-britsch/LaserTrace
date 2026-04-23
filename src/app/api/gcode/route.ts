/**
 * POST /api/gcode
 *
 * Accepts SVG content (vector mode) or image data (raster mode) with G-code settings.
 * Returns GRBL-compatible G-code for laser engraving.
 */

import { NextRequest, NextResponse } from 'next/server';
import { svgToGcode, imageToRasterGcode } from '@/lib/processing';
import type { RasterImageData } from '@/lib/processing';
import type { GcodeSettings } from '@/lib/types';
import sharp from 'sharp';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { svg, imageData, settings } = body as {
      svg?: string;
      imageData?: string;
      settings: GcodeSettings;
    };

    // Validate settings
    const validatedSettings: GcodeSettings = {
      mode: settings?.mode === 'raster' ? 'raster' : 'vector',
      feedRate: Math.max(1, Math.min(10000, settings?.feedRate ?? 1000)),
      travelFeedRate: Math.max(1, Math.min(10000, settings?.travelFeedRate ?? 3000)),
      laserPowerMax: Math.max(0, Math.min(1000, settings?.laserPowerMax ?? 1000)),
      laserPowerMin: Math.max(0, Math.min(1000, settings?.laserPowerMin ?? 0)),
      headerCommands: Array.isArray(settings?.headerCommands)
        ? settings.headerCommands.filter((c: unknown) => typeof c === 'string')
        : ['G21', 'G90', 'M5'],
      footerCommands: Array.isArray(settings?.footerCommands)
        ? settings.footerCommands.filter((c: unknown) => typeof c === 'string')
        : ['M5', 'G0 X0 Y0'],
      pixelSize: Math.max(0.01, Math.min(1, settings?.pixelSize ?? 0.1)),
      scanDirection: settings?.scanDirection === 'vertical' ? 'vertical' : 'horizontal',
      overscan: Math.max(0, Math.min(10, settings?.overscan ?? 0)),
      biDirectional: settings?.biDirectional !== false,
    };

    if (validatedSettings.mode === 'raster') {
      if (!imageData) {
        return NextResponse.json(
          { success: false, error: 'No image data provided for raster mode' },
          { status: 400 },
        );
      }

      // Decode base64 image to grayscale pixels
      const base64Data = imageData.replace(/^data:image\/\w+;base64,/, '');
      const buffer = Buffer.from(base64Data, 'base64');

      const { data, info } = await sharp(buffer)
        .grayscale()
        .raw()
        .toBuffer({ resolveWithObject: true });

      const rasterData: RasterImageData = {
        pixels: Array.from(data),
        width: info.width,
        height: info.height,
      };

      const gcode = imageToRasterGcode(rasterData, validatedSettings);
      return NextResponse.json({ success: true, gcode });
    }

    // Vector mode
    if (!svg) {
      return NextResponse.json(
        { success: false, error: 'No SVG content provided' },
        { status: 400 },
      );
    }

    const gcode = svgToGcode(svg, validatedSettings);
    return NextResponse.json({ success: true, gcode });
  } catch (error) {
    console.error('G-code generation error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { success: false, error: `G-code generation failed: ${message}` },
      { status: 500 },
    );
  }
}
