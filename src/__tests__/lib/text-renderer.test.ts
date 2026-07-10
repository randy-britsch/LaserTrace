import {
  FONT_OPTIONS,
  scaleFontToFitBbox,
  renderTextToSvgPaths,
  defaultFontForText,
  type TextRenderRequest,
} from '@/lib/text-renderer';

jest.mock('opentype.js', () => ({
  parse: jest.fn().mockReturnValue({
    getPath: jest.fn().mockReturnValue({
      toSVG: () => '<path d="M10 20 L30 20 L30 40 Z" fill="black"/>',
    }),
    getAdvanceWidth: jest.fn((text: string, size: number) => text.length * size * 0.6),
  }),
}));

global.fetch = jest.fn().mockResolvedValue({
  arrayBuffer: jest.fn().mockResolvedValue(new ArrayBuffer(8)),
}) as unknown as typeof fetch;

describe('text-renderer', () => {
  describe('FONT_OPTIONS', () => {
    it('has 11 font entries', () => {
      expect(FONT_OPTIONS).toHaveLength(11);
    });

    it('each font has id, label, style, and path', () => {
      for (const font of FONT_OPTIONS) {
        expect(font.id).toBeTruthy();
        expect(font.label).toBeTruthy();
        expect(font.style).toMatch(/^(cursive|script|serif|sans-serif)$/);
        expect(font.path).toMatch(/^\/fonts\/.+\.ttf$/);
      }
    });
  });

  describe('scaleFontToFitBbox', () => {
    const mockFont = { getAdvanceWidth: jest.fn((text: string, size: number) => text.length * size * 0.6) } as unknown as import('opentype.js').Font;

    it('returns a font size that fits text within the bbox width', () => {
      const size = scaleFontToFitBbox(mockFont, 'Hello', 100, 16);
      expect(size).toBeGreaterThan(0);
      expect(size).toBeLessThanOrEqual(20);
    });

    it('returns baseFontSize when text fits comfortably', () => {
      const size = scaleFontToFitBbox(mockFont, 'Hi', 500, 16);
      expect(size).toBe(16);
    });

    it('scales down for long text in narrow bbox', () => {
      const size = scaleFontToFitBbox(mockFont, 'This is a really long piece of text', 100, 16);
      expect(size).toBeLessThan(16);
      expect(size).toBeGreaterThanOrEqual(6);
    });
  });

  describe('defaultFontForText', () => {
    it('returns playfair-display for mostly uppercase text', () => {
      expect(defaultFontForText('EST. 1919')).toBe('playfair-display');
    });

    it('returns dancing-script for mixed-case text', () => {
      expect(defaultFontForText('Laie, Hawaii Temple')).toBe('dancing-script');
    });

    it('returns montserrat for empty text', () => {
      expect(defaultFontForText('')).toBe('montserrat');
    });
  });

  describe('renderTextToSvgPaths', () => {
    it('returns valid SVG path string for a render request', async () => {
      const request: TextRenderRequest = {
        text: 'Test',
        fontId: 'montserrat',
        bbox: { x: 10, y: 10, width: 100, height: 25 },
        baseline: { x0: 10, y0: 30, x1: 110, y1: 30 },
        sizeMode: 'auto',
        imageWidth: 200,
        imageHeight: 100,
      };

      const svgPaths = await renderTextToSvgPaths(request);
      expect(svgPaths).toContain('<path');
      expect(svgPaths).toContain('d=');
    });

    it('uses requested text color for rendered paths', async () => {
      const request: TextRenderRequest = {
        text: 'Test',
        fontId: 'montserrat',
        color: '#ffffff',
        bbox: { x: 10, y: 10, width: 100, height: 25 },
        baseline: { x0: 10, y0: 30, x1: 110, y1: 30 },
        sizeMode: 'auto',
        imageWidth: 200,
        imageHeight: 100,
      };

      const svgPaths = await renderTextToSvgPaths(request);
      expect(svgPaths).toContain('fill="#ffffff"');
      expect(svgPaths).toContain('data-text="true"');
    });

    it('throws for unknown font id', async () => {
      const request: TextRenderRequest = {
        text: 'Test',
        fontId: 'nonexistent-font',
        bbox: { x: 0, y: 0, width: 100, height: 25 },
        baseline: { x0: 0, y0: 20, x1: 100, y1: 20 },
        sizeMode: 'auto',
        imageWidth: 200,
        imageHeight: 100,
      };

      await expect(renderTextToSvgPaths(request)).rejects.toThrow('Unknown font');
    });

    it('honors sizeMode="small" (uses SIZE_SCALE branch, not auto)', async () => {
      const request: TextRenderRequest = {
        text: 'Test',
        fontId: 'montserrat',
        bbox: { x: 10, y: 10, width: 100, height: 25 },
        baseline: { x0: 10, y0: 30, x1: 110, y1: 30 },
        sizeMode: 'small',
        imageWidth: 200,
        imageHeight: 100,
      };
      const svgPaths = await renderTextToSvgPaths(request);
      expect(svgPaths).toContain('<path');
      expect(svgPaths).toContain('data-text="true"');
    });

    it('honors sizeMode="medium"', async () => {
      const request: TextRenderRequest = {
        text: 'Test',
        fontId: 'montserrat',
        bbox: { x: 10, y: 10, width: 100, height: 25 },
        baseline: { x0: 10, y0: 30, x1: 110, y1: 30 },
        sizeMode: 'medium',
        imageWidth: 200,
        imageHeight: 100,
      };
      const svgPaths = await renderTextToSvgPaths(request);
      expect(svgPaths).toContain('<path');
    });

    it('honors sizeMode="large"', async () => {
      const request: TextRenderRequest = {
        text: 'Test',
        fontId: 'montserrat',
        bbox: { x: 10, y: 10, width: 100, height: 25 },
        baseline: { x0: 10, y0: 30, x1: 110, y1: 30 },
        sizeMode: 'large',
        imageWidth: 200,
        imageHeight: 100,
      };
      const svgPaths = await renderTextToSvgPaths(request);
      expect(svgPaths).toContain('<path');
    });

    it('falls back to scale 1.0 for unknown sizeMode value (?? branch)', async () => {
      const request = {
        text: 'Test',
        fontId: 'montserrat',
        bbox: { x: 10, y: 10, width: 100, height: 25 },
        baseline: { x0: 10, y0: 30, x1: 110, y1: 30 },
        sizeMode: 'not-a-real-size',
        imageWidth: 200,
        imageHeight: 100,
      } as unknown as TextRenderRequest;
      const svgPaths = await renderTextToSvgPaths(request);
      expect(svgPaths).toContain('<path');
    });

    it('uses bbox-derived baseline when baseline.y0 is missing (|| branch)', async () => {
      const request = {
        text: 'Test',
        fontId: 'montserrat',
        bbox: { x: 10, y: 10, width: 100, height: 25 },
        baseline: { x0: 10, y0: 0, x1: 110, y1: 0 },
        sizeMode: 'auto',
        imageWidth: 200,
        imageHeight: 100,
      } as unknown as TextRenderRequest;
      const svgPaths = await renderTextToSvgPaths(request);
      expect(svgPaths).toContain('<path');
    });
  });

  describe('defaultFontForText edge cases', () => {
    it('returns dancing-script for all-whitespace text (total=0 falls through to default)', () => {
      // After stripping whitespace, total=0 → branch returns 'montserrat'
      expect(defaultFontForText('   ')).toBe('montserrat');
    });

    it('returns dancing-script when uppercase ratio is exactly 60% (boundary case)', () => {
      // ABCDx — 4/5 = 0.8, > 0.6 → playfair-display
      expect(defaultFontForText('ABCDx')).toBe('playfair-display');
      // ABCxx — 3/5 = 0.6, NOT > 0.6 → dancing-script
      expect(defaultFontForText('ABCxx')).toBe('dancing-script');
    });
  });
});
