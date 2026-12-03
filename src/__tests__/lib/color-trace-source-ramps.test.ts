import { classifyFlatSourceColorRamps, inferFourColorBotanicalLayerOrder } from '@/lib/color-trace-helpers';

describe('flat source color ramps', () => {
  const background = [252, 248, 239];
  const text = [79, 112, 80];
  const leaf = [188, 188, 160];
  const petal = [234, 222, 206];
  const center = [214, 176, 129];

  it('preserves pale artwork around lettering and removes fragmented color aliases', () => {
    const width = 100;
    const height = 100;
    const pixels = new Uint8Array(width * height * 3);
    const alpha = new Uint8Array(width * height).fill(255);
    const set = (x: number, y: number, rgb: number[]) => {
      pixels.set(rgb, (y * width + x) * 3);
    };
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const rgb = y >= 43 && y < 48 && x >= 10 && x < 90 ? text
        : ((y >= 5 && y < 25) || (y >= 70 && y < 90)) && x >= 40 && x < 60 ? leaf
        : y >= 12 && y < 22 && x >= 75 && x < 85 ? center
        : y >= 5 && y < 25 && x >= 65 && x < 90 ? petal
        : background;
      set(x, y, rgb);
      if (rgb === background) alpha[y * width + x] = 0;
    }
    // Many isolated edge pixels can look like a separate thread color to a
    // nearest-palette classifier. They must follow the actual dark ink.
    for (let x = 10; x < 90; x += 2) set(x, 43, [115, 134, 107]);
    const palette = [text, [115, 134, 107], leaf, petal, center, [240, 243, 229]];
    const result = classifyFlatSourceColorRamps(pixels, alpha, palette, width, height);

    expect(result).not.toBeNull();
    expect(result![43 * width + 10]).toBe(0);
    expect(result![15 * width + 45]).toBe(2);
    expect(result![80 * width + 45]).toBe(2);
    expect(result![10 * width + 70]).toBe(3);
    expect(result![15 * width + 80]).toBe(4);
    expect(result![50 * width + 50]).toBe(255);
    expect(new Set(result)).toEqual(new Set([0, 2, 3, 4, 255]));
  });

  it('leaves continuous-tone sources on the normal classifier path', () => {
    const width = 80;
    const height = 80;
    const pixels = new Uint8Array(width * height * 3);
    const alpha = new Uint8Array(width * height).fill(255);
    for (let i = 0; i < width * height; i++) {
      pixels.set([i % 256, Math.floor(i / 256), (i * 13) % 256], i * 3);
    }
    expect(classifyFlatSourceColorRamps(pixels, alpha,
      [text, leaf, petal, center], width, height)).toBeNull();
  });

  it('keeps white fabric logos on the established logo classifier path', () => {
    const width = 20;
    const height = 20;
    const pixels = new Uint8Array(width * height * 3).fill(255);
    const alpha = new Uint8Array(width * height).fill(255);
    expect(classifyFlatSourceColorRamps(pixels, alpha,
      [text, leaf, petal, center], width, height)).toBeNull();
  });

  it('orders botanical layers with foliage below petals, centers, and dark ink', () => {
    expect(inferFourColorBotanicalLayerOrder([
      { hex: '#4f7050', hue: 122, luminance: 100 },
      { hex: '#d8ba92', hue: 37, luminance: 185 },
      { hex: '#eadecd', hue: 35, luminance: 220 },
      { hex: '#b6c0a8', hue: 84, luminance: 185 },
    ])).toEqual(['#b6c0a8', '#eadecd', '#d8ba92', '#4f7050']);
    expect(inferFourColorBotanicalLayerOrder([
      { hex: '#223344', hue: 210, luminance: 48 },
      { hex: '#334455', hue: 210, luminance: 65 },
      { hex: '#445566', hue: 210, luminance: 82 },
      { hex: '#556677', hue: 210, luminance: 99 },
    ])).toBeNull();
  });
});
