import { AuthoredRunningTextElement, AuthoredSatinTextElement } from '@/lib/processing/stitch-pipeline/elements/authored-satin-text';
import { JUMP, STITCH, TRIM } from '@/lib/processing/stitch-pipeline/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';

describe('AuthoredSatinTextElement', () => {
  it('digitizes authored rails as rung-aware top satin', () => {
    const element = new AuthoredSatinTextElement([
      [{ x: 0, y: 0 }, { x: 12, y: 0 }],
      [{ x: 0, y: 2 }, { x: 12, y: 2 }],
      [{ x: 0, y: 0 }, { x: 0, y: 2 }],
      [{ x: 12, y: 0 }, { x: 12, y: 2 }],
    ], '#000000', 'caption');
    const stitches = element.digitize(DEFAULT_EMBROIDERY_SETTINGS);

    expect(stitches.filter(stitch => stitch.cmd === STITCH).length).toBeGreaterThan(20);
    expect(stitches.some(stitch => stitch.cmd === JUMP)).toBe(false);
    expect(stitches.some(stitch => stitch.cmd === TRIM)).toBe(false);
    expect(Math.max(...stitches.map(stitch => stitch.y))).toBeGreaterThan(1.5);
    expect(Math.min(...stitches.map(stitch => stitch.y))).toBeLessThan(0.5);
  });

  it('uses the authored font satin spacing', () => {
    const rails = [
      [{ x: 0, y: 0 }, { x: 12, y: 0 }],
      [{ x: 0, y: 2 }, { x: 12, y: 2 }],
    ];
    const nativeDensity = new AuthoredSatinTextElement(rails, '#000000', 'caption', 0.2)
      .digitize(DEFAULT_EMBROIDERY_SETTINGS);
    const defaultDensity = new AuthoredSatinTextElement(rails, '#000000', 'caption')
      .digitize(DEFAULT_EMBROIDERY_SETTINGS);

    expect(nativeDensity.filter(stitch => stitch.cmd === STITCH).length)
      .toBeGreaterThan(defaultDensity.filter(stitch => stitch.cmd === STITCH).length);
  });

  it('caps overly sparse authored satin spacing at standard lettering density', () => {
    const rails = [
      [{ x: 0, y: 0 }, { x: 12, y: 0 }],
      [{ x: 0, y: 2 }, { x: 12, y: 2 }],
    ];
    const cappedNativeSpacing = new AuthoredSatinTextElement(rails, '#ffffff', 'caption', 0.4)
      .digitize(DEFAULT_EMBROIDERY_SETTINGS);
    const explicitCap = new AuthoredSatinTextElement(rails, '#ffffff', 'caption', 0.4)
      .digitize(DEFAULT_EMBROIDERY_SETTINGS);

    expect(cappedNativeSpacing).toEqual(explicitCap);
  });

  it('adds the authored center-walk underlay before top satin', () => {
    const rails = [
      [{ x: 0, y: 0 }, { x: 12, y: 0 }],
      [{ x: 0, y: 2 }, { x: 12, y: 2 }],
    ];
    const withUnderlay = new AuthoredSatinTextElement(rails, '#000000', 'caption', 0.25, 1.2)
      .digitize({ ...DEFAULT_EMBROIDERY_SETTINGS, underlayType: 'center_run' });
    const topOnly = new AuthoredSatinTextElement(rails, '#000000', 'caption', 0.25)
      .digitize({ ...DEFAULT_EMBROIDERY_SETTINGS, underlayType: 'none' });

    expect(withUnderlay.filter(stitch => stitch.cmd === STITCH).length)
      .toBeGreaterThan(topOnly.filter(stitch => stitch.cmd === STITCH).length);
    expect(withUnderlay[0].y).toBeCloseTo(1);
  });

  it.each(['center_run', 'edge_run', 'contour', 'zigzag_parallel', 'perpendicular'] as const)(
    'generates %s underlay for authored satin without font-specific underlay metadata', underlayType => {
      const rails = [
        [{ x: 0, y: 0 }, { x: 12, y: 0 }],
        [{ x: 0, y: 2 }, { x: 12, y: 2 }],
      ];
      const element = new AuthoredSatinTextElement(rails, '#000000', 'caption', 0.25);
      const noUnderlay = element.digitize({ ...DEFAULT_EMBROIDERY_SETTINGS, underlayType: 'none' });
      const withUnderlay = element.digitize({ ...DEFAULT_EMBROIDERY_SETTINGS, underlayType });

      expect(withUnderlay.filter(stitch => stitch.cmd === STITCH).length)
        .toBeGreaterThan(noUnderlay.filter(stitch => stitch.cmd === STITCH).length);
      expect(withUnderlay).not.toEqual(noUnderlay);
    },
  );

  it('uses separate satin patterns for edge, contour, parallel zig-zag, and perpendicular underlay', () => {
    const element = new AuthoredSatinTextElement([
      [{ x: 0, y: 0 }, { x: 12, y: 0 }],
      [{ x: 0, y: 2 }, { x: 12, y: 2 }],
    ], '#000000', 'caption', 0.25);
    const edge = element.digitize({ ...DEFAULT_EMBROIDERY_SETTINGS, underlayType: 'edge_run' });
    const contour = element.digitize({ ...DEFAULT_EMBROIDERY_SETTINGS, underlayType: 'contour' });
    const parallel = element.digitize({ ...DEFAULT_EMBROIDERY_SETTINGS, underlayType: 'zigzag_parallel' });
    const perpendicular = element.digitize({ ...DEFAULT_EMBROIDERY_SETTINGS, underlayType: 'perpendicular' });

    expect(contour.filter(stitch => stitch.cmd === STITCH).length)
      .toBeGreaterThan(edge.filter(stitch => stitch.cmd === STITCH).length);
    expect(parallel).not.toEqual(perpendicular);
  });

  it('uses the authored running-stitch length', () => {
    const line = [[{ x: 0, y: 0 }, { x: 12, y: 0 }]];
    const nativeDensity = new AuthoredRunningTextElement(line, '#000000', 'caption', 1.2)
      .digitize(DEFAULT_EMBROIDERY_SETTINGS);
    const defaultDensity = new AuthoredRunningTextElement(line, '#000000', 'caption')
      .digitize(DEFAULT_EMBROIDERY_SETTINGS);

    expect(nativeDensity.filter(stitch => stitch.cmd === STITCH).length)
      .toBeGreaterThan(defaultDensity.filter(stitch => stitch.cmd === STITCH).length);
  });

  it('preserves satin glyph order and uses a conservative script connector', () => {
    const satin = new AuthoredSatinTextElement([
      [{ x: 0, y: 0 }, { x: 8, y: 0 }],
      [{ x: 0, y: 2 }, { x: 8, y: 2 }],
    ], '#ffffff', 'word-0');
    const running = new AuthoredRunningTextElement(
      [[{ x: 0, y: 0 }, { x: 8, y: 0 }]],
      '#ffffff',
      'word-0',
    );

    expect(satin.preserveSequence).toBe(true);
    expect(satin.reversible).toBe(true);
    expect(satin.directBridgeMaxMm).toBe(2.25);
    expect(running.directBridgeMaxMm).toBe(2.25);
  });

  it('splits wide satin swings into machine-safe stitches', () => {
    const element = new AuthoredSatinTextElement([
      [{ x: 0, y: 0 }, { x: 12, y: 0 }],
      [{ x: 0, y: 9 }, { x: 12, y: 9 }],
    ], '#000000', 'caption');
    const stitches = element.digitize(DEFAULT_EMBROIDERY_SETTINGS);
    const lengths = stitches.slice(1).flatMap((stitch, index) => (
      stitch.cmd === STITCH && stitches[index].cmd === STITCH
        ? [Math.hypot(stitch.x - stitches[index].x, stitch.y - stitches[index].y)]
        : []
    ));

    expect(Math.max(...lengths)).toBeLessThanOrEqual(4);
  });

});
