import { resolveSvgUpload } from '@/lib/svg-upload';

describe('resolveSvgUpload', () => {
  it('routes an Inkscape raster-only SVG wrapper through image tracing', () => {
    const svg = `<?xml version="1.0"?>
      <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
        <g><image width="10" height="20" xlink:href="data:image/png;base64,YWJj&#10;ZA==" /></g>
      </svg>`;

    expect(resolveSvgUpload(svg)).toEqual({
      svgText: null,
      rasterImageData: 'data:image/png;base64,YWJjZA==',
    });
  });

  it('supports the modern href attribute for embedded raster images', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/jpeg;base64,YWJj" /></svg>';

    expect(resolveSvgUpload(svg).rasterImageData).toBe('data:image/jpeg;base64,YWJj');
  });

  it('keeps genuine vector SVG uploads as SVG content', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L10 10" /></svg>';

    expect(resolveSvgUpload(svg)).toEqual({ svgText: svg, rasterImageData: null });
  });

  it('keeps mixed raster and vector artwork as SVG content', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,YWJj" /><rect width="10" height="10" /></svg>';

    expect(resolveSvgUpload(svg)).toEqual({ svgText: svg, rasterImageData: null });
  });
});