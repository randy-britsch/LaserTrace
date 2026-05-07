import { traceEdgeChains } from '@/lib/processing/edge-stitches/chain-tracer';

const MIN_PATH_LENGTH = 20;

// ---------------------------------------------------------------------------
// traceEdgeChains
// ---------------------------------------------------------------------------
describe('traceEdgeChains', () => {
  it('returns empty array for an image with no edges', () => {
    const width = 20;
    const height = 20;
    const edgeMag = new Float32Array(width * height); // all zeros

    const chains = traceEdgeChains(edgeMag, width, height, 50);
    expect(chains).toEqual([]);
  });

  it('returns empty array when all edges are below threshold', () => {
    const width = 20;
    const height = 20;
    const edgeMag = new Float32Array(width * height);
    // Set a weak edge (magnitude 30) along row 5
    for (let x = 1; x < width - 1; x++) {
      edgeMag[5 * width + x] = 30;
    }

    const chains = traceEdgeChains(edgeMag, width, height, 50);
    expect(chains).toEqual([]);
  });

  it('traces a horizontal line that meets MIN_PATH_LENGTH', () => {
    // 30x30 image with a strong horizontal edge along row 15
    const width = 30;
    const height = 30;
    const edgeMag = new Float32Array(width * height);

    // Create a strong horizontal edge spanning 25 pixels (> MIN_PATH_LENGTH=20)
    for (let x = 2; x < 27; x++) {
      edgeMag[15 * width + x] = 200;
    }

    const chains = traceEdgeChains(edgeMag, width, height, 50);

    expect(chains.length).toBeGreaterThanOrEqual(1);
    // The longest chain should have >= MIN_PATH_LENGTH points
    const longest = chains.reduce((a, b) => (a.length > b.length ? a : b));
    expect(longest.length).toBeGreaterThanOrEqual(MIN_PATH_LENGTH);
  });

  it('returned chains have length >= MIN_PATH_LENGTH (20)', () => {
    const width = 50;
    const height = 50;
    const edgeMag = new Float32Array(width * height);

    // Long horizontal edge
    for (let x = 1; x < 48; x++) {
      edgeMag[25 * width + x] = 150;
    }
    // Short edge (only 5 pixels — should be filtered out)
    for (let x = 1; x < 6; x++) {
      edgeMag[10 * width + x] = 150;
    }

    const chains = traceEdgeChains(edgeMag, width, height, 50);

    for (const chain of chains) {
      expect(chain.length).toBeGreaterThanOrEqual(MIN_PATH_LENGTH);
    }
  });

  it('traces a diagonal edge', () => {
    const width = 40;
    const height = 40;
    const edgeMag = new Float32Array(width * height);

    // Diagonal from (2,2) to (32,32) — 31 pixels long
    for (let i = 2; i < 33; i++) {
      edgeMag[i * width + i] = 200;
    }

    const chains = traceEdgeChains(edgeMag, width, height, 50);

    expect(chains.length).toBeGreaterThanOrEqual(1);
    const longest = chains.reduce((a, b) => (a.length > b.length ? a : b));
    expect(longest.length).toBeGreaterThanOrEqual(MIN_PATH_LENGTH);
  });

  it('does not revisit already-visited pixels', () => {
    const width = 30;
    const height = 30;
    const edgeMag = new Float32Array(width * height);

    // Two horizontal lines close together
    for (let x = 2; x < 28; x++) {
      edgeMag[10 * width + x] = 200;
      edgeMag[12 * width + x] = 200;
    }

    const chains = traceEdgeChains(edgeMag, width, height, 50);

    // Collect all points
    const allPoints = chains.flatMap(c => c.map(p => `${p.x},${p.y}`));
    const uniquePoints = new Set(allPoints);

    // No pixel should appear in more than one chain
    expect(uniquePoints.size).toBe(allPoints.length);
  });

  it('returns chains with valid Point objects (x, y properties)', () => {
    const width = 30;
    const height = 30;
    const edgeMag = new Float32Array(width * height);
    for (let x = 2; x < 27; x++) {
      edgeMag[15 * width + x] = 200;
    }

    const chains = traceEdgeChains(edgeMag, width, height, 50);

    for (const chain of chains) {
      for (const point of chain) {
        expect(typeof point.x).toBe('number');
        expect(typeof point.y).toBe('number');
        expect(Number.isFinite(point.x)).toBe(true);
        expect(Number.isFinite(point.y)).toBe(true);
      }
    }
  });
});
