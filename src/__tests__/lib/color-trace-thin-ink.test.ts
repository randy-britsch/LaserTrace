import {
  classifyWhiteBackedThinInk,
  inferWhiteBackedThinInkAnchors,
  orderThinInkThreads,
} from '@/lib/color-trace-thin-ink';

const WIDTH = 360;
const HEIGHT = 720;
const RED = [180, 40, 50];
const NAVY = [30, 60, 130];
const ORANGE = [235, 150, 30];

function blank(background = [255, 255, 255]) {
  const pixels = new Uint8Array(WIDTH * HEIGHT * 3);
  for (let i = 0; i < WIDTH * HEIGHT; i++) pixels.set(background, i * 3);
  return { pixels, alpha: new Uint8Array(WIDTH * HEIGHT).fill(255) };
}

function paint(pixels: Uint8Array, x: number, y: number, rgb: number[], opacity = 1) {
  const offset = (y * WIDTH + x) * 3;
  for (let c = 0; c < 3; c++) pixels[offset + c] = Math.round(255 + (rgb[c] - 255) * opacity);
}

/** A letter-sized stroke: 3 px wide with a half-opacity anti-aliasing ramp on each side. */
function stroke(pixels: Uint8Array, x: number, y: number, rgb: number[], height = 16) {
  for (let dy = 0; dy < height; dy++) {
    paint(pixels, x - 1, y + dy, rgb, 0.5);
    for (let dx = 0; dx < 3; dx++) paint(pixels, x + dx, y + dy, rgb);
    paint(pixels, x + 3, y + dy, rgb, 0.5);
  }
}

function lettering() {
  const image = blank();
  const colors = [RED, NAVY, ORANGE];
  for (let row = 0; row < 9; row++) {
    for (let column = 0; column < 8; column++) {
      stroke(image.pixels, 20 + column * 40, 30 + row * 70, colors[(row + Math.floor(column / 3)) % 3]);
    }
  }
  return image;
}

const nearest = (anchors: { rgb: number[] }[], rgb: number[]) => anchors.findIndex(anchor =>
  Math.hypot(anchor.rgb[0] - rgb[0], anchor.rgb[1] - rgb[1], anchor.rgb[2] - rgb[2]) < 40);

describe('white-backed thin ink lettering', () => {
  it('finds each ink color of letter-sized strokes on white fabric', () => {
    const { pixels, alpha } = lettering();
    const anchors = inferWhiteBackedThinInkAnchors(pixels, alpha, WIDTH, HEIGHT);

    expect(anchors).toHaveLength(3);
    for (const ink of [RED, NAVY, ORANGE]) expect(nearest(anchors!, ink)).toBeGreaterThanOrEqual(0);
  });

  it('leaves broad flat logos on the established classifier path', () => {
    const { pixels, alpha } = blank();
    for (let y = 100; y < 300; y++) for (let x = 40; x < 180; x++) paint(pixels, x, y, RED);
    for (let y = 400; y < 600; y++) for (let x = 180; x < 320; x++) paint(pixels, x, y, NAVY);

    expect(inferWhiteBackedThinInkAnchors(pixels, alpha, WIDTH, HEIGHT)).toBeNull();
  });

  it('requires white fabric and at least two inks', () => {
    const cream = lettering();
    for (let i = 0; i < WIDTH * HEIGHT; i++) {
      if (cream.pixels[i * 3] === 255 && cream.pixels[i * 3 + 1] === 255) cream.pixels.set([240, 220, 180], i * 3);
    }
    expect(inferWhiteBackedThinInkAnchors(cream.pixels, cream.alpha, WIDTH, HEIGHT)).toBeNull();

    const single = blank();
    for (let row = 0; row < 9; row++) for (let column = 0; column < 8; column++) {
      stroke(single.pixels, 20 + column * 40, 30 + row * 70, NAVY);
    }
    expect(inferWhiteBackedThinInkAnchors(single.pixels, single.alpha, WIDTH, HEIGHT)).toBeNull();
  });

  it('keeps every small stroke in its own ink and never bridges different inks', () => {
    const { pixels, alpha } = lettering();
    const anchors = inferWhiteBackedThinInkAnchors(pixels, alpha, WIDTH, HEIGHT)!;
    const assignment = classifyWhiteBackedThinInk(pixels, alpha, anchors, WIDTH, HEIGHT);

    for (let row = 0; row < 9; row++) {
      for (let column = 0; column < 8; column++) {
        const expected = nearest(anchors, [RED, NAVY, ORANGE][(row + Math.floor(column / 3)) % 3]);
        expect(assignment[(38 + row * 70) * WIDTH + 21 + column * 40]).toBe(expected);
      }
    }
    expect(new Set(assignment)).toEqual(new Set([...anchors.keys(), 255]));
    expect(assignment[10 * WIDTH + 10]).toBe(255);
  });

  it('thickens hairline strokes by one pixel but leaves broad shapes unchanged', () => {
    const { pixels, alpha } = lettering();
    for (let y = 640; y < 700; y++) paint(pixels, 100, y, NAVY);
    for (let y = 600; y < 700; y++) for (let x = 200; x < 300; x++) paint(pixels, x, y, RED);
    const anchors = inferWhiteBackedThinInkAnchors(pixels, alpha, WIDTH, HEIGHT)!;
    const assignment = classifyWhiteBackedThinInk(pixels, alpha, anchors, WIDTH, HEIGHT);
    const navy = nearest(anchors, NAVY);
    const red = nearest(anchors, RED);

    expect(assignment[670 * WIDTH + 100]).toBe(navy);
    expect(assignment[670 * WIDTH + 99]).toBe(navy);
    expect(assignment[670 * WIDTH + 101]).toBe(navy);
    expect(assignment[670 * WIDTH + 98]).toBe(255);
    expect(assignment[650 * WIDTH + 250]).toBe(red);
    expect(assignment[650 * WIDTH + 199]).toBe(255);
    expect(assignment[650 * WIDTH + 300]).toBe(255);
  });

  it('drops speckle only from inks that form broad shapes', () => {
    const { pixels, alpha } = lettering();
    for (let y = 560; y < 700; y++) for (let x = 200; x < 340; x++) paint(pixels, x, y, RED);
    // A 3 px speck of the broad ink, and one of the stroke-only orange ink.
    for (let y = 40; y < 43; y++) paint(pixels, 330, y, RED);
    for (let y = 100; y < 103; y++) paint(pixels, 330, y, ORANGE);
    const anchors = inferWhiteBackedThinInkAnchors(pixels, alpha, WIDTH, HEIGHT)!;
    const assignment = classifyWhiteBackedThinInk(pixels, alpha, anchors, WIDTH, HEIGHT);

    expect(assignment[41 * WIDTH + 330]).toBe(255);
    expect(assignment[101 * WIDTH + 330]).toBe(nearest(anchors, ORANGE));
  });

  it('sews the largest ink first and then lighter threads before darker ones', () => {
    const anchors = [
      { rgb: [30, 60, 130] as [number, number, number], hex: '#1e3c82', shades: [] },
      { rgb: [235, 150, 30] as [number, number, number], hex: '#eb961e', shades: [] },
      { rgb: [180, 40, 50] as [number, number, number], hex: '#b42832', shades: [] },
    ];
    const assignment = new Uint8Array([2, 2, 2, 0, 1, 255]);

    expect(orderThinInkThreads(anchors, assignment)).toEqual(['#b42832', '#eb961e', '#1e3c82']);
  });
});
