import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { POST } from '@/app/api/color-trace/route';

jest.setTimeout(60000);

it('traces bold white-backed multicolor print without filling letter counters or sewing the background', async () => {
  const width = 500;
  const height = 500;
  const source = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="500" height="500" fill="white"/>
    <path d="M30 30h105v100H30z M60 55h45v50H60z" fill="#04287f" fill-rule="evenodd"/>
    <path d="M170 30h130v100H170z" fill="#0759bb"/>
    <path d="M30 180h260v110H30z" fill="#c90008"/>
    <path d="M320 180h130v110H320z" fill="#ffca00"/>
    <path d="M30 330h260v110H30z" fill="#4caf18"/>
  </svg>`)).png().toBuffer();

  const response = await POST(new NextRequest('http://localhost/api/color-trace', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      imageData: `data:image/png;base64,${source.toString('base64')}`,
      hoopWidth: 159,
      hoopHeight: 159,
      artworkStyle: 'logo',
      traceProfile: 'opaque-bold-lettering',
    }),
  }));
  const trace = await response.json();
  expect(response.status).toBe(200);
  expect(trace.success).toBe(true);
  expect(trace.detectedColors).toHaveLength(5);
  expect(trace.svg).toContain('data-stitch-role="fill-region"');

  const { data, info } = await sharp(Buffer.from(trace.svg)).flatten({ background: '#ffffff' })
    .raw().toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number) => Array.from(data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3));
  expect(pixel(82, 80)).toEqual([255, 255, 255]);
  expect(pixel(15, 15)).toEqual([255, 255, 255]);
  expect(pixel(42, 42)).not.toEqual([255, 255, 255]);
  expect(pixel(200, 65)).not.toEqual([255, 255, 255]);
  expect(pixel(100, 220)).not.toEqual([255, 255, 255]);
  expect(pixel(370, 230)).not.toEqual([255, 255, 255]);
  expect(pixel(100, 380)).not.toEqual([255, 255, 255]);
});

it('keeps neutral utensil inks alongside three bright lettering inks', async () => {
  const source = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500">
    <rect width="500" height="500" fill="white"/>
    <path d="M30 60h80v180H30z M48 85h12v105H48z M78 85h12v105H78z" fill="#777777" fill-rule="evenodd"/>
    <path d="M390 60h80v180h-80z M410 85h40v110h-40z" fill="#080808" fill-rule="evenodd"/>
    <path d="M150 60h200v95H150z" fill="#d40505"/>
    <path d="M150 185h200v95H150z" fill="#087a08"/>
    <path d="M60 325h380v105H60z" fill="#e2a900"/>
  </svg>`)).png().toBuffer();
  const response = await POST(new NextRequest('http://localhost/api/color-trace', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      imageData: `data:image/png;base64,${source.toString('base64')}`,
      hoopWidth: 100, hoopHeight: 100, artworkStyle: 'logo',
      traceProfile: 'opaque-bold-lettering',
    }),
  }));
  const trace = await response.json();
  expect(response.status).toBe(200);
  expect(trace.detectedColors).toHaveLength(5);
  expect(trace.detectedColors).not.toContain('#ffffff');
  const { data, info } = await sharp(Buffer.from(trace.svg)).flatten({ background: '#ffffff' })
    .raw().toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number) => Array.from(data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3));
  expect(pixel(40, 70)[0]).toBeGreaterThan(50);
  expect(pixel(40, 70)[0]).toBeLessThan(170);
  expect(pixel(420, 70)[0]).toBeLessThan(40);
  expect(pixel(55, 120)).toEqual([255, 255, 255]);
  expect(pixel(420, 120)).toEqual([255, 255, 255]);
  expect(pixel(250, 100)).not.toEqual([255, 255, 255]);
  expect(pixel(250, 225)).not.toEqual([255, 255, 255]);
  expect(pixel(250, 360)).not.toEqual([255, 255, 255]);
});
