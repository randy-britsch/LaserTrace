import { inspectRasterUpload, resolveSvgUpload } from '@/lib/svg-upload';

describe('resolveSvgUpload', () => {
  it('routes an Inkscape raster-only SVG wrapper through image tracing', () => {
    const svg = `<?xml version="1.0"?>
      <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
        <g><image width="10" height="20" xlink:href="data:image/png;base64,YWJj&#10;ZA==" /></g>
      </svg>`;

    expect(resolveSvgUpload(svg)).toEqual({
      svgText: null,
      rasterImageData: 'data:image/png;base64,YWJjZA==',
      classification: 'raster-only',
      warning: null,
    });
  });

  it('supports the modern href attribute for embedded raster images', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/jpeg;base64,YWJj" /></svg>';

    expect(resolveSvgUpload(svg).rasterImageData).toBe('data:image/jpeg;base64,YWJj');
  });

  it('keeps genuine vector SVG uploads as SVG content', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L10 10" /></svg>';

    expect(resolveSvgUpload(svg)).toEqual({
      svgText: svg,
      rasterImageData: null,
      classification: 'native-vector',
      warning: null,
    });
  });

  it('blocks mixed raster and vector artwork with an actionable warning', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,YWJj" /><rect width="10" height="10" /></svg>';

    expect(resolveSvgUpload(svg)).toMatchObject({
      svgText: null,
      rasterImageData: null,
      classification: 'mixed-vector-raster',
      warning: expect.stringContaining('Flatten it to a PNG'),
    });
  });

  it.each([
    ['malformed SVG', '<svg><path></svg>', 'malformed'],
    ['external image', '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.com/art.png" /></svg>', 'externally linked images'],
    ['live text', '<svg xmlns="http://www.w3.org/2000/svg"><text>LaserTrace</text></svg>', 'live SVG text or fonts'],
    ['use clone', '<svg xmlns="http://www.w3.org/2000/svg"><defs><path id="p" d="M0 0L1 1" /></defs><use href="#p" /></svg>', '<use> clones'],
    ['transform', '<svg xmlns="http://www.w3.org/2000/svg"><path transform="scale(2)" d="M0 0L1 1" /></svg>', 'element transforms'],
    ['CSS class', '<svg xmlns="http://www.w3.org/2000/svg"><path class="ink" d="M0 0L1 1" /></svg>', 'CSS classes'],
    ['clip path', '<svg xmlns="http://www.w3.org/2000/svg"><clipPath id="c"><path d="M0 0L1 1" /></clipPath><path clip-path="url(#c)" d="M0 0L1 1" /></svg>', 'clipping paths or masks'],
    ['filter', '<svg xmlns="http://www.w3.org/2000/svg"><filter id="f"/><path filter="url(#f)" d="M0 0L1 1" /></svg>', 'filters'],
    ['gradient', '<svg xmlns="http://www.w3.org/2000/svg"><linearGradient id="g"/><path fill="url(#g)" d="M0 0L1 1" /></svg>', 'gradients'],
    ['pattern', '<svg xmlns="http://www.w3.org/2000/svg"><pattern id="p"/><path fill="url(#p)" d="M0 0L1 1" /></svg>', 'patterns'],
  ])('blocks %s before conversion', (_name, svg, reason) => {
    expect(resolveSvgUpload(svg)).toMatchObject({
      classification: 'external-or-unsupported',
      svgText: null,
      rasterImageData: null,
      warning: expect.stringContaining(reason),
    });
  });

  it('normalizes basic vector shapes to paths', () => {
    const result = resolveSvgUpload('<svg xmlns="http://www.w3.org/2000/svg"><rect x="2" y="3" width="10" height="20" fill="#123456" /></svg>');

    expect(result.classification).toBe('native-vector');
    expect(result.svgText).toContain('<path fill="#123456" d="M 2 3 H 12 V 23 H 2 Z"');
    expect(result.svgText).not.toContain('<rect');
  });

  it('blocks empty SVGs instead of allowing zero-stitch output', () => {
    expect(resolveSvgUpload('<svg xmlns="http://www.w3.org/2000/svg" />')).toMatchObject({
      classification: 'external-or-unsupported',
      warning: expect.stringContaining('no supported vector paths'),
    });
  });

  it('blocks SVG elements that do not produce drawable paths', () => {
    expect(resolveSvgUpload('<svg xmlns="http://www.w3.org/2000/svg"><rect width="0" height="0" /></svg>')).toMatchObject({
      classification: 'external-or-unsupported',
      warning: expect.stringContaining('no drawable vector paths'),
    });
  });

  it('blocks malformed path data that cannot produce stitches', () => {
    expect(resolveSvgUpload('<svg xmlns="http://www.w3.org/2000/svg"><path d="M" /></svg>')).toMatchObject({
      classification: 'external-or-unsupported',
      warning: expect.stringContaining('no drawable vector paths'),
    });
  });
});

describe('inspectRasterUpload', () => {
  it.each([
    ['PNG', 'data:image/png;base64,iVBORw0KGgo='],
    ['JPEG', 'data:image/jpeg;base64,/9j/4AAQSkY='],
    ['WebP', 'data:image/webp;base64,UklGRgAAAABXRUJQ'],
    ['BMP', 'data:image/bmp;base64,Qk0AAAA='],
  ])('accepts a valid %s signature', (_format, data) => {
    expect(inspectRasterUpload(data)).toBeNull();
  });

  it('rejects a renamed non-image file', () => {
    expect(inspectRasterUpload('data:image/png;base64,PHN2Zz48L3N2Zz4=')).toContain('contents do not match');
  });

  it('rejects unsupported and corrupt raster data', () => {
    expect(inspectRasterUpload('data:image/gif;base64,R0lGODlh')).toContain('not a supported');
    expect(inspectRasterUpload('data:image/jpeg;base64,not-base64!')).toContain('not a supported');
  });
});