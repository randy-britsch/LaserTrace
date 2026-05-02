import { digitizeText, textToSvgPath, DEFAULT_LETTERING_SETTINGS, FONTS } from '@/lib/processing/lettering';
import { STITCH, JUMP } from '@/lib/processing/stitch';

describe('digitizeText', () => {
  it('should generate stitches for basic text', () => {
    const stitches = digitizeText({ ...DEFAULT_LETTERING_SETTINGS, text: 'HELLO' });
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should produce STITCH and JUMP commands only', () => {
    const stitches = digitizeText({ ...DEFAULT_LETTERING_SETTINGS, text: 'AB' });
    for (const s of stitches) {
      expect([STITCH, JUMP]).toContain(s.cmd);
    }
  });

  it('should return empty for empty text', () => {
    const stitches = digitizeText({ ...DEFAULT_LETTERING_SETTINGS, text: '' });
    expect(stitches.length).toBe(0);
  });

  it('should return empty for whitespace-only text', () => {
    const stitches = digitizeText({ ...DEFAULT_LETTERING_SETTINGS, text: '   ' });
    expect(stitches.length).toBe(0);
  });

  it('should handle multi-line text', () => {
    const stitches = digitizeText({ ...DEFAULT_LETTERING_SETTINGS, text: 'HI\nBYE' });
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should handle numbers and punctuation', () => {
    const stitches = digitizeText({ ...DEFAULT_LETTERING_SETTINGS, text: '123!' });
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should scale with heightMm', () => {
    const small = digitizeText({ ...DEFAULT_LETTERING_SETTINGS, text: 'A', heightMm: 5 });
    const big = digitizeText({ ...DEFAULT_LETTERING_SETTINGS, text: 'A', heightMm: 20 });
    // Bigger should produce more stitches with bean stitch
    expect(big.length).toBeGreaterThan(small.length);
  });

  it('should produce more stitches with bean stitch enabled', () => {
    const bean = digitizeText({ ...DEFAULT_LETTERING_SETTINGS, text: 'A', useBeanStitch: true });
    const running = digitizeText({ ...DEFAULT_LETTERING_SETTINGS, text: 'A', useBeanStitch: false });
    expect(bean.length).toBeGreaterThan(running.length);
  });

  it('should work with script font', () => {
    const stitches = digitizeText({ ...DEFAULT_LETTERING_SETTINGS, text: 'ABC', font: 'script' });
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should work with serif font', () => {
    const stitches = digitizeText({ ...DEFAULT_LETTERING_SETTINGS, text: 'XYZ', font: 'serif' });
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should handle unknown characters gracefully', () => {
    // ~ is not in the font, should fall back to ? or skip
    const stitches = digitizeText({ ...DEFAULT_LETTERING_SETTINGS, text: '~' });
    // May produce stitches for '?' fallback or be empty
    expect(stitches).toBeDefined();
  });
});

describe('textToSvgPath', () => {
  it('should generate SVG path for basic text', () => {
    const path = textToSvgPath({ ...DEFAULT_LETTERING_SETTINGS, text: 'HELLO' });
    expect(path).toContain('M');
    expect(path).toContain('L');
  });

  it('should return empty for empty text', () => {
    const path = textToSvgPath({ ...DEFAULT_LETTERING_SETTINGS, text: '' });
    expect(path).toBe('');
  });

  it('should handle multi-line text', () => {
    const path = textToSvgPath({ ...DEFAULT_LETTERING_SETTINGS, text: 'A\nB' });
    expect(path.length).toBeGreaterThan(0);
  });

  it('should include position offsets', () => {
    const path = textToSvgPath({ ...DEFAULT_LETTERING_SETTINGS, text: 'A', x: 50, y: 30 });
    // First M command should be offset by x=50, y=30
    const match = path.match(/M([\d.]+) ([\d.]+)/);
    expect(match).not.toBeNull();
    if (match) {
      const mx = parseFloat(match[1]);
      const my = parseFloat(match[2]);
      expect(mx).toBeGreaterThanOrEqual(50);
      expect(my).toBeGreaterThanOrEqual(30);
    }
  });
});

describe('FONTS', () => {
  it('should have three fonts defined', () => {
    expect(FONTS.block).toBeDefined();
    expect(FONTS.script).toBeDefined();
    expect(FONTS.serif).toBeDefined();
  });

  it('should have A-Z in block font', () => {
    for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
      expect(FONTS.block[ch]).toBeDefined();
      expect(FONTS.block[ch].length).toBeGreaterThan(0);
    }
  });

  it('should have 0-9 in all fonts', () => {
    for (const font of ['block', 'script', 'serif'] as const) {
      for (const d of '0123456789') {
        expect(FONTS[font][d]).toBeDefined();
      }
    }
  });

  it('should have punctuation in all fonts', () => {
    for (const font of ['block', 'script', 'serif'] as const) {
      expect(FONTS[font]['!']).toBeDefined();
      expect(FONTS[font]['?']).toBeDefined();
      expect(FONTS[font]['.']).toBeDefined();
    }
  });
});
