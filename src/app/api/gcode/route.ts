/**
 * POST /api/gcode
 *
 * Accepts SVG content and G-code settings.
 * Returns GRBL-compatible G-code for laser engraving.
 */

import { NextRequest, NextResponse } from 'next/server';
import { svgToGcode } from '@/lib/processing';
import type { GcodeSettings } from '@/lib/types';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { svg, settings } = body as {
      svg: string;
      settings: GcodeSettings;
    };

    if (!svg) {
      return NextResponse.json(
        { success: false, error: 'No SVG content provided' },
        { status: 400 },
      );
    }

    // Validate settings
    const validatedSettings: GcodeSettings = {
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
    };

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
