/**
 * Tests for POST /api/gcode
 */

import { NextRequest } from 'next/server';
import { POST } from '@/app/api/gcode/route';

function buildRequest(body: Record<string, unknown>): NextRequest {
  return new NextRequest('http://localhost:3000/api/gcode', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
}

const validSvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg"
     width="100.00mm" height="100.00mm"
     viewBox="0 0 100 100">
  <g id="engraving-paths">
    <path d="M10 10 L50 50 L90 10 Z" fill="none" stroke="#000000"/>
  </g>
</svg>`;

describe('POST /api/gcode', () => {
  it('should return 400 when no SVG provided', async () => {
    const req = buildRequest({ svg: '', settings: {} });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
    expect(data.error).toContain('No SVG content');
  });

  it('should successfully generate G-code from valid SVG', async () => {
    const req = buildRequest({
      svg: validSvg,
      settings: {
        feedRate: 1000,
        travelFeedRate: 3000,
        laserPowerMax: 1000,
        laserPowerMin: 0,
        headerCommands: ['G21', 'G90', 'M5'],
        footerCommands: ['M5', 'G0 X0 Y0'],
      },
    });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(typeof data.gcode).toBe('string');
    expect(data.gcode).toContain('G0');
    expect(data.gcode).toContain('G1');
    expect(data.gcode).toContain('M4');
    expect(data.gcode).toContain('M5');
  });

  it('should validate and clamp settings', async () => {
    const req = buildRequest({
      svg: validSvg,
      settings: {
        feedRate: -100,          // should clamp to 1
        travelFeedRate: 999999,  // should clamp to 10000
        laserPowerMax: 5000,     // should clamp to 1000
        laserPowerMin: -5,       // should clamp to 0
        headerCommands: ['G21', 42, null],  // non-strings filtered
        footerCommands: 'not-array',        // should default
      },
    });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(typeof data.gcode).toBe('string');
  });

  it('should use default settings when none provided', async () => {
    const req = buildRequest({
      svg: validSvg,
      settings: null,
    });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
  });

  it('should handle SVG with multiple paths', async () => {
    const multiPathSvg = `<svg width="100.00mm" height="100.00mm" viewBox="0 0 100 100">
      <path d="M10 10 L20 20 Z"/>
      <path d="M30 30 L40 40 Z"/>
    </svg>`;
    const req = buildRequest({
      svg: multiPathSvg,
      settings: {
        feedRate: 1000,
        travelFeedRate: 3000,
        laserPowerMax: 500,
        laserPowerMin: 0,
        headerCommands: ['G21'],
        footerCommands: ['M5'],
      },
    });
    const res = await POST(req);
    const data = await res.json();

    expect(data.success).toBe(true);
    expect(data.gcode).toContain('; Path 0');
    expect(data.gcode).toContain('; Path 1');
  });
});
