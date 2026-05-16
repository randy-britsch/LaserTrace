import {
  FONT_OPTIONS,
  scaleFontToFitBbox,
  renderTextToSvgPaths,
  defaultFontForText,
  type TextRenderRequest,
} from '@/lib/text-renderer';

// Mock opentype.js since font files aren't available in test env
jest.mock('opentype.js', () => ({
  load: jest.fn().mockResolvedValue({
    getPath: jest.fn().mockReturnValue({
      toSVG: () => '<path d="M10 20 L30 20 L30 40 Z" fill="black"/>',
    }),
  }),
}));

describe('text-renderer', () => {
  describe('FONT_OPTIONS', () => {
    it('has 6 font entries', () => {
      expect(FONT_OPTIONS).toHaveLength(6);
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
    it('returns a font size that fits text within the bbox width', () => {
      const size = scaleFontToFitBbox('Hello', 100, 20, 16);
      expect(size).toBeGreaterThan(0);
      expect(size).toBeLessThanOrEqual(20);
    });

    it('returns baseFontSize when text fits comfortably', () => {
      const size = scaleFontToFitBbox('Hi', 500, 30, 16);
      expect(size).toBe(16);
    });

    it('scales down for long text in narrow bbox', () => {
      const size = scaleFontToFitBbox('This is a really long piece of text', 100, 20, 16);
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
      expect(svgPaths).toContain('fill="none"');
      expect(svgPaths).toContain('stroke=');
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
  });
});
