import {
  hexToRgb,
  rgbToHex,
  colorDistanceSq,
  classifyPixelToPalette,
  createPaletteClassifier,
  simpleColorDistanceSq,
  medianCut,
  detectEdgeBackground,
  applyPaletteIndexMap,
  createCartoonRenderPaletteMap,
  extractDominantColors,
  getCartoonRenderProtectedColors,
  getCartoonRenderSmoothingProtection,
  isLikelyCartoonRenderTrace,
  isLikelyFlatColorCartoonTrace,
  isLikelyLineArtSource,
  isLikelyLogoOrFlatGraphicTrace,
  isLikelySoftRenderedSource,
  hasLikelyCharacterInk,
  shouldSkipNearWhitePixel,
  smoothCartoonRenderColorAssignment,
  smoothFlatCartoonColorAssignment,
  smoothFlatGraphicColorAssignment,
  smoothShadedColorAssignment,
} from '@/lib/color-quantization';

describe('hexToRgb', () => {
  it('parses black', () => {
    expect(hexToRgb('#000000')).toEqual([0, 0, 0]);
  });

  it('parses white', () => {
    expect(hexToRgb('#ffffff')).toEqual([255, 255, 255]);
  });

  it('parses red', () => {
    expect(hexToRgb('#ff0000')).toEqual([255, 0, 0]);
  });

  it('parses green', () => {
    expect(hexToRgb('#00ff00')).toEqual([0, 255, 0]);
  });

  it('parses blue', () => {
    expect(hexToRgb('#0000ff')).toEqual([0, 0, 255]);
  });

  it('parses arbitrary color', () => {
    expect(hexToRgb('#1a2b3c')).toEqual([26, 43, 60]);
  });

  it('handles without hash prefix', () => {
    expect(hexToRgb('ff8800')).toEqual([255, 136, 0]);
  });
});

describe('rgbToHex', () => {
  it('converts black', () => {
    expect(rgbToHex(0, 0, 0)).toBe('#000000');
  });

  it('converts white', () => {
    expect(rgbToHex(255, 255, 255)).toBe('#ffffff');
  });

  it('converts red', () => {
    expect(rgbToHex(255, 0, 0)).toBe('#ff0000');
  });

  it('converts arbitrary color', () => {
    expect(rgbToHex(26, 43, 60)).toBe('#1a2b3c');
  });

  it('clamps values below 0', () => {
    expect(rgbToHex(-10, 0, 0)).toBe('#000000');
  });

  it('clamps values above 255', () => {
    expect(rgbToHex(300, 255, 255)).toBe('#ffffff');
  });

  it('rounds fractional values', () => {
    expect(rgbToHex(127.6, 0, 0)).toBe('#800000');
  });
});

describe('colorDistanceSq', () => {
  it('returns 0 for identical colors', () => {
    expect(colorDistanceSq(100, 100, 100, 100, 100, 100)).toBe(0);
  });

  it('returns positive for different colors', () => {
    expect(colorDistanceSq(255, 0, 0, 0, 255, 0)).toBeGreaterThan(0);
  });

  it('is symmetric', () => {
    const d1 = colorDistanceSq(255, 0, 0, 0, 0, 255);
    const d2 = colorDistanceSq(0, 0, 255, 255, 0, 0);
    expect(d1).toBeCloseTo(d2, 5);
  });

  it('weighs green channel higher than red', () => {
    const dRed = colorDistanceSq(200, 100, 100, 100, 100, 100);
    const dGreen = colorDistanceSq(100, 200, 100, 100, 100, 100);
    expect(dGreen).toBeGreaterThan(dRed);
  });

  it('black vs white produces large distance', () => {
    const d = colorDistanceSq(0, 0, 0, 255, 255, 255);
    expect(d).toBeGreaterThan(100000);
  });
});

describe('simpleColorDistanceSq', () => {
  it('returns 0 for identical colors', () => {
    expect(simpleColorDistanceSq(50, 50, 50, 50, 50, 50)).toBe(0);
  });

  it('returns sum of squared differences', () => {
    expect(simpleColorDistanceSq(10, 20, 30, 13, 24, 25)).toBe(9 + 16 + 25);
  });

  it('is symmetric', () => {
    const d1 = simpleColorDistanceSq(255, 0, 0, 0, 255, 0);
    const d2 = simpleColorDistanceSq(0, 255, 0, 255, 0, 0);
    expect(d1).toBe(d2);
  });
});

describe('classifyPixelToPalette', () => {
  const knucklesPalette = [
    '#ffffff',
    '#c0c4cb',
    '#f89a4f',
    '#5e626a',
    '#e51014',
    '#294f1f',
    '#000000',
  ].map(hexToRgb);
  const orangeIdx = 2;
  const redIdx = 4;
  const greenIdx = 5;
  const blackIdx = 6;

  it('routes dark red shadows to red instead of black or green', () => {
    const classify = createPaletteClassifier(knucklesPalette);

    expect(classify(50, 5, 5)).toBe(redIdx);
    expect(classify(80, 10, 10)).toBe(redIdx);
  });

  it('uses low-luminance hue tint for dark low-saturation red pixels', () => {
    expect(classifyPixelToPalette(20, 18, 18, knucklesPalette)).toBe(redIdx);
    expect(classifyPixelToPalette(50, 45, 45, knucklesPalette)).toBe(redIdx);
  });

  it('keeps neutral black outline pixels black', () => {
    expect(classifyPixelToPalette(0, 0, 0, knucklesPalette)).toBe(blackIdx);
    expect(classifyPixelToPalette(20, 20, 20, knucklesPalette)).toBe(blackIdx);
    expect(classifyPixelToPalette(20, 19, 19, knucklesPalette)).toBe(blackIdx);
  });

  it('keeps near-white glove and eye pixels in the white thread', () => {
    const whiteIdx = 0;

    expect(classifyPixelToPalette(225, 226, 225, knucklesPalette)).toBe(whiteIdx);
    expect(classifyPixelToPalette(238, 238, 236, knucklesPalette)).toBe(whiteIdx);
  });

  it('matches a pale tinted fill before applying the neutral-white override', () => {
    const palette = ['#e8f0e9', '#ffffff'].map(hexToRgb);
    const classify = createPaletteClassifier(palette);

    expect(classify(232, 240, 233)).toBe(0);
    expect(classify(255, 255, 255)).toBe(1);
  });

  it('uses hue to keep dark tan muzzle pixels in the orange family', () => {
    expect(classifyPixelToPalette(45, 40, 37, knucklesPalette)).toBe(orangeIdx);
  });

  it('keeps low-saturation green-tinted shoe greys in the grey family', () => {
    const darkGreyIdx = 3;

    expect(classifyPixelToPalette(55, 65, 58, knucklesPalette)).toBe(darkGreyIdx);
    expect(classifyPixelToPalette(75, 84, 78, knucklesPalette)).toBe(darkGreyIdx);
    expect(classifyPixelToPalette(120, 142, 130, knucklesPalette)).toBe(darkGreyIdx);
  });

  it('keeps blue-tinted grey pixels grey when there is no matching blue palette family', () => {
    const darkGreyIdx = 3;

    expect(classifyPixelToPalette(80, 86, 92, knucklesPalette)).toBe(darkGreyIdx);
  });

  it('can keep pale blue character regions in a chromatic family for cartoon renders', () => {
    const palette = ['#7aa7c0', '#83868b', '#1d1c1c'].map(hexToRgb);
    const classifyCartoon = createPaletteClassifier(palette, {
      preferChromaticLowSaturation: true,
    });

    expect(classifyCartoon(155, 185, 198)).toBe(0);
  });

  it('keeps a warm-tinted neutral pixel on a closer gray thread in cartoon renders', () => {
    const palette = ['#030202', '#1e1d1c', '#fda347', '#6c6865', '#aea8a4', '#ffffff'].map(hexToRgb);
    const classifyCartoon = createPaletteClassifier(palette, {
      preferChromaticLowSaturation: true,
    });

    expect(classifyCartoon(174, 168, 164)).toBe(4);
    expect(classifyCartoon(75, 72, 70)).toBe(3);
  });

  it('still maps green-tinted shadow pixels to the green palette family', () => {
    expect(classifyPixelToPalette(20, 24, 18, knucklesPalette)).toBe(greenIdx);
  });

  it('routes very dark faintly-tinted pixels (cartoon pupils) to a dark thread, not to a far-away hue cluster', () => {
    // Floyd's pupil pixels in source: ~(50, 19, 36), (40, 17, 32), (54, 29, 44).
    // Without the dark-pixel rescue, classifier picks bright magenta because
    // the pupil shares R-dominant hue with hair, even though a dark palette
    // entry is ~30× closer in RGB. Either true black or the very dark brown
    // (#3b2f27, lum 50) is an acceptable visual result.
    const floydPalette = [
      '#1d1c1c',
      '#3b2f27',
      '#32455c',
      '#454343',
      '#4a5c75',
      '#a2336b',
      '#6c5945',
      '#81507e',
      '#666d95',
      '#aa7097',
      '#80a3b8',
      '#ffffff',
    ].map(hexToRgb);
    const darkIndices = [0, 1]; // #1d1c1c (black) or #3b2f27 (very dark brown)
    expect(darkIndices).toContain(classifyPixelToPalette(50, 19, 36, floydPalette));
    expect(darkIndices).toContain(classifyPixelToPalette(40, 17, 32, floydPalette));
    expect(darkIndices).toContain(classifyPixelToPalette(54, 29, 44, floydPalette));
  });
});

describe('isLikelyFlatColorCartoonTrace', () => {
  const knucklesPalette = [
    '#ffffff',
    '#c0c4cb',
    '#f89a4f',
    '#5e626a',
    '#e51014',
    '#294f1f',
    '#000000',
  ].map(hexToRgb);

  it('detects flat-color cartoon artwork with saturated regions and black outlines', () => {
    const counts = [
      12_000,
      4_000,
      5_000,
      4_000,
      35_000,
      3_000,
      8_000,
    ];

    expect(isLikelyFlatColorCartoonTrace(knucklesPalette, counts, 71_000)).toBe(true);
  });

  it('does not treat mostly monochrome line art as flat-color cartoon', () => {
    const palette = ['#ffffff', '#222222'].map(hexToRgb);
    const counts = [2_000, 30_000];

    expect(isLikelyFlatColorCartoonTrace(palette, counts, 32_000)).toBe(false);
  });

  it('does not trigger when there is no outline-like dark achromatic color', () => {
    const palette = ['#ffffff', '#e51014', '#f89a4f', '#294f1f'].map(hexToRgb);
    const counts = [10_000, 35_000, 5_000, 3_000];

    expect(isLikelyFlatColorCartoonTrace(palette, counts, 53_000)).toBe(false);
  });

  it('does not treat shaded character art with small dark details as flat cartoon', () => {
    const floydLikePalette = [
      '#e65da9',
      '#933b68',
      '#8fb0c2',
      '#56646c',
      '#222222',
      '#f7f4ef',
      '#5b70c7',
    ].map(hexToRgb);
    const counts = [
      18_000,
      12_000,
      11_000,
      3_000,
      1_500,
      1_000,
      1_500,
    ];

    expect(isLikelyFlatColorCartoonTrace(floydLikePalette, counts, 48_000)).toBe(false);
  });

  it('does not treat same-hue shaded color families as flat cartoon even with enough dark pixels', () => {
    const shadedMagentaPalette = [
      '#f06ab6',
      '#8a355f',
      '#8fb0c2',
      '#222222',
      '#ffffff',
    ].map(hexToRgb);
    const counts = [
      18_000,
      10_000,
      12_000,
      4_000,
      2_000,
    ];

    expect(isLikelyFlatColorCartoonTrace(shadedMagentaPalette, counts, 46_000)).toBe(false);
  });
});

describe('isLikelyLogoOrFlatGraphicTrace', () => {
  it('detects logos and flat graphics without requiring black outlines', () => {
    const palette = ['#ffffff', '#e51014', '#2563eb', '#16a34a'].map(hexToRgb);
    const counts = [8_000, 20_000, 12_000, 10_000];

    expect(isLikelyLogoOrFlatGraphicTrace(palette, counts, 50_000)).toBe(true);
  });

  it('does not treat same-hue character shading as a flat logo', () => {
    const palette = ['#e65da9', '#933b68', '#8fb0c2', '#56646c', '#222222', '#f7f4ef'].map(hexToRgb);
    const counts = [18_000, 12_000, 11_000, 3_000, 1_500, 1_000];

    expect(isLikelyLogoOrFlatGraphicTrace(palette, counts, 46_500)).toBe(false);
  });
});

describe('isLikelyCartoonRenderTrace', () => {
  it('detects plush or rendered character art with same-hue shaded color families', () => {
    const floydLikePalette = [
      '#e65da9',
      '#933b68',
      '#8fb0c2',
      '#56646c',
      '#222222',
      '#f7f4ef',
      '#5b70c7',
    ].map(hexToRgb);
    const counts = [
      18_000,
      12_000,
      11_000,
      3_000,
      1_500,
      1_000,
      1_500,
    ];

    expect(isLikelyCartoonRenderTrace(floydLikePalette, counts, 48_000)).toBe(true);
  });

  it('does not route ordinary flat logos through the character simplifier', () => {
    const palette = ['#ffffff', '#e51014', '#2563eb', '#16a34a'].map(hexToRgb);
    const counts = [8_000, 20_000, 12_000, 10_000];

    expect(isLikelyCartoonRenderTrace(palette, counts, 50_000)).toBe(false);
  });
});

describe('isLikelySoftRenderedSource', () => {
  it('detects limited-hue soft rendered character artwork', () => {
    const width = 48;
    const height = 48;
    const data = new Uint8Array(width * height * 3);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (x < width * 0.6) {
          data[i * 3] = 115 + Math.round(x * 1.8);
          data[i * 3 + 1] = 25 + Math.round(y * 0.45);
          data[i * 3 + 2] = 75 + Math.round((x + y) * 0.55);
        } else {
          data[i * 3] = 75 + Math.round(y * 0.5);
          data[i * 3 + 1] = 125 + Math.round(x * 0.7);
          data[i * 3 + 2] = 155 + Math.round(y * 0.85);
        }
      }
    }

    expect(isLikelySoftRenderedSource(data, width, height)).toBe(true);
  });

  it('does not treat a flat logo palette as a soft render', () => {
    const width = 48;
    const height = 48;
    const data = new Uint8Array(width * height * 3);
    const colors: Array<[number, number, number]> = [
      [229, 16, 20],
      [255, 255, 255],
      [20, 80, 180],
      [20, 20, 20],
    ];

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const color = colors[(x < width / 2 ? 0 : 1) + (y < height / 2 ? 0 : 2)];
        data[i * 3] = color[0];
        data[i * 3 + 1] = color[1];
        data[i * 3 + 2] = color[2];
      }
    }

    expect(isLikelySoftRenderedSource(data, width, height)).toBe(false);
  });
});

describe('hasLikelyCharacterInk', () => {
  it('detects dark neutral outlines mixed with chromatic character colors', () => {
    const width = 80;
    const height = 80;
    const data = new Uint8Array(width * height * 3);

    for (let i = 0; i < width * height; i++) {
      const x = i % width;
      const y = Math.floor(i / width);
      const color: [number, number, number] = x < 20
        ? [20, 20, 18]
        : y < 40
          ? [210, 55, 175]
          : [220, 210, 55];
      data[i * 3] = color[0];
      data[i * 3 + 1] = color[1];
      data[i * 3 + 2] = color[2];
    }

    expect(hasLikelyCharacterInk(data, width, height)).toBe(true);
  });

  it('does not treat dark chromatic floral stems as character ink', () => {
    const width = 80;
    const height = 80;
    const data = new Uint8Array(width * height * 3);

    for (let i = 0; i < width * height; i++) {
      const x = i % width;
      const y = Math.floor(i / width);
      const color: [number, number, number] = x < 25
        ? [35, 99, 54]
        : y < 40
          ? [207, 59, 50]
          : [231, 191, 131];
      data[i * 3] = color[0];
      data[i * 3 + 1] = color[1];
      data[i * 3 + 2] = color[2];
    }

    expect(hasLikelyCharacterInk(data, width, height)).toBe(false);
  });
});

describe('isLikelyLineArtSource', () => {
  it('detects black neutral line art on a white field', () => {
    const width = 96;
    const height = 96;
    const data = new Uint8Array(width * height * 3);

    for (let i = 0; i < width * height; i++) {
      const x = i % width;
      const y = Math.floor(i / width);
      const onLine = Math.abs(x - 48) <= 2 || Math.abs(y - 48) <= 2 || Math.abs(x - y) <= 1;
      const color: [number, number, number] = onLine
        ? [8, 8, 8]
        : [252, 252, 250];
      data[i * 3] = color[0];
      data[i * 3 + 1] = color[1];
      data[i * 3 + 2] = color[2];
    }

    expect(isLikelyLineArtSource(data, width, height)).toBe(true);
  });

  it('does not treat colorful character artwork as line art', () => {
    const width = 80;
    const height = 80;
    const data = new Uint8Array(width * height * 3);

    for (let i = 0; i < width * height; i++) {
      const x = i % width;
      const y = Math.floor(i / width);
      const color: [number, number, number] = x < 16
        ? [18, 18, 18]
        : y < 40
          ? [215, 55, 170]
          : [225, 205, 45];
      data[i * 3] = color[0];
      data[i * 3 + 1] = color[1];
      data[i * 3 + 2] = color[2];
    }

    expect(isLikelyLineArtSource(data, width, height)).toBe(false);
  });
});

describe('createCartoonRenderPaletteMap', () => {
  it('collapses same-hue texture shades to the dominant thread color', () => {
    const palette = ['#e65da9', '#933b68', '#8fb0c2', '#56646c', '#222222'].map(hexToRgb);
    const counts = [18_000, 12_000, 11_000, 3_000, 1_500];
    const map = createCartoonRenderPaletteMap(palette, counts, 45_500);

    expect(map[1]).toBe(0);
    expect(map[0]).toBe(0);
    expect(map[2]).toBe(2);
    expect(map[4]).toBe(4);
  });

  it('does not collapse small same-hue character accents into the base color', () => {
    const palette = ['#e51014', '#7c1014', '#ffffff', '#000000'].map(hexToRgb);
    const counts = [35_000, 4_000, 12_000, 8_000];
    const map = createCartoonRenderPaletteMap(palette, counts, 59_000);

    expect(map[0]).toBe(0);
    expect(map[1]).toBe(1);
  });

  it('still collapses large dark same-hue plush texture into the base color', () => {
    const palette = ['#e65da9', '#933b68', '#8fb0c2', '#222222'].map(hexToRgb);
    const counts = [18_000, 12_000, 11_000, 1_500];
    const map = createCartoonRenderPaletteMap(palette, counts, 42_500);

    expect(map[0]).toBe(0);
    expect(map[1]).toBe(0);
    expect(map[2]).toBe(2);
    expect(map[3]).toBe(3);
  });

  it('preserves substantial multi-band same-hue hair shadows as separate thread colors', () => {
    const palette = ['#63173a', '#832250', '#a83871', '#7396ad', '#1d1c1c'].map(hexToRgb);
    const counts = [83_000, 68_000, 63_000, 76_000, 3_000];
    const map = createCartoonRenderPaletteMap(palette, counts, 293_000);

    expect(map[0]).toBe(0);
    expect(map[1]).toBe(1);
    expect(map[2]).toBe(2);
  });

  it('preserves significant two-band saturated cartoon hair shadows', () => {
    const palette = ['#992c56', '#bd3e72', '#76a5bd', '#050605'].map(hexToRgb);
    const counts = [47_234, 107_281, 58_285, 1_255];
    const map = createCartoonRenderPaletteMap(palette, counts, 214_055);

    expect(map[0]).toBe(0);
    expect(map[1]).toBe(1);
  });

  it('uses the lighter common shade as the thread color for plush body regions', () => {
    const palette = ['#4a5c75', '#8fb0c2', '#a6c7d6', '#9c2a62'].map(hexToRgb);
    const counts = [5_000, 10_000, 2_000, 12_000];
    const map = createCartoonRenderPaletteMap(palette, counts, 29_000);

    expect(map[0]).toBe(2);
    expect(map[1]).toBe(2);
    expect(map[2]).toBe(2);
    expect(map[3]).toBe(3);
  });

  it('can remap an assignment in-place while preserving background pixels', () => {
    const assignment = new Uint8Array([0, 1, 255, 2]);

    applyPaletteIndexMap(assignment, [0, 0, 2]);

    expect([...assignment]).toEqual([0, 0, 255, 2]);
  });
});

describe('getCartoonRenderProtectedColors', () => {
  it('protects tiny saturated character details without protecting large texture regions', () => {
    const palette = [
      '#e65da9',
      '#9c2a62',
      '#88b8d0',
      '#5b70c7',
      '#1d1c1c',
      '#ffffff',
    ].map(hexToRgb);
    const counts = [20_000, 9_000, 12_000, 1_000, 2_000, 300];

    const protectedColors = getCartoonRenderProtectedColors(palette, counts, 44_300);

    expect(protectedColors[0]).toBe(false);
    expect(protectedColors[1]).toBe(false);
    expect(protectedColors[2]).toBe(false);
    expect(protectedColors[3]).toBe(true);
    expect(protectedColors[4]).toBe(true);
    expect(protectedColors[5]).toBe(true);
  });

  it('protects small neutral character details without locking larger grey regions', () => {
    const palette = [
      '#e51014',
      '#c0c4cb',
      '#5e626a',
      '#ffffff',
    ].map(hexToRgb);
    const counts = [35_000, 4_000, 3_000, 12_000];

    const protectedColors = getCartoonRenderProtectedColors(palette, counts, 54_000);

    expect(protectedColors[0]).toBe(false);
    // With wider thresholds, small grey regions are now protected to preserve detail
    expect(protectedColors[1]).toBe(true);
    expect(protectedColors[2]).toBe(true);
    expect(protectedColors[3]).toBe(true);
  });

  it('protects small warm hardware and garment details even when they are muted', () => {
    const palette = [
      '#e65da9',
      '#3b2f27',
      '#6e5a45',
      '#7396ad',
    ].map(hexToRgb);
    const counts = [90_000, 4_000, 2_000, 45_000];

    const protectedColors = getCartoonRenderProtectedColors(palette, counts, 141_000);

    expect(protectedColors[0]).toBe(false);
    expect(protectedColors[1]).toBe(true);
    expect(protectedColors[2]).toBe(true);
    expect(protectedColors[3]).toBe(false);
  });

  it('protects dark neutral clothing details even when they exceed the tiny-detail cap', () => {
    const palette = [
      '#e65da9',
      '#8fb0c2',
      '#1d1c1c',
    ].map(hexToRgb);
    const counts = [180_000, 120_000, 16_000];

    const protectedColors = getCartoonRenderProtectedColors(palette, counts, 316_000);

    expect(protectedColors[0]).toBe(false);
    expect(protectedColors[1]).toBe(false);
    expect(protectedColors[2]).toBe(true);
  });
});

describe('getCartoonRenderSmoothingProtection', () => {
  it('protects medium dark clothing regions during smoothing', () => {
    const palette = [
      '#e65da9',
      '#8fb0c2',
      '#1d1c1c',
    ].map(hexToRgb);
    const counts = [180_000, 120_000, 16_000];

    const protectedColors = getCartoonRenderProtectedColors(palette, counts, 316_000);
    const smoothingProtection = getCartoonRenderSmoothingProtection(palette, counts, 316_000);

    expect(protectedColors[2]).toBe(true);
    expect(smoothingProtection[2]).toBe(true);
  });

  it('still protects tiny dark facial and outline details', () => {
    const palette = [
      '#e65da9',
      '#8fb0c2',
      '#1d1c1c',
    ].map(hexToRgb);
    const counts = [180_000, 120_000, 3_000];

    const smoothingProtection = getCartoonRenderSmoothingProtection(palette, counts, 303_000);

    expect(smoothingProtection[2]).toBe(true);
  });
});

describe('medianCut', () => {
  it('returns single averaged color at depth 0', () => {
    const result = medianCut([[100, 0, 0], [200, 0, 0]], 0);
    expect(result).toEqual([[150, 0, 0]]);
  });

  it('handles single pixel', () => {
    const result = medianCut([[42, 100, 200]], 3);
    expect(result).toEqual([[42, 100, 200]]);
  });

  it('handles empty array', () => {
    const result = medianCut([], 3);
    expect(result).toEqual([[0, 0, 0]]);
  });

  it('splits into 2 buckets at depth 1', () => {
    const pixels = [
      [0, 0, 0], [10, 0, 0],
      [200, 0, 0], [210, 0, 0],
    ];
    const result = medianCut(pixels, 1);
    expect(result.length).toBe(2);
  });

  it('splits into 4 buckets at depth 2', () => {
    const pixels = [
      [0, 0, 0], [50, 0, 0],
      [100, 0, 0], [150, 0, 0],
      [200, 0, 0], [250, 0, 0],
      [0, 200, 0], [50, 200, 0],
    ];
    const result = medianCut(pixels, 2);
    expect(result.length).toBe(4);
  });

  it('splits on the channel with widest range', () => {
    const pixels = [
      [100, 0, 0], [100, 0, 255],
      [100, 0, 128], [100, 0, 64],
    ];
    const result = medianCut(pixels, 1);
    expect(result.length).toBe(2);
    expect(result[0][2]).toBeLessThan(result[1][2]);
  });

  it('averages colors within each bucket', () => {
    const result = medianCut([[0, 0, 0], [100, 100, 100]], 0);
    expect(result).toEqual([[50, 50, 50]]);
  });
});

describe('detectEdgeBackground', () => {
  function makePixels(w: number, h: number, fill: [number, number, number]): Uint8Array {
    const data = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      data[i * 3] = fill[0];
      data[i * 3 + 1] = fill[1];
      data[i * 3 + 2] = fill[2];
    }
    return data;
  }

  it('marks all-white image as background', () => {
    const pixels = makePixels(5, 5, [255, 255, 255]);
    const bg = detectEdgeBackground(pixels, 5, 5);
    for (let i = 0; i < 25; i++) {
      expect(bg[i]).toBe(1);
    }
  });

  it('marks all-black image as non-background', () => {
    const pixels = makePixels(5, 5, [0, 0, 0]);
    const bg = detectEdgeBackground(pixels, 5, 5);
    for (let i = 0; i < 25; i++) {
      expect(bg[i]).toBe(0);
    }
  });

  it('preserves interior white region surrounded by dark border', () => {
    const w = 10, h = 10;
    const pixels = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const isBorder = x === 0 || x === w - 1 || y === 0 || y === h - 1
                      || x === 1 || x === w - 2 || y === 1 || y === h - 2;
        pixels[i * 3] = isBorder ? 0 : 255;
        pixels[i * 3 + 1] = isBorder ? 0 : 255;
        pixels[i * 3 + 2] = isBorder ? 0 : 255;
      }
    }
    const bg = detectEdgeBackground(pixels, w, h);
    // Interior white (4,4) should NOT be background — it's enclosed
    expect(bg[4 * w + 4]).toBe(0);
    // Edge dark pixel should NOT be background
    expect(bg[0]).toBe(0);
  });

  it('respects custom threshold', () => {
    const w = 3, h = 3;
    const pixels = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      pixels[i * 3] = 200;
      pixels[i * 3 + 1] = 200;
      pixels[i * 3 + 2] = 200;
    }
    const bgDefault = detectEdgeBackground(pixels, w, h);
    expect(bgDefault[0]).toBe(0); // 200 < 230, not background

    const bgLow = detectEdgeBackground(pixels, w, h, 190);
    expect(bgLow[0]).toBe(1); // 200 > 190, is background
  });

  it('flood-fills from all four edges', () => {
    const w = 5, h = 5;
    const pixels = new Uint8Array(w * h * 3);
    // Dark center, white border
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const isEdge = x === 0 || x === w - 1 || y === 0 || y === h - 1;
        pixels[i * 3] = isEdge ? 255 : 0;
        pixels[i * 3 + 1] = isEdge ? 255 : 0;
        pixels[i * 3 + 2] = isEdge ? 255 : 0;
      }
    }
    const bg = detectEdgeBackground(pixels, w, h);
    expect(bg[0]).toBe(1); // top-left corner
    expect(bg[w - 1]).toBe(1); // top-right corner
    expect(bg[(h - 1) * w]).toBe(1); // bottom-left
    expect(bg[(h - 1) * w + w - 1]).toBe(1); // bottom-right
    expect(bg[2 * w + 2]).toBe(0); // center stays dark
  });

  it('handles 1x1 image', () => {
    const pixels = new Uint8Array([255, 255, 255]);
    const bg = detectEdgeBackground(pixels, 1, 1);
    expect(bg[0]).toBe(1);
  });
});

describe('extractDominantColors', () => {
  function makeUniformPixels(count: number, r: number, g: number, b: number): Uint8Array {
    const data = new Uint8Array(count * 3);
    for (let i = 0; i < count; i++) {
      data[i * 3] = r;
      data[i * 3 + 1] = g;
      data[i * 3 + 2] = b;
    }
    return data;
  }

  it('returns fallback for all-white pixels', () => {
    const pixels = makeUniformPixels(100, 255, 255, 255);
    const result = extractDominantColors(pixels, 100);
    expect(result).toEqual(['#111827']);
  });

  it('detects a single dominant color', () => {
    const pixels = makeUniformPixels(100, 200, 50, 50);
    const result = extractDominantColors(pixels, 100);
    expect(result.length).toBeGreaterThanOrEqual(1);
    const [r, g] = hexToRgb(result[0]);
    expect(r).toBeGreaterThan(150);
    expect(g).toBeLessThan(100);
  });

  it('retains a distinct pale tint alongside white', () => {
    const pixels = new Uint8Array(200 * 3);
    for (let i = 0; i < 100; i++) {
      pixels.set([232, 240, 233], i * 3);
      pixels.set([255, 255, 255], (i + 100) * 3);
    }

    const result = extractDominantColors(pixels, 200, undefined, {
      preserveCharacterDetails: true,
      preserveLogoAccents: true,
      preferBrightBaseColors: true,
    });

    expect(result).toContain('#e8f0e9');
    expect(result).toContain('#ffffff');
  });

  it('separates chromatic and achromatic pixels', () => {
    const data = new Uint8Array(200 * 3);
    // 100 red pixels
    for (let i = 0; i < 100; i++) {
      data[i * 3] = 200;
      data[i * 3 + 1] = 20;
      data[i * 3 + 2] = 20;
    }
    // 100 gray pixels
    for (let i = 100; i < 200; i++) {
      data[i * 3] = 80;
      data[i * 3 + 1] = 80;
      data[i * 3 + 2] = 80;
    }
    const result = extractDominantColors(data, 200);
    expect(result.length).toBeGreaterThanOrEqual(2);
  });

  it('merges down to maxColors when more distinct colors exist (greedy nearest-pair merge)', () => {
    // Five strongly-distinct colors, each with enough pixels to survive the
    // mergeThreshold floor. With maxColors=2 the merge-down loop must run.
    const data = new Uint8Array(500 * 3);
    const seeds: Array<[number, number, number]> = [
      [200, 20, 20],
      [20, 200, 20],
      [20, 20, 200],
      [200, 200, 20],
      [200, 20, 200],
    ];
    for (let s = 0; s < seeds.length; s++) {
      for (let i = s * 100; i < (s + 1) * 100; i++) {
        data[i * 3] = seeds[s][0];
        data[i * 3 + 1] = seeds[s][1];
        data[i * 3 + 2] = seeds[s][2];
      }
    }
    const result = extractDominantColors(data, 500, undefined, { maxColors: 2 });
    expect(result.length).toBeLessThanOrEqual(2);
  });

  it('skips transparent pixels via alphaMask', () => {
    const data = new Uint8Array(10 * 3);
    // All pixels are red
    for (let i = 0; i < 10; i++) {
      data[i * 3] = 200;
      data[i * 3 + 1] = 0;
      data[i * 3 + 2] = 0;
    }
    // But all are transparent
    const alpha = new Uint8Array(10).fill(0);
    const result = extractDominantColors(data, 10, alpha);
    expect(result).toEqual(['#111827']);
  });

  it('includes white thread when white pixels exceed 5%', () => {
    const total = 200;
    const data = new Uint8Array(total * 3);
    // 180 red pixels (chromatic)
    for (let i = 0; i < 180; i++) {
      data[i * 3] = 200;
      data[i * 3 + 1] = 20;
      data[i * 3 + 2] = 20;
    }
    // 20 white pixels (10% = > 5% threshold)
    for (let i = 180; i < 200; i++) {
      data[i * 3] = 255;
      data[i * 3 + 1] = 255;
      data[i * 3 + 2] = 255;
    }
    const result = extractDominantColors(data, total);
    expect(result).toContain('#ffffff');
  });

  it('does not include white thread when white is under 5%', () => {
    const total = 200;
    const data = new Uint8Array(total * 3);
    // 196 red pixels
    for (let i = 0; i < 196; i++) {
      data[i * 3] = 200;
      data[i * 3 + 1] = 20;
      data[i * 3 + 2] = 20;
    }
    // 4 white pixels (2% < 5%)
    for (let i = 196; i < 200; i++) {
      data[i * 3] = 255;
      data[i * 3 + 1] = 255;
      data[i * 3 + 2] = 255;
    }
    const result = extractDominantColors(data, total);
    expect(result).not.toContain('#ffffff');
  });

  it('can include small white subject details with a lower threshold', () => {
    const total = 200;
    const data = new Uint8Array(total * 3);
    // 199 blue pixels
    for (let i = 0; i < 199; i++) {
      data[i * 3] = 40;
      data[i * 3 + 1] = 130;
      data[i * 3 + 2] = 210;
    }
    // 1 white detail pixel (0.5%)
    data[199 * 3] = 255;
    data[199 * 3 + 1] = 255;
    data[199 * 3 + 2] = 255;

    const result = extractDominantColors(data, total, undefined, { whiteMinRatio: 0.004 });

    expect(result).toContain('#ffffff');
  });

  it('caps output at 12 colors', () => {
    const total = 2000;
    const data = new Uint8Array(total * 3);
    for (let i = 0; i < total; i++) {
      data[i * 3] = (i * 17) % 200;
      data[i * 3 + 1] = (i * 31) % 200;
      data[i * 3 + 2] = (i * 47) % 200;
    }
    const result = extractDominantColors(data, total);
    expect(result.length).toBeLessThanOrEqual(12);
  });

  it('adds lighter base-color candidates for cartoon render palettes', () => {
    const total = 1000;
    const data = new Uint8Array(total * 3);
    const ranges: Array<[number, number, [number, number, number]]> = [
      [0, 600, [100, 20, 60]],
      [600, 800, [65, 82, 105]],
      [800, 900, [110, 155, 180]],
      [900, 1000, [170, 215, 230]],
    ];

    for (const [start, end, color] of ranges) {
      for (let i = start; i < end; i++) {
        data[i * 3] = color[0];
        data[i * 3 + 1] = color[1];
        data[i * 3 + 2] = color[2];
      }
    }

    const result = extractDominantColors(data, total, undefined, {
      mergeThreshold: 6000,
      preferBrightBaseColors: true,
      maxColors: 12,
    });

    expect(result.some((color) => {
      const [r, g, b] = hexToRgb(color);
      return r > 130 && g > 175 && b > 190;
    })).toBe(true);
  });

  it('adds tiny character detail candidates for eyes, hardware, and dark clothing', () => {
    const total = 4000;
    const data = new Uint8Array(total * 3);
    let cursor = 0;
    const add = (count: number, color: [number, number, number]) => {
      for (let i = 0; i < count; i++, cursor++) {
        data[cursor * 3] = color[0];
        data[cursor * 3 + 1] = color[1];
        data[cursor * 3 + 2] = color[2];
      }
    };

    add(2600, [226, 83, 166]);
    add(900, [115, 150, 174]);
    add(220, [42, 38, 35]);
    add(160, [250, 250, 248]);
    add(70, [163, 124, 61]);
    add(50, [72, 82, 168]);

    const result = extractDominantColors(data, total, undefined, {
      mergeThreshold: 4000,
      preserveCharacterDetails: true,
      preferBrightBaseColors: true,
      whiteMinRatio: 0.00005,
      maxColors: 16,
    });

    expect(result).toContain('#ffffff');
    expect(result.some((color) => {
      const [r, g, b] = hexToRgb(color);
      return r > 130 && g > 90 && g < 150 && b < 100;
    })).toBe(true);
    expect(result.some((color) => {
      const [r, g, b] = hexToRgb(color);
      return r < 70 && g < 70 && b < 70;
    })).toBe(true);
    expect(result.some((color) => {
      const [r, g, b] = hexToRgb(color);
      return b > 130 && r < 110 && g < 130;
    })).toBe(true);
  });

  it('sorts output by luminance dark to light', () => {
    const total = 200;
    const data = new Uint8Array(total * 3);
    // 100 dark blue
    for (let i = 0; i < 100; i++) {
      data[i * 3] = 0;
      data[i * 3 + 1] = 0;
      data[i * 3 + 2] = 100;
    }
    // 100 bright yellow
    for (let i = 100; i < 200; i++) {
      data[i * 3] = 220;
      data[i * 3 + 1] = 220;
      data[i * 3 + 2] = 0;
    }
    const result = extractDominantColors(data, total);
    if (result.length >= 2) {
      const [r0, g0, b0] = hexToRgb(result[0]);
      const [r1, g1, b1] = hexToRgb(result[result.length - 1]);
      const lum0 = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;
      const lum1 = 0.299 * r1 + 0.587 * g1 + 0.114 * b1;
      expect(lum0).toBeLessThanOrEqual(lum1);
    }
  });

  it('merges perceptually similar colors', () => {
    const total = 200;
    const data = new Uint8Array(total * 3);
    // 100 pixels of rgb(200,50,50)
    for (let i = 0; i < 100; i++) {
      data[i * 3] = 200;
      data[i * 3 + 1] = 50;
      data[i * 3 + 2] = 50;
    }
    // 100 pixels of rgb(205,55,55) — very close
    for (let i = 100; i < 200; i++) {
      data[i * 3] = 205;
      data[i * 3 + 1] = 55;
      data[i * 3 + 2] = 55;
    }
    const result = extractDominantColors(data, total);
    expect(result.length).toBeLessThanOrEqual(2);
  });

  it('handles single achromatic pixel', () => {
    const data = new Uint8Array([80, 80, 80]);
    const result = extractDominantColors(data, 1);
    expect(result.length).toBeGreaterThanOrEqual(1);
  });

  it('handles single chromatic pixel', () => {
    const data = new Uint8Array([200, 30, 30]);
    const result = extractDominantColors(data, 1);
    expect(result.length).toBeGreaterThanOrEqual(1);
  });
});

describe('shouldSkipNearWhitePixel', () => {
  it('skips near-white only when no white thread or preserved subject alpha exists', () => {
    expect(shouldSkipNearWhitePixel(250, 250, 250, {
      hasWhiteThread: false,
      preserveOpaqueNearWhite: false,
    })).toBe(true);
  });

  it('keeps near-white pixels when a white thread is available', () => {
    expect(shouldSkipNearWhitePixel(250, 250, 250, {
      hasWhiteThread: true,
      preserveOpaqueNearWhite: false,
    })).toBe(false);
  });

  it('keeps near-white pixels after background masking has isolated the subject', () => {
    expect(shouldSkipNearWhitePixel(250, 250, 250, {
      hasWhiteThread: false,
      preserveOpaqueNearWhite: true,
    })).toBe(false);
  });
});

describe('smoothShadedColorAssignment', () => {
  it('fills isolated texture fragments with the local majority color', () => {
    const assignment = new Uint8Array([
      255, 1, 1,
      1, 0, 1,
      1, 1, 1,
    ]);

    const smoothed = smoothShadedColorAssignment(assignment, 3, 3, 2, 1);

    expect(smoothed[4]).toBe(1);
    expect(smoothed[0]).toBe(255);
  });
});

describe('smoothFlatCartoonColorAssignment', () => {
  it('preserves connected black linework while still removing isolated specks', () => {
    const width = 7;
    const height = 5;
    const red = 1;
    const black = 0;
    const assignment = new Uint8Array(width * height).fill(red);
    assignment[0] = black;

    for (let x = 1; x <= 5; x++) {
      assignment[2 * width + x] = black;
    }

    const smoothed = smoothFlatCartoonColorAssignment(
      assignment,
      width,
      height,
      2,
      2,
      [true, false],
    );

    expect(smoothed[0]).toBe(red);
    expect(smoothed[2 * width + 3]).toBe(black);
    expect(smoothed[2 * width + 1]).toBe(black);
  });
});

describe('smoothFlatGraphicColorAssignment', () => {
  it('preserves connected logo color regions while removing isolated specks', () => {
    const width = 6;
    const height = 5;
    const red = 0;
    const blue = 1;
    const assignment = new Uint8Array(width * height).fill(red);

    assignment[0] = blue;
    for (let y = 1; y <= 3; y++) {
      for (let x = 3; x <= 5; x++) {
        assignment[y * width + x] = blue;
      }
    }

    const smoothed = smoothFlatGraphicColorAssignment(assignment, width, height, 2, 1);

    expect(smoothed[0]).toBe(red);
    expect(smoothed[2 * width + 4]).toBe(blue);
    expect(smoothed[1 * width + 3]).toBe(blue);
  });
});

describe('smoothCartoonRenderColorAssignment', () => {
  it('smooths soft texture while preserving connected dark facial details', () => {
    const width = 7;
    const height = 5;
    const pink = 0;
    const darkPink = 1;
    const black = 2;
    const assignment = new Uint8Array(width * height).fill(pink);

    assignment[2 * width + 2] = darkPink;
    assignment[1 * width + 4] = black;
    assignment[1 * width + 5] = black;

    const smoothed = smoothCartoonRenderColorAssignment(
      assignment,
      width,
      height,
      3,
      1,
      [false, false, true],
    );

    expect(smoothed[2 * width + 2]).toBe(pink);
    expect(smoothed[1 * width + 4]).toBe(black);
    expect(smoothed[1 * width + 5]).toBe(black);
  });
});
