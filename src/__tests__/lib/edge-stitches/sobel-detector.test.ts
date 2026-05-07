import {
  imageDataToGrayscale,
  sobelEdgeDetect,
} from '@/lib/processing/edge-stitches/sobel-detector';

// ---------------------------------------------------------------------------
// imageDataToGrayscale
// ---------------------------------------------------------------------------
describe('imageDataToGrayscale', () => {
  it('converts RGBA data to grayscale Float32Array of correct length', () => {
    const width = 3;
    const height = 2;
    // 6 pixels, each 4 bytes RGBA
    const data = new Uint8ClampedArray(width * height * 4);
    // Fill with white (R=255, G=255, B=255, A=255)
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = 255;
    }

    const gray = imageDataToGrayscale(data, width, height);

    expect(gray).toBeInstanceOf(Float32Array);
    expect(gray.length).toBe(6);
  });

  it('produces ~0 for pure black pixels', () => {
    const data = new Uint8ClampedArray(4); // 1x1 black pixel
    data[0] = 0;
    data[1] = 0;
    data[2] = 0;
    data[3] = 255;

    const gray = imageDataToGrayscale(data, 1, 1);
    expect(gray[0]).toBeCloseTo(0, 5);
  });

  it('produces ~255 for pure white pixels', () => {
    const data = new Uint8ClampedArray(4); // 1x1 white pixel
    data[0] = 255;
    data[1] = 255;
    data[2] = 255;
    data[3] = 255;

    const gray = imageDataToGrayscale(data, 1, 1);
    // 0.299*255 + 0.587*255 + 0.114*255 = 255.0
    expect(gray[0]).toBeCloseTo(255, 1);
  });

  it('produces known luminance for pure red (R=255, G=0, B=0)', () => {
    const data = new Uint8ClampedArray(4);
    data[0] = 255;
    data[1] = 0;
    data[2] = 0;
    data[3] = 255;

    const gray = imageDataToGrayscale(data, 1, 1);
    // 0.299 * 255 = 76.245
    expect(gray[0]).toBeCloseTo(76.245, 1);
  });

  it('produces known luminance for pure green (R=0, G=255, B=0)', () => {
    const data = new Uint8ClampedArray(4);
    data[0] = 0;
    data[1] = 255;
    data[2] = 0;
    data[3] = 255;

    const gray = imageDataToGrayscale(data, 1, 1);
    // 0.587 * 255 = 149.685
    expect(gray[0]).toBeCloseTo(149.685, 1);
  });

  it('handles a 2x2 image with mixed colors', () => {
    const data = new Uint8ClampedArray(16);
    // Pixel 0: black
    data[0] = 0; data[1] = 0; data[2] = 0; data[3] = 255;
    // Pixel 1: white
    data[4] = 255; data[5] = 255; data[6] = 255; data[7] = 255;
    // Pixel 2: red
    data[8] = 255; data[9] = 0; data[10] = 0; data[11] = 255;
    // Pixel 3: green
    data[12] = 0; data[13] = 255; data[14] = 0; data[15] = 255;

    const gray = imageDataToGrayscale(data, 2, 2);
    expect(gray.length).toBe(4);
    expect(gray[0]).toBeCloseTo(0, 1);        // black
    expect(gray[1]).toBeCloseTo(255, 1);      // white
    expect(gray[2]).toBeCloseTo(76.245, 1);   // red
    expect(gray[3]).toBeCloseTo(149.685, 1);  // green
  });
});

// ---------------------------------------------------------------------------
// sobelEdgeDetect
// ---------------------------------------------------------------------------
describe('sobelEdgeDetect', () => {
  it('returns output with same dimensions as input', () => {
    const width = 10;
    const height = 10;
    const gray = new Float32Array(width * height);
    const edgeMag = sobelEdgeDetect(gray, width, height);

    expect(edgeMag).toBeInstanceOf(Float32Array);
    expect(edgeMag.length).toBe(width * height);
  });

  it('produces near-zero edges for a uniform image', () => {
    const width = 5;
    const height = 5;
    const gray = new Float32Array(width * height);
    gray.fill(128); // Uniform mid-gray

    const edgeMag = sobelEdgeDetect(gray, width, height);

    // Interior pixels should have near-zero edges
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        expect(edgeMag[y * width + x]).toBeCloseTo(0, 5);
      }
    }
  });

  it('produces high edge magnitude at a sharp vertical boundary', () => {
    const width = 10;
    const height = 10;
    const gray = new Float32Array(width * height);

    // Left half = black (0), right half = white (255)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        gray[y * width + x] = x < 5 ? 0 : 255;
      }
    }

    const edgeMag = sobelEdgeDetect(gray, width, height);

    // The boundary is between columns 4 and 5
    // Sobel should detect strong edges at columns 4 and 5 (interior rows)
    const edgeAtBoundary = edgeMag[5 * width + 5]; // Row 5, Col 5
    const uniformArea = edgeMag[5 * width + 1];     // Row 5, Col 1 (far from edge)

    expect(edgeAtBoundary).toBeGreaterThan(100);
    expect(uniformArea).toBeCloseTo(0, 5);
  });

  it('produces high edge magnitude at a sharp horizontal boundary', () => {
    const width = 10;
    const height = 10;
    const gray = new Float32Array(width * height);

    // Top half = black, bottom half = white
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        gray[y * width + x] = y < 5 ? 0 : 255;
      }
    }

    const edgeMag = sobelEdgeDetect(gray, width, height);

    // Edge at row 5, mid column
    const edgeAtBoundary = edgeMag[5 * width + 5];
    const uniformArea = edgeMag[1 * width + 5]; // Far from edge

    expect(edgeAtBoundary).toBeGreaterThan(100);
    expect(uniformArea).toBeCloseTo(0, 5);
  });

  it('border pixels remain zero (Sobel kernel cannot compute at edges)', () => {
    const width = 5;
    const height = 5;
    const gray = new Float32Array(width * height);
    // Random-ish values
    for (let i = 0; i < gray.length; i++) gray[i] = i * 10;

    const edgeMag = sobelEdgeDetect(gray, width, height);

    // Top row
    for (let x = 0; x < width; x++) {
      expect(edgeMag[0 * width + x]).toBe(0);
    }
    // Bottom row
    for (let x = 0; x < width; x++) {
      expect(edgeMag[(height - 1) * width + x]).toBe(0);
    }
    // Left column
    for (let y = 0; y < height; y++) {
      expect(edgeMag[y * width + 0]).toBe(0);
    }
    // Right column
    for (let y = 0; y < height; y++) {
      expect(edgeMag[y * width + (width - 1)]).toBe(0);
    }
  });
});
