import { emitLayeredSvg, type LayerDraft, type PathDraft } from '@/lib/perception/builders/utils/svg-emit';

describe('builders/utils/svg-emit', () => {
  const hoopMm = { widthMm: 100, heightMm: 100 };
  const imageDims = { widthPx: 200, heightPx: 200 };

  it('emits root <svg> with viewBox in px and width/height in mm', () => {
    const { svgXml } = emitLayeredSvg([], imageDims, hoopMm, 'logo');
    expect(svgXml).toContain('viewBox="0 0 200 200"');
    expect(svgXml).toContain('width="100mm"');
    expect(svgXml).toContain('height="100mm"');
    expect(svgXml).toContain('xmlns="http://www.w3.org/2000/svg"');
  });

  it('emits one <g id="..."> per layer with group fill and data-* metadata', () => {
    const layers: LayerDraft[] = [
      {
        id: 'petals_outer',
        threadColor: '#c8324f',
        stitchOrder: 10,
        sourceFeatureIds: ['petal-0'],
        paths: [{ d: 'M0,0 L10,0 Z' } as PathDraft],
      },
    ];
    const { svgXml } = emitLayeredSvg(layers, imageDims, hoopMm, 'botanical');
    expect(svgXml).toContain('<g id="petals_outer" fill="#c8324f"');
    expect(svgXml).toContain('data-thread-color="#c8324f"');
    expect(svgXml).toContain('data-stitch-order="10"');
  });

  it('duplicates group fill onto every child <path>', () => {
    const layers: LayerDraft[] = [
      {
        id: 'L1',
        threadColor: '#abc123',
        stitchOrder: 10,
        sourceFeatureIds: [],
        paths: [{ d: 'M0,0' }, { d: 'M1,1' }],
      },
    ];
    const { svgXml } = emitLayeredSvg(layers, imageDims, hoopMm, 'logo');
    const pathMatches = svgXml.match(/<path[^>]*fill="#abc123"/g);
    expect(pathMatches?.length).toBe(2);
  });

  it('honors stroke when path opts in via strokeOnly=true', () => {
    const layers: LayerDraft[] = [
      {
        id: 'outline',
        threadColor: '#000000',
        stitchOrder: 20,
        sourceFeatureIds: [],
        paths: [{ d: 'M0,0 L10,10', strokeOnly: true }],
      },
    ];
    const { svgXml } = emitLayeredSvg(layers, imageDims, hoopMm, 'cartoon');
    expect(svgXml).toMatch(/<path[^>]*stroke="#000000"[^>]*fill="none"/);
  });

  it('emits layers in stitchOrder ascending (lower first in document order)', () => {
    const layers: LayerDraft[] = [
      { id: 'top', threadColor: '#fff', stitchOrder: 30, sourceFeatureIds: [], paths: [{ d: 'M' }] },
      { id: 'bot', threadColor: '#000', stitchOrder: 10, sourceFeatureIds: [], paths: [{ d: 'M' }] },
      { id: 'mid', threadColor: '#888', stitchOrder: 20, sourceFeatureIds: [], paths: [{ d: 'M' }] },
    ];
    const { svgXml } = emitLayeredSvg(layers, imageDims, hoopMm, 'logo');
    const botIdx = svgXml.indexOf('id="bot"');
    const midIdx = svgXml.indexOf('id="mid"');
    const topIdx = svgXml.indexOf('id="top"');
    expect(botIdx).toBeLessThan(midIdx);
    expect(midIdx).toBeLessThan(topIdx);
  });

  it('returns metadata keyed by layer id with the input fields', () => {
    const layers: LayerDraft[] = [
      {
        id: 'face_outline',
        threadColor: '#222',
        stitchOrder: 20,
        sourceFeatureIds: ['outline-0'],
        paths: [{ d: 'M0,0' }],
      },
    ];
    const { metadata } = emitLayeredSvg(layers, imageDims, hoopMm, 'cartoon');
    expect(metadata.face_outline).toEqual({
      id: 'face_outline',
      threadColor: '#222',
      stitchOrder: 20,
      sourceFeatureIds: ['outline-0'],
    });
  });

  it('skips empty layers (no paths) without emitting a <g>', () => {
    const layers: LayerDraft[] = [
      { id: 'kept', threadColor: '#111', stitchOrder: 10, sourceFeatureIds: [], paths: [{ d: 'M' }] },
      { id: 'skipped', threadColor: '#222', stitchOrder: 20, sourceFeatureIds: [], paths: [] },
    ];
    const { svgXml, metadata } = emitLayeredSvg(layers, imageDims, hoopMm, 'logo');
    expect(svgXml).toContain('id="kept"');
    expect(svgXml).not.toContain('id="skipped"');
    expect(metadata.skipped).toBeUndefined();
  });
});
