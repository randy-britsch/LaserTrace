/**
 * @jest-environment jsdom
 */

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import EmbroideryExport, { designSizeInHoop, detectMonochromeLineArt, fitPlanToHoopCanvas, hasAuthoredEmbroideryLettering, hasMeasuredSourceOutlineWidths, remapModernPreviewThreadColors, renderRasterLineArtPreviewSvg, resizeImageForApi, rotateImageDataForEmbroidery, shouldUseModernLogoPathPreview, shouldUseSourceFaithfulIllustrationExport, splitAuthoredEmbroideryLetteringSvg, usesLimitedRetracePesRouting, usesTracedSatinLines } from '@/components/EmbroideryExport';
import { detectText } from '@/lib/text-detection';
import { renderTextToSvgPaths, defaultFontForText } from '@/lib/text-renderer';
import { measureEmbroideryText } from '@/lib/embroidery-font-renderer';
import { mergeSvgWithTextPaths } from '@/lib/svg-merge';
import { digitize, STITCH } from '@/lib/processing/stitch';
import * as stitchEncoder from '@/lib/processing/stitch-encoder';
import { digitizeWithEngine } from '@/lib/embroidery-engine';
import { readPes, readDst } from '@/lib/processing/embroidery-reader';
import type { StitchPlan } from '@/lib/processing/stitch';
import { fitBelowImageCaptionBox } from '@/lib/text-overlay-geometry';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';

const detectTextMock = detectText as jest.MockedFunction<typeof detectText>;
const renderTextToSvgPathsMock = renderTextToSvgPaths as jest.MockedFunction<typeof renderTextToSvgPaths>;
const defaultFontForTextMock = defaultFontForText as jest.MockedFunction<typeof defaultFontForText>;
const measureEmbroideryTextMock = measureEmbroideryText as jest.MockedFunction<typeof measureEmbroideryText>;
const mergeSvgWithTextPathsMock = mergeSvgWithTextPaths as jest.MockedFunction<typeof mergeSvgWithTextPaths>;
const digitizeMock = digitize as jest.MockedFunction<typeof digitize>;
const digitizeWithEngineMock = digitizeWithEngine as jest.MockedFunction<typeof digitizeWithEngine>;
const readPesMock = readPes as jest.MockedFunction<typeof readPes>;
const readDstMock = readDst as jest.MockedFunction<typeof readDst>;

function getTracingModeSelect() {
  const summary = screen.getByText('Advanced tracing options');
  const details = summary.closest('details');
  if (details && !details.open) fireEvent.click(summary);
  return screen.getByLabelText('Tracing mode');
}

describe('authored embroidery lettering routing', () => {
  it('remaps modern preview thread paths to the selected single thread color', () => {
    const result = remapModernPreviewThreadColors({
      svg: '<svg><path class="emb-running" stroke="#111111" data-thread-color="#111111" d="M0 0 L10 10"/></svg>',
      stitchCount: 10,
      colorCount: 1,
    }, ['#ffffff']);

    expect(result.svg).toContain('stroke="#ffffff"');
    expect(result.svg).toContain('data-thread-color="#ffffff"');
    expect(result.colorCount).toBe(1);
  });

  it('restores a collapsed caption box within a 120 × 180 mm hoop', () => {
    const box = fitBelowImageCaptionBox(
      { x: 57.3, y: 138.9, width: 5.2, height: 1.1 },
      { width: 73, height: 15.4 },
      12,
      120,
      3,
    );
    expect(box.width).toBeGreaterThan(55);
    expect(box.x).toBeGreaterThanOrEqual(3);
    expect(box.x + box.width).toBeLessThanOrEqual(117);
    expect(box.y).toBe(138.9);
  });
  it('treats Satin column on raster line art as traced satin', () => {
    const lineArt = {
      detectedType: 'line-art',
      recommendedPipeline: 'line-running',
      classificationReason: 'antialiased-monochrome-line-art',
    } as never;
    expect(usesTracedSatinLines({ ...DEFAULT_EMBROIDERY_SETTINGS, stitchType: 'satin_column' }, lineArt, true)).toBe(true);
    expect(usesTracedSatinLines({ ...DEFAULT_EMBROIDERY_SETTINGS, stitchType: 'satin_column' }, lineArt, false)).toBe(false);
    expect(usesTracedSatinLines({ ...DEFAULT_EMBROIDERY_SETTINGS, stitchType: 'satin_traced_lines' }, null, true)).toBe(true);
  });
  it('recognizes only source-outline paths with measured widths', () => {
    expect(hasMeasuredSourceOutlineWidths('<path d="M0 0 L10 0" data-stitch-role="source-outline" data-source-outline-width="4.5"/>')).toBe(true);
    expect(hasMeasuredSourceOutlineWidths('<path d="M0 0 L10 0" data-stitch-role="source-outline"/>')).toBe(false);
    expect(hasMeasuredSourceOutlineWidths('<path d="M0 0 L10 0" data-source-outline-width="4.5"/>')).toBe(false);
  });

  it('uses the source-faithful export for cartoon artwork but keeps logo exports modern', () => {
    expect(shouldUseSourceFaithfulIllustrationExport(null, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      artworkStyle: 'cartoon_render',
    })).toBe(true);
    expect(shouldUseSourceFaithfulIllustrationExport({
      detectedType: 'illustration',
      recommendedPipeline: 'patch-simplified',
      classificationReason: 'flat-opaque-illustration',
    } as never, DEFAULT_EMBROIDERY_SETTINGS)).toBe(true);
    expect(shouldUseSourceFaithfulIllustrationExport({
      detectedType: 'logo',
      recommendedPipeline: 'logo-fill',
      classificationReason: 'opaque-white-background-logo',
    } as never, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      artworkStyle: 'logo',
      stitchType: 'auto_fill',
    })).toBe(false);
    const flatIllustration = {
      detectedType: 'illustration',
      recommendedPipeline: 'patch-simplified',
      classificationReason: 'flat-opaque-illustration',
    } as never;
    const fillAndOutline = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill_outline' as const,
    };
    expect(shouldUseSourceFaithfulIllustrationExport(flatIllustration, fillAndOutline)).toBe(false);
    expect(shouldUseModernLogoPathPreview(flatIllustration, fillAndOutline, false, '<svg/>')).toBe(true);
  });

  it('enables logo fill preview for flat illustrations when Logo + Auto-fill is selected', () => {
    const flatIllustration = {
      detectedType: 'illustration',
      recommendedPipeline: 'patch-simplified',
      classificationReason: 'flat-opaque-illustration',
    } as never;

    expect(shouldUseModernLogoPathPreview(flatIllustration, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      artworkStyle: 'logo',
      stitchType: 'auto_fill',
    }, false, '<svg/>')).toBe(true);
    expect(shouldUseModernLogoPathPreview(flatIllustration, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      artworkStyle: 'cartoon_render',
      stitchType: 'auto_fill',
    }, false, '<svg/>')).toBe(false);
    expect(shouldUseModernLogoPathPreview(flatIllustration, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      artworkStyle: 'logo',
      stitchType: 'auto_fill',
    }, true, '<svg/>')).toBe(false);
  });

  it('preserves below-image lettering placement when fitting a source canvas to the hoop', () => {
    const result = fitPlanToHoopCanvas({
      width: 100,
      height: 120,
      stitchCount: 2,
      colorChanges: 0,
      blocks: [{
        color: '#000000',
        stitches: [
          { x: 40, y: 100, cmd: STITCH },
          { x: 60, y: 100, cmd: STITCH },
        ],
      }],
    }, 100, 100);

    expect(result.blocks[0].stitches[0].y).toBeCloseTo(83.333, 2);
    expect(result.blocks[0].stitches[1].y).toBeCloseTo(83.333, 2);
    expect(result.blocks[0].stitches[0].x).toBeCloseTo(41.667, 2);
  });

  it('sizes illustration stitches to the requested width while ignoring blank canvas margins', () => {
    const result = fitPlanToHoopCanvas({
      width: 200,
      height: 100,
      stitchCount: 2,
      colorChanges: 0,
      blocks: [{
        color: '#000000',
        stitches: [
          { x: 50, y: 25, cmd: STITCH },
          { x: 150, y: 75, cmd: STITCH },
        ],
      }],
    }, 120, 180, 75);

    expect(result.width).toBeCloseTo(75);
    expect(result.height).toBeCloseTo(37.5);
    expect(result.blocks[0].stitches[0]).toMatchObject({ x: 22.5, y: 71.25 });
    expect(result.blocks[0].stitches[1]).toMatchObject({ x: 97.5, y: 108.75 });
  });

  it('recognizes machine-ready font geometry without treating ordinary text as authored lettering', () => {
    expect(hasAuthoredEmbroideryLettering('<path data-embroidery-text-element="satin"/>')).toBe(true);
    expect(hasAuthoredEmbroideryLettering('<path data-embroidery-text-element="running"/>')).toBe(true);
    expect(hasAuthoredEmbroideryLettering('<path data-text="below" d="M10 20 L80 20"/>')).toBe(false);
    expect(hasAuthoredEmbroideryLettering(null)).toBe(false);
  });

  it('keeps authored font paths out of the modern artwork request while preserving their SVG dimensions', () => {
    const result = splitAuthoredEmbroideryLetteringSvg(
      '<svg width="100mm" height="80mm" viewBox="0 0 100 80">'
      + '<path d="M0 0 L10 10" stroke="#000000"/>'
      + '<path d="M20 70 L30 70" data-text="true" data-embroidery-text-element="satin"/>'
      + '</svg>',
    );

    expect(result.artworkSvg).toContain('M0 0 L10 10');
    expect(result.artworkSvg).not.toContain('M20 70 L30 70');
    expect(result.letteringSvg).toContain('width="100mm"');
    expect(result.letteringSvg).toContain('data-embroidery-text-element="satin"');
  });

  it('keeps stale ordinary text paths out of modern artwork as lightweight lettering', () => {
    const result = splitAuthoredEmbroideryLetteringSvg(
      '<svg viewBox="0 0 100 80">'
      + '<path d="M0 0 L10 10" stroke="#000000"/>'
      + '<path d="M20 70 L30 70" data-text="true" fill="#000000"/>'
      + '</svg>',
    );

    expect(result.artworkSvg).not.toContain('M20 70 L30 70');
    expect(result.letteringSvg).toBeNull();
    expect(result.hasUnmarkedText).toBe(true);
  });
});

describe('embroidery image preprocessing', () => {
  const originalImage = global.Image;

  afterEach(() => {
    global.Image = originalImage;
    jest.restoreAllMocks();
  });

  it('preserves the original design size when rotating in either direction', () => {
    expect(designSizeInHoop(150, 2, 0)).toEqual({ width: 150, height: 75 });
    expect(designSizeInHoop(150, 2, 90)).toEqual({ width: 75, height: 150 });
    expect(designSizeInHoop(150, 2, -90)).toEqual({ width: 75, height: 150 });
  });

  it.each([
    { degrees: 90 as const, translation: [100, 0], radians: Math.PI / 2 },
    { degrees: -90 as const, translation: [0, 200], radians: -Math.PI / 2 },
  ])('rotates a 200 × 100 image by $degrees° before embroidery tracing', async ({ degrees, translation, radians }) => {
    global.Image = class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = 200;
      naturalHeight = 100;
      set src(_value: string) { queueMicrotask(() => this.onload?.()); }
    } as unknown as typeof Image;
    const translate = jest.fn();
    const rotate = jest.fn();
    const drawImage = jest.fn();
    let outputDimensions: [number, number] | null = null;
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
      translate, rotate, drawImage,
    }) as unknown as CanvasRenderingContext2D);
    jest.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
      outputDimensions = [this.width, this.height];
      return 'data:image/png;base64,rotated';
    });

    await expect(rotateImageDataForEmbroidery('data:image/png;base64,source', degrees))
      .resolves.toBe('data:image/png;base64,rotated');
    expect(outputDimensions).toEqual([100, 200]);
    expect(translate).toHaveBeenCalledWith(...translation);
    expect(rotate).toHaveBeenCalledWith(radians);
    expect(drawImage).toHaveBeenCalledTimes(1);
  });

  it('settles with safe fallbacks when canvas processing throws after image load', async () => {
    global.Image = class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      width = 2000;
      height = 1000;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    } as unknown as typeof Image;
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
      clearRect: jest.fn(),
      drawImage: () => { throw new Error('Canvas unavailable'); },
    }) as unknown as CanvasRenderingContext2D);

    await expect(resizeImageForApi('data:image/png;base64,test')).resolves.toBe('data:image/png;base64,test');
    await expect(detectMonochromeLineArt('data:image/png;base64,test')).resolves.toBe(false);
  });

  it('allows embroidery preview tracing to request a lower resize cap', async () => {
    global.Image = class {
      onload: (() => void) | null = null;
      width = 1800;
      height = 900;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    } as unknown as typeof Image;
    const drawImage = jest.fn();
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
      clearRect: jest.fn(),
      drawImage,
    }) as unknown as CanvasRenderingContext2D);
    jest.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,resized');

    await expect(resizeImageForApi('data:image/png;base64,test', 900)).resolves.toBe('data:image/png;base64,resized');
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 900, 450);
  });

  it('renders a lightweight SVG from raster line art pixels', async () => {
    global.Image = class {
      onload: (() => void) | null = null;
      width = 6;
      height = 4;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    } as unknown as typeof Image;
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
      fillStyle: '#ffffff',
      fillRect: jest.fn(),
      clearRect: jest.fn(),
      drawImage: jest.fn(),
      getImageData: jest.fn(() => ({
        data: new Uint8ClampedArray([
          255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255,
          255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255,
          255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255,
          255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255,
        ]),
      })),
    }) as unknown as CanvasRenderingContext2D);

    const svg = await renderRasterLineArtPreviewSvg('data:image/png;base64,test', {
      hoopWidth: 60,
      hoopHeight: 40,
      threadColors: ['#111827'],
    });

    expect(svg).toContain('data-lasertrace-raster-line-art-preview="true"');
    expect(svg).toContain('<path d="M 1 0 L 2 0"');
  });
});

const SVG_CONTENT = '<svg viewBox="0 0 100 100"><path d="M0 0 L20 20"/></svg>';
const MULTI_COLOR_SVG = `
  <svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
    <path d="M 10 10 L 40 10 L 40 40 L 10 40 Z" fill="#ff0000"/>
    <path d="M 60 60 L 90 60 L 90 90 L 60 90 Z" fill="#0000ff"/>
  </svg>
`;
const MINIMAL_STITCH_PLAN: StitchPlan = {
  width: 10,
  height: 10,
  stitchCount: 2,
  colorChanges: 0,
  blocks: [
    {
      color: '#000000',
      stitches: [
        { x: 0, y: 0, cmd: 0 },
        { x: 1, y: 1, cmd: 0 },
      ],
    },
  ],
};

jest.mock('@/lib/text-detection', () => ({
  detectText: jest.fn().mockResolvedValue({
    regions: [
      {
        id: 'text-region-0',
        text: 'Test Text',
        confidence: 90,
        bbox: { x: 20, y: 70, width: 100, height: 20 },
        baseline: { x0: 20, y0: 88, x1: 120, y1: 88 },
        fontSize: 17,
      },
    ],
    imageWidth: 200,
    imageHeight: 100,
  }),
}));

jest.mock('@/lib/text-renderer', () => {
  const actual = jest.requireActual('@/lib/text-renderer');
  return {
    ...actual,
    renderTextToSvgPaths: jest.fn().mockResolvedValue('<path d="M10 20 L30 20" fill="none" stroke="black"/>'),
    defaultFontForText: jest.fn(actual.defaultFontForText),
  };
});

jest.mock('@/lib/embroidery-font-renderer', () => {
  const actual = jest.requireActual('@/lib/embroidery-font-renderer');
  return { ...actual, measureEmbroideryText: jest.fn().mockResolvedValue({ width: 73, height: 15.4 }) };
});

jest.mock('@/lib/svg-merge', () => ({
  mergeSvgWithTextPaths: jest.fn((svg: string, _paths: string) => svg),
}));

jest.mock('@/lib/processing/stitch', () => {
  const actual = jest.requireActual('@/lib/processing/stitch');
  return { ...actual, digitize: jest.fn(actual.digitize) };
});

jest.mock('@/lib/embroidery-engine', () => {
  const actual = jest.requireActual('@/lib/embroidery-engine');
  return { ...actual, digitizeWithEngine: jest.fn(actual.digitizeWithEngine) };
});

jest.mock('@/lib/processing/embroidery-reader', () => {
  const actual = jest.requireActual('@/lib/processing/embroidery-reader');
  return {
    ...actual,
    readPes: jest.fn(actual.readPes),
    readDst: jest.fn(actual.readDst),
  };
});

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(global as unknown as { ResizeObserver: typeof ResizeObserverMock }).ResizeObserver = ResizeObserverMock;

function commitOriginalDesignWidth(value: string) {
  const field = screen.getByLabelText('Original design width (mm)');
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
}

describe('EmbroideryExport', () => {
  it('routes ordinary PES running line art through limited retracing and locks its exported runs', async () => {
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS, artworkStyle: 'line_art' as const, stitchType: 'running_stitch' as const };
    expect(usesLimitedRetracePesRouting(settings)).toBe(true);
    expect(usesLimitedRetracePesRouting({ ...settings, targetFormat: 'dst' })).toBe(false);
    expect(usesLimitedRetracePesRouting({ ...settings, outlineOnly: true })).toBe(false);
    expect(usesLimitedRetracePesRouting({ ...settings, engine: 'v2' })).toBe(false);

    const onStitchPlanChange = jest.fn();
    render(<EmbroideryExport svgContent={SVG_CONTENT} defaultOpen onStitchPlanChange={onStitchPlanChange} />);
    fireEvent.change(getTracingModeSelect(), { target: { value: 'line_art' } });
    fireEvent.change(screen.getByLabelText('Embroidery stitch plan'), { target: { value: 'running_stitch' } });
    await waitFor(() => expect(digitizeWithEngineMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ trimJumpDistanceMm: 0.6, artworkStyle: 'line_art', stitchType: 'running_stitch' }),
      { experimentalRunningStitch: {
        experimentalLimitedRetrace: true,
        experimentalPreferCorners: true,
        minimumCornerAngleDegrees: 25,
      } },
    ));

    const encodeSpy = jest.spyOn(stitchEncoder, 'encode');
    fireEvent.click(screen.getByLabelText('Download PES file'));
    await waitFor(() => expect(encodeSpy).toHaveBeenCalledWith(
      expect.any(Object), expect.objectContaining({ lockTrimmedRuns: true, maxJumpLength: 120 }),
    ));
    expect(encodeSpy.mock.calls.at(-1)?.[0]).toBe(onStitchPlanChange.mock.calls.at(-1)?.[0]);
  });

  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', {
      writable: true,
      value: jest.fn(() => 'blob:mock-url'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      writable: true,
      value: jest.fn(),
    });

    // Re-establish mock implementations after resetAllMocks clears them
    detectTextMock.mockResolvedValue({
      regions: [
        {
          id: 'text-region-0',
          text: 'Test Text',
          confidence: 90,
          bbox: { x: 20, y: 70, width: 100, height: 20 },
          baseline: { x0: 20, y0: 88, x1: 120, y1: 88 },
          fontSize: 17,
        },
      ],
      imageWidth: 200,
      imageHeight: 100,
    });

    renderTextToSvgPathsMock.mockResolvedValue('<path d="M10 20 L30 20" fill="none" stroke="black"/>');
    measureEmbroideryTextMock.mockResolvedValue({ width: 73, height: 15.4 });
    defaultFontForTextMock.mockReturnValue('inkstitch-medium');

    mergeSvgWithTextPathsMock.mockImplementation((svg: string) => svg);

    const actualStitch = jest.requireActual('@/lib/processing/stitch');
    digitizeMock.mockImplementation(actualStitch.digitize);
    const actualEngine = jest.requireActual('@/lib/embroidery-engine');
    digitizeWithEngineMock.mockImplementation(actualEngine.digitizeWithEngine);
    const actualReader = jest.requireActual('@/lib/processing/embroidery-reader');
    readPesMock.mockImplementation(actualReader.readPes);
    readDstMock.mockImplementation(actualReader.readDst);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.resetAllMocks();
  });

  it('renders collapsed by default', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    expect(screen.getByText('Embroidery Export (Ink/Stitch)')).toBeInTheDocument();
    expect(screen.queryByText('Target Format')).not.toBeInTheDocument();
  });

  it('renders expanded when defaultOpen is true', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} defaultOpen />);

    expect(screen.getByText('Target Format')).toBeInTheDocument();
    expect(screen.getByText('Stitch Plan')).toBeInTheDocument();
    const letteringStyle = screen.getByLabelText('Embroidery lettering stitch style');
    expect(letteringStyle).toHaveValue('font_default');

    fireEvent.change(letteringStyle, { target: { value: 'running' } });
    expect(letteringStyle).toHaveValue('running');
  });

  it('offers clockwise and counterclockwise rotation for raster embroidery images', () => {
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,source" defaultOpen />);

    const rotation = screen.getByLabelText('Rotation in hoop');
    expect(rotation).toHaveValue('0');
    expect(screen.getByRole('option', { name: '90° clockwise' })).toHaveValue('90');
    expect(screen.getByRole('option', { name: '90° counterclockwise' })).toHaveValue('-90');
    fireEvent.change(rotation, { target: { value: '90' } });
    expect(rotation).toHaveValue('90');
    expect(screen.getByLabelText('Download PES file')).toBeDisabled();
  });

  it('selects the smallest preset hoop when the requested design size changes', async () => {
    render(<EmbroideryExport svgContent={'<svg viewBox="0 0 100 200"><path d="M10 10 L90 190"/></svg>'} defaultOpen />);

    commitOriginalDesignWidth('50');
    await waitFor(() => expect(screen.getByLabelText('Hoop size')).toHaveValue('120x180'));
    expect(screen.getByText(/Hoop selected automatically: 120 × 180 mm/)).toBeInTheDocument();
    expect(screen.queryByText(/too small for that size/)).not.toBeInTheDocument();

    commitOriginalDesignWidth('20');
    await waitFor(() => expect(screen.getByLabelText('Hoop size')).toHaveValue('50x70'));
  });

  it('preserves a manually selected hoop and warns when it is too small', async () => {
    render(<EmbroideryExport svgContent={'<svg viewBox="0 0 100 200"><path d="M10 10 L90 190"/></svg>'} defaultOpen />);

    fireEvent.change(screen.getByLabelText('Hoop size'), { target: { value: '50x70' } });
    expect(screen.getByLabelText('Automatically select a hoop that fits the design')).not.toBeChecked();
    commitOriginalDesignWidth('50');

    expect(screen.getByText(/Size in hoop: 50\.0 × 112\.5 mm\. Smallest fitting preset hoop: 120 × 180 mm\./)).toBeInTheDocument();
    expect(screen.getByText(/The selected 50 × 70 mm hoop is too small for that size, so the design will be scaled down to fit\./)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Automatically select a hoop that fits the design'));
    await waitFor(() => expect(screen.getByLabelText('Hoop size')).toHaveValue('120x180'));
  });

  it('keeps automatic satin conversion opt-in and routes preview through the selected mode', async () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} defaultOpen />);

    const automaticSatinConversion = screen.getByRole('checkbox', {
      name: 'Automatically convert eligible satin regions',
    });
    expect(automaticSatinConversion).not.toBeChecked();

    fireEvent.click(automaticSatinConversion);

    await waitFor(() => {
      expect(automaticSatinConversion).toBeChecked();
      expect(digitizeWithEngineMock).toHaveBeenCalledWith(
        SVG_CONTENT,
        expect.objectContaining({ automaticSatinConversion: true }),
      );
    });
  });

  it('shows lettering controls without artwork stitch-plan controls in text-only mode', () => {
    render(<EmbroideryExport svgContent={null} defaultOpen />);

    expect(screen.getByLabelText('Embroidery lettering stitch style')).toBeInTheDocument();
    expect(screen.queryByLabelText('Embroidery stitch plan')).not.toBeInTheDocument();
    expect(screen.queryByText('Highlights only')).not.toBeInTheDocument();
  });

  it('runs OCR while using convert tracing for raster fine line art auto-preview', async () => {
    const fetchMock = jest.fn((url: string, _init?: RequestInit) => {
      if (url === '/api/embroidery/analyze') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            analysis: {
              detectedType: 'line-art',
              recommendedPipeline: 'line-running',
              classificationReason: 'antialiased-monochrome-line-art',
              stitchability: {
                score: 90,
                recommendedMinWidthMm: 75,
                warnings: [],
              },
            },
          }),
        });
      }
      if (url === '/api/convert') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            result: {
              svg: '<svg viewBox="0 0 100 100"><path d="M0 0 L10 10"/></svg>',
            },
          }),
        });
      }

      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });
    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(
      <EmbroideryExport
        svgContent={null}
        imageData="data:image/png;base64,abc"
        defaultOpen
      />,
    );

    await waitFor(() => {
      expect(fetchMock.mock.calls.map(([url]) => url)).toContain('/api/embroidery/analyze');
    }, { timeout: 6000 });

    await waitFor(() => expect(detectTextMock).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      expect(fetchMock.mock.calls.map(([url]) => url)).toContain('/api/convert');
    }, { timeout: 6000 });
  });

  it('starts the Mountain Badge sample with dense fill and satin-outline treatment', async () => {
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const fetchMock = jest.fn((url: string) => {
      if (url === '/api/embroidery/analyze') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            analysis: {
              detectedType: 'photo',
              recommendedPipeline: 'manual-review',
              classificationReason: 'complex-source',
              image: { hasTransparentBackground: false },
              color: { dominantColors: ['#24384a'], estimatedColorCount: 1, hasGradients: false, isMostlyMonochrome: true },
              geometry: { edgeDensity: 0.1, tinyDetailScore: 0.1, connectedComponentCount: 1 },
              stitchability: { score: 80, recommendedMinWidthMm: 35, warnings: [] },
            },
          }),
        });
      }
      if (url === '/api/color-trace') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            svg: '<svg viewBox="0 0 100 100"><path d="M10 10 L90 10 L90 90 L10 90 Z" fill="#24384a"/></svg>',
            detectedColors: ['#24384a'],
          }),
        });
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });
    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    render(
      <EmbroideryExport
        svgContent={null}
        imageData="data:image/png;base64,abc"
        defaultOpen
        sampleArtworkHint="lettering-graphics"
      />,
    );

    await waitFor(() => expect(screen.getByLabelText('Embroidery stitch plan')).toHaveValue('auto_fill_outline'));
    expect(screen.getByLabelText('Row Spacing (mm)')).toHaveValue(0.2);
    expect(screen.getByLabelText('Max Stitch (mm)')).toHaveValue(3);
    expect(screen.getByLabelText('Embroidery fill method')).toHaveValue('tatami');
  });

  it('does not force direct SVG uploads into logo auto-fill defaults', () => {
    render(<EmbroideryExport svgContent={MULTI_COLOR_SVG} defaultOpen />);

    expect(screen.getByLabelText('Embroidery stitch plan')).toHaveValue('outline_light_fill');
    const advancedOptions = screen.getByText('Advanced tracing options').closest('details');
    expect(advancedOptions).not.toHaveAttribute('open');
    expect(getTracingModeSelect()).toHaveValue('auto');
    expect(screen.getByLabelText('Image category hint')).toHaveValue('auto');
  });

  it('uses auto-fill for direct SVG uploads that are clearly filled artwork', async () => {
    const filledArtworkSvg = `<svg viewBox="0 0 100 100">
      <path d="M 10 10 L 40 10 L 40 40 L 10 40 Z" fill="#bc3d71"/>
      <path d="M 50 10 L 85 10 L 85 45 L 50 45 Z" fill="#294e67"/>
      <path d="M 20 55 L 75 55 L 75 90 L 20 90 Z" fill="#72a3bb"/>
    </svg>`;

    render(<EmbroideryExport svgContent={filledArtworkSvg} defaultOpen />);

    await waitFor(() => expect(screen.getByLabelText('Embroidery stitch plan')).toHaveValue('auto_fill'));
    expect(getTracingModeSelect()).toHaveValue('auto');
  });

  it('uses auto-fill for direct SVG logos with a filled mark inside a filled badge', async () => {
    const nestedLogoSvg = `<svg viewBox="0 0 330 215">
      <path d="M 0 20 L 330 20 L 330 195 L 0 195 Z" fill="#013ea5"/>
      <path d="M 95 50 L 235 50 L 235 165 L 95 165 Z" fill="#fdfdfe"/>
    </svg>`;

    render(<EmbroideryExport svgContent={nestedLogoSvg} defaultOpen />);

    await waitFor(() => expect(screen.getByLabelText('Embroidery stitch plan')).toHaveValue('auto_fill'));
    expect(getTracingModeSelect()).toHaveValue('logo');
    expect(screen.queryByLabelText('Image category hint')).not.toBeInTheDocument();
  });

  it('offers working logo fill methods in the main export settings', async () => {
    const logoSvg = '<svg viewBox="0 0 100 100"><path d="M 5 5 L 95 5 L 95 95 L 5 95 Z" fill="#d11d35"/><path d="M 35 35 L 65 35 L 65 65 L 35 65 Z" fill="#ffffff"/></svg>';
    render(<EmbroideryExport svgContent={logoSvg} defaultOpen />);

    await waitFor(() => expect(screen.getByLabelText('Embroidery fill method')).toBeInTheDocument());
    const fillMethod = screen.getByLabelText('Embroidery fill method');
    expect(fillMethod).toHaveValue('tatami_underlay');
    expect(fillMethod.querySelectorAll('option')).toHaveLength(2);
    fireEvent.change(fillMethod, { target: { value: 'tatami' } });
    expect(fillMethod).toHaveValue('tatami');
  });

  it('uses logo auto-fill for compact-decimal artwork inside an unpainted group', async () => {
    const compactNestedLogoSvg = `<svg viewBox="0 0 100 100"><g fill-rule="evenodd" clip-rule="evenodd">
      <path d="M 10 10 c.5 0 79.5 0 80 0 L 90 90 L 10 90 Z"/>
      <path d="M 30 30 L 70 30 L 70 70 L 30 70 Z" fill="#fff"/>
    </g></svg>`;

    render(<EmbroideryExport svgContent={compactNestedLogoSvg} defaultOpen />);

    await waitFor(() => expect(screen.getByLabelText('Embroidery stitch plan')).toHaveValue('auto_fill'));
    expect(getTracingModeSelect()).toHaveValue('logo');
  });

  it('uses sparse fill settings for direct SVG auto-fill previews', async () => {
    const filledArtworkSvg = `<svg viewBox="0 0 100 100">
      <path d="M 10 10 L 40 10 L 40 40 L 10 40 Z" fill="#bc3d71"/>
      <path d="M 50 10 L 85 10 L 85 45 L 50 45 Z" fill="#294e67"/>
      <path d="M 20 55 L 75 55 L 75 90 L 20 90 Z" fill="#72a3bb"/>
    </svg>`;

    render(<EmbroideryExport svgContent={filledArtworkSvg} defaultOpen />);

    await waitFor(() => expect(screen.getByLabelText('Embroidery stitch plan')).toHaveValue('auto_fill'));
    await waitFor(() => {
      expect(digitizeWithEngineMock).toHaveBeenLastCalledWith(
        expect.any(String),
        expect.objectContaining({
          stitchType: 'auto_fill',
          rowSpacing: 0.55,
          directSvgSparseFill: true,
        }),
      );
    });
    expect(getTracingModeSelect()).toHaveValue('auto');
  });

  it('expands to show embroidery controls', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));

    expect(screen.getByText('Target Format')).toBeInTheDocument();
    expect(screen.getByText('Stitch Plan')).toBeInTheDocument();
    const sizeField = screen.getByLabelText('Original design width (mm)');
    expect(sizeField).toBeInTheDocument();
    expect(sizeField.compareDocumentPosition(screen.getByText('Presets')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/Advanced: Hoop size/).closest('details')).not.toHaveAttribute('open');
    expect(screen.getByText('Hoop Size')).toBeInTheDocument();
    expect(screen.getByText('Thread Colors')).toBeInTheDocument();
    expect(screen.getByText('Direct Export')).toBeInTheDocument();
  });

  it('shows the auto-fit width and waits for editing to finish before recalculating stitches', async () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} defaultOpen />);

    const widthField = screen.getByLabelText('Original design width (mm)');
    await waitFor(() => expect(widthField).toHaveValue(100));
    const initialDigitizeCalls = digitizeWithEngineMock.mock.calls.length;

    fireEvent.focus(widthField);
    fireEvent.change(widthField, { target: { value: '' } });
    expect(widthField).toHaveValue(null);
    for (const value of ['1', '16', '160']) {
      fireEvent.change(widthField, { target: { value } });
      expect(widthField).toHaveValue(Number(value));
    }
    expect(digitizeWithEngineMock).toHaveBeenCalledTimes(initialDigitizeCalls);

    fireEvent.blur(widthField);
    await waitFor(() => expect(digitizeWithEngineMock.mock.calls.length).toBeGreaterThan(initialDigitizeCalls));
    expect(widthField).toHaveValue(160);
  });

  it('selects the three bernette b70 DECO hoop dimensions', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} defaultOpen />);

    const select = screen.getByLabelText('Hoop size');
    expect(select.querySelectorAll('option')).toHaveLength(4); // three presets and current custom size
    for (const [name, width, height] of [
      ['Small', 50, 70],
      ['Medium', 120, 180],
      ['Large', 160, 260],
    ] as const) {
      const value = `${width}x${height}`;
      expect(screen.getByRole('option', { name: `${name} — ${width} × ${height} mm (bernette b70 DECO)` })).toHaveValue(value);
      fireEvent.change(select, { target: { value } });
      expect(select).toHaveValue(value);
      expect(screen.getByLabelText('Width (mm)')).toHaveValue(width);
      expect(screen.getByLabelText('Height (mm)')).toHaveValue(height);
    }
  });

  it('applies the white line-art text preset to stitch settings', async () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} defaultOpen />);

    fireEvent.click(screen.getByRole('button', { name: 'White Line Art + Text' }));

    expect(screen.getByLabelText('Embroidery stitch plan')).toHaveValue('running_stitch');
    expect(getTracingModeSelect()).toHaveValue('line_art');
    await waitFor(() => {
      expect(digitizeWithEngineMock).toHaveBeenLastCalledWith(
        expect.any(String),
        expect.objectContaining({
          stitchType: 'running_stitch',
          artworkStyle: 'line_art',
          threadColors: ['#ffffff'],
          fabricColor: '#ffffff',
          runningStitchLength: 2.2,
          outlineOnly: true,
          trimJumpDistanceMm: 0.6,
        }),
      );
    });
  });

  it('supports preset and custom hoop sizes', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} defaultOpen />);

    fireEvent.change(screen.getByLabelText('Hoop size'), {
      target: { value: '160x260' },
    });
    expect(screen.getByDisplayValue('Large — 160 × 260 mm (bernette b70 DECO)')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Width (mm)'), {
      target: { value: '123' },
    });
    fireEvent.change(screen.getByLabelText('Height (mm)'), {
      target: { value: '87' },
    });

    expect(screen.getByDisplayValue('Custom — 123 × 87 mm')).toBeInTheDocument();
  });

  it('announces imported PES files and routes preview to the imported stitch plan', async () => {
    const importedPlan: StitchPlan = {
      ...MINIMAL_STITCH_PLAN,
      stitchCount: 42,
      blocks: [
        MINIMAL_STITCH_PLAN.blocks[0],
        { color: '#ff0000', stitches: [{ x: 2, y: 2, cmd: 0 }] },
      ],
    };
    readPesMock.mockReturnValue(importedPlan);
    const onColorSvgChange = jest.fn();
    const onModernPreviewChange = jest.fn();

    render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        defaultOpen
        onColorSvgChange={onColorSvgChange}
        onModernPreviewChange={onModernPreviewChange}
      />,
    );

    const file = new File([new Uint8Array([1, 2, 3])], 'sample.pes', {
      type: 'application/octet-stream',
    });
    Object.defineProperty(file, 'arrayBuffer', {
      value: jest.fn().mockResolvedValue(new Uint8Array([1, 2, 3]).buffer),
    });
    fireEvent.change(screen.getByLabelText('Import PES or DST file'), {
      target: { files: [file] },
    });

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Imported sample.pes: 42 stitches, 2 color(s)',
    );
    expect(readPesMock).toHaveBeenCalled();
    await waitFor(() => expect(onModernPreviewChange).toHaveBeenCalledWith(null));
    expect(onColorSvgChange).toHaveBeenCalledWith(expect.stringContaining('<svg'));
    expect(screen.getByText('Clear import')).toBeInTheDocument();
  });

  it('downloads a stitch-preview SVG for an imported embroidery file in direct mode', async () => {
    readPesMock.mockReturnValue(MINIMAL_STITCH_PLAN);
    let downloadedFilename: string | null = null;
    const originalCreateElement = document.createElement.bind(document);
    jest.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const element = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'a') {
        Object.defineProperty(element, 'click', {
          configurable: true,
          value: jest.fn(() => {
            downloadedFilename = (element as HTMLAnchorElement).download;
          }),
        });
      }
      return element;
    });

    render(<EmbroideryExport svgContent={SVG_CONTENT} defaultOpen />);
    const file = new File([new Uint8Array([1, 2, 3])], 'sample.pes', {
      type: 'application/octet-stream',
    });
    Object.defineProperty(file, 'arrayBuffer', {
      value: jest.fn().mockResolvedValue(new Uint8Array([1, 2, 3]).buffer),
    });
    fireEvent.change(screen.getByLabelText('Import PES or DST file'), {
      target: { files: [file] },
    });

    await screen.findByText('Clear import');
    fireEvent.click(screen.getByRole('button', { name: 'Download stitch preview SVG' }));

    expect(downloadedFilename).toBe('sample-stitch-preview.svg');
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });

  it('disables download when no SVG exists', () => {
    render(<EmbroideryExport svgContent={null} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));
    fireEvent.click(screen.getByText('Ink/Stitch Handoff'));

    expect(screen.getByText('Download Ink/Stitch SVG')).toBeDisabled();
  });

  it('opens text-only embroidery with a generic text region ready to edit', async () => {
    const onStitchPlanChange = jest.fn();
    render(<EmbroideryExport svgContent={null} defaultOpen startWithText onStitchPlanChange={onStitchPlanChange} />);

    const textInput = await screen.findByRole('textbox', { name: 'Region 1 text' });
    expect(textInput).toHaveValue('Text');
    expect(textInput).toHaveFocus();
    expect(textInput).toHaveProperty('selectionStart', 0);
    expect(textInput).toHaveProperty('selectionEnd', 4);
    expect(screen.getByText('Embroidery Text')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Use in embroidery' })).toBeChecked();
    await waitFor(() => expect(onStitchPlanChange.mock.calls.at(-1)?.[0]?.stitchCount).toBeGreaterThan(0));
    const encodeSpy = jest.spyOn(stitchEncoder, 'encode');
    fireEvent.click(screen.getByLabelText('Download PES file'));
    await waitFor(() => expect(encodeSpy).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ lockTrimmedRuns: true, maxJumpLength: 120 }),
    ));
  });

  it('updates target machine format hints', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));
    fireEvent.change(screen.getByLabelText('Target embroidery format'), {
      target: { value: 'dst' },
    });

    expect(screen.getByText(/Tajima and many commercial machines/)).toBeInTheDocument();
  });

  it('shows fill controls when auto-fill is selected', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));
    fireEvent.change(screen.getByLabelText('Embroidery stitch plan'), {
      target: { value: 'auto_fill' },
    });

    expect(screen.getByText('Max Stitch (mm)')).toBeInTheDocument();
    expect(screen.getByText('Row Spacing (mm)')).toBeInTheDocument();
    expect(screen.getByText('Pull Comp. (mm)')).toBeInTheDocument();
  });

  it('offers both traced-line satin coverage choices', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));
    fireEvent.change(screen.getByLabelText('Embroidery stitch plan'), {
      target: { value: 'satin_traced_lines' },
    });

    const coverage = screen.getByLabelText('Satin line coverage');
    expect(coverage).toHaveValue('all');
    expect(screen.getByRole('option', { name: 'Every traced image line, including lettering' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Only lines detected as thin line art' })).toBeInTheDocument();
    fireEvent.change(coverage, { target: { value: 'thin' } });
    expect(coverage).toHaveValue('thin');
  });

  it('downloads an Ink/Stitch handoff SVG', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} fileName="sample-logo" />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));
    fireEvent.click(screen.getByText('Ink/Stitch Handoff'));
    fireEvent.click(screen.getByText('Download Ink/Stitch SVG'));

    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
    expect(screen.getByText('Ink/Stitch handoff SVG generated with 1 paths.')).toBeInTheDocument();
  });

  it('exports image-backed PES through the width-aware plan when the trace has measured outlines', async () => {
    let downloadedFilename: string | null = null;
    const originalCreateElement = document.createElement.bind(document);
    jest.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const element = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'a') {
        Object.defineProperty(element, 'click', {
          configurable: true,
          value: jest.fn(() => {
            downloadedFilename = (element as HTMLAnchorElement).download;
          }),
        });
      }
      return element;
    });

    const tracedSvg = '<svg viewBox="0 0 100 100"><g data-thread-color="#24384a">'
      + '<path d="M10 10 L90 10" fill="none" stroke="#24384a" data-stitch-role="source-outline" '
      + 'data-source-region-role="outline" data-source-outline-width="4"/></g></svg>';
    const fetchMock = jest.fn((url: string, _init?: RequestInit) => {
      if (url === '/api/embroidery/analyze') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            analysis: {
              detectedType: 'illustration',
              recommendedPipeline: 'manual-review',
              classificationReason: 'over-detailed-transparent-render',
              stitchability: {
                score: 3,
                recommendedMinWidthMm: 205,
                warnings: ['Manual review recommended.'],
              },
            },
          }),
        });
      }
      if (url === '/api/color-trace') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({ success: true, svg: tracedSvg, detectedColors: ['#24384a'] }),
        });
      }
      return Promise.resolve({ ok: true, json: jest.fn().mockResolvedValue({ success: true }) });
    });
    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,abc"
        fileName="mountain-badge"
        defaultOpen
        initialPlan={MINIMAL_STITCH_PLAN}
      />,
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/embroidery/analyze', expect.any(Object)));
    fetchMock.mockClear();
    digitizeWithEngineMock.mockClear();
    fireEvent.click(screen.getByLabelText('Download PES file'));

    await waitFor(() => expect(digitizeWithEngineMock).toHaveBeenCalled());
    expect(digitizeWithEngineMock).toHaveBeenCalledWith(
      expect.stringContaining('data-source-outline-width="4"'),
      expect.objectContaining({ artworkStyle: 'cartoon_render', stitchType: 'auto_fill' }),
      { fitToHoop: false },
    );
    expect(fetchMock).toHaveBeenCalledWith('/api/color-trace', expect.any(Object));
    expect(fetchMock).not.toHaveBeenCalledWith('/api/embroidery/compare', expect.any(Object));
    expect(downloadedFilename).toMatch(/^mountain-badge-\d{8}-\d{6}\.pes$/);
  });

  it('routes direct download through modern logo export for transparent illustration fallback', async () => {
    let downloadedFilename: string | null = null;
    const originalCreateElement = document.createElement.bind(document);
    jest.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const element = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'a') {
        Object.defineProperty(element, 'click', {
          configurable: true,
          value: jest.fn(() => {
            downloadedFilename = (element as HTMLAnchorElement).download;
          }),
        });
      }
      return element;
    });

    const fetchMock = jest.fn((url: string, _init?: RequestInit) => {
      if (url === '/api/embroidery/analyze') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            analysis: {
              detectedType: 'illustration',
              recommendedPipeline: 'manual-review',
              classificationReason: 'over-detailed-transparent-render',
              stitchability: {
                score: 3,
                recommendedMinWidthMm: 205,
                warnings: ['Manual review recommended.'],
              },
            },
          }),
        });
      }

      if (url === '/api/embroidery/compare') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            modern: {
              success: true,
              fileBase64: Buffer.from('modern-pes').toString('base64'),
              mimeType: 'application/octet-stream',
              warnings: [],
              metrics: {
                stitchCount: 32100,
                colorChangeCount: 10,
                threadChanges: 11,
              },
            },
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        json: jest.fn().mockResolvedValue({
          success: true,
          svg: MULTI_COLOR_SVG,
          detectedColors: ['#ff0000', '#0000ff'],
        }),
      });
    });
    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,abc"
        fileName="floyd-simple"
        defaultOpen
        initialPlan={MINIMAL_STITCH_PLAN}
      />,
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/embroidery/analyze', expect.any(Object)));

  const downloadButton = screen.getByLabelText('Download PES file');
  await waitFor(() => expect(downloadButton).not.toBeDisabled());
  fireEvent.click(downloadButton);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/embroidery/compare', expect.any(Object)));

    const traceCall = fetchMock.mock.calls.find(([url]) => url === '/api/color-trace');
    const traceBody = JSON.parse(traceCall?.[1]?.body as string);
    expect(traceBody.artworkStyle).toBe('logo');
    expect(traceBody.perceptionCategoryHint).toBe('logo');
    const compareCall = fetchMock.mock.calls.filter(([url]) => url === '/api/embroidery/compare').at(-1);
    const compareBody = JSON.parse(compareCall?.[1]?.body as string);
    expect(compareBody.options.classificationMode).toBe('logo-fill');
    expect(downloadedFilename).toMatch(/^floyd-simple-\d{8}-\d{6}\.pes$/);
  });

  it('routes SVG-only logo-flat direct downloads through modern logo export', async () => {
    let downloadedFilename: string | null = null;
    const originalCreateElement = document.createElement.bind(document);
    jest.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const element = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'a') {
        Object.defineProperty(element, 'click', {
          configurable: true,
          value: jest.fn(() => {
            downloadedFilename = (element as HTMLAnchorElement).download;
          }),
        });
      }
      return element;
    });

    const nestedLogoSvg = `<svg viewBox="0 0 330 215">
      <path d="M 0 20 L 330 20 L 330 195 L 0 195 Z" fill="#013ea5"/>
      <path d="M 95 50 L 235 50 L 235 165 L 95 165 Z" fill="#fdfdfe"/>
    </svg>`;
    const fetchMock = jest.fn((url: string, _init?: RequestInit) => {
      if (url === '/api/embroidery/compare') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            modern: {
              success: true,
              fileBase64: Buffer.from('modern-svg-logo-pes').toString('base64'),
              mimeType: 'application/octet-stream',
              warnings: [],
              metrics: {
                stitchCount: 24000,
                colorChangeCount: 3,
                threadChanges: 4,
              },
            },
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        json: jest.fn().mockResolvedValue({ success: true }),
      });
    });
    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(<EmbroideryExport svgContent={nestedLogoSvg} fileName="byu-logo" defaultOpen />);

    await waitFor(() => expect(getTracingModeSelect()).toHaveValue('logo'));
    fetchMock.mockClear();

    const downloadButton = screen.getByLabelText('Download PES file');
    await waitFor(() => expect(downloadButton).not.toBeDisabled());
    fireEvent.click(downloadButton);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/embroidery/compare', expect.any(Object)));
    expect(fetchMock).not.toHaveBeenCalledWith('/api/color-trace', expect.any(Object));
    const compareCall = fetchMock.mock.calls.find(([url]) => url === '/api/embroidery/compare');
    const compareBody = JSON.parse(compareCall?.[1]?.body as string);
    expect(compareBody.svg).toContain('#013ea5');
    expect(compareBody.options.classificationMode).toBe('logo-fill');
    expect(compareBody.options.pathAwareFill).toBe(true);
    expect(downloadedFilename).toMatch(/^byu-logo-\d{8}-\d{6}\.pes$/);
  });

  it('keeps flat transparent character downloads on the legacy stitch plan export', async () => {
    let downloadedFilename: string | null = null;
    const originalCreateElement = document.createElement.bind(document);
    jest.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const element = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'a') {
        Object.defineProperty(element, 'click', {
          configurable: true,
          value: jest.fn(() => {
            downloadedFilename = (element as HTMLAnchorElement).download;
          }),
        });
      }
      return element;
    });

    const fetchMock = jest.fn((url: string, _init?: RequestInit) => {
      if (url === '/api/embroidery/analyze') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            analysis: {
              detectedType: 'illustration',
              recommendedPipeline: 'patch-simplified',
              classificationReason: 'flat-transparent-character',
              stitchability: {
                score: 18,
                recommendedMinWidthMm: 180,
                warnings: ['Many tiny regions were detected.'],
              },
            },
          }),
        });
      }

      if (url === '/api/embroidery/compare') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            modern: {
              success: true,
              fileBase64: Buffer.from('modern-pes').toString('base64'),
              mimeType: 'application/octet-stream',
              warnings: [],
              metrics: {
                stitchCount: 33500,
                colorChangeCount: 10,
                threadChanges: 11,
              },
            },
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        json: jest.fn().mockResolvedValue({
          success: true,
          svg: MULTI_COLOR_SVG,
          detectedColors: ['#ff0000', '#0000ff'],
        }),
      });
    });
    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,abc"
        fileName="floyd-simple"
        defaultOpen
        initialPlan={MINIMAL_STITCH_PLAN}
      />,
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/embroidery/analyze', expect.any(Object)));

    fetchMock.mockClear();
    fireEvent.click(screen.getByLabelText('Download PES file'));

    await waitFor(() => expect(downloadedFilename).toMatch(/^floyd-simple-\d{8}-\d{6}\.pes$/));
    expect(fetchMock).not.toHaveBeenCalledWith('/api/embroidery/compare', expect.any(Object));
    expect(downloadedFilename).toMatch(/^floyd-simple-\d{8}-\d{6}\.pes$/);
  });

  it('keeps flat opaque character downloads on the legacy stitch plan export', async () => {
    let downloadedFilename: string | null = null;
    const originalCreateElement = document.createElement.bind(document);
    jest.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const element = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'a') {
        Object.defineProperty(element, 'click', {
          configurable: true,
          value: jest.fn(() => {
            downloadedFilename = (element as HTMLAnchorElement).download;
          }),
        });
      }
      return element;
    });

    const fetchMock = jest.fn((url: string, _init?: RequestInit) => {
      if (url === '/api/embroidery/analyze') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            analysis: {
              detectedType: 'illustration',
              recommendedPipeline: 'patch-simplified',
              classificationReason: 'flat-opaque-character',
              stitchability: {
                score: 18,
                recommendedMinWidthMm: 180,
                warnings: ['Many tiny regions were detected.'],
              },
            },
          }),
        });
      }

      if (url === '/api/embroidery/compare') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            modern: {
              success: true,
              fileBase64: Buffer.from('modern-pes').toString('base64'),
              mimeType: 'application/octet-stream',
              warnings: [],
              metrics: {
                stitchCount: 20100,
                colorChangeCount: 8,
                threadChanges: 9,
              },
            },
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        json: jest.fn().mockResolvedValue({
          success: true,
          svg: MULTI_COLOR_SVG,
          detectedColors: ['#ff0000', '#000000'],
        }),
      });
    });
    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,abc"
        fileName="knuckles"
        defaultOpen
        initialPlan={MINIMAL_STITCH_PLAN}
      />,
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/embroidery/analyze', expect.any(Object)));

    fetchMock.mockClear();
    fireEvent.click(screen.getByLabelText('Download PES file'));

    await waitFor(() => expect(downloadedFilename).toMatch(/^knuckles-\d{8}-\d{6}\.pes$/));
    expect(fetchMock).not.toHaveBeenCalledWith('/api/embroidery/compare', expect.any(Object));
    expect(downloadedFilename).toMatch(/^knuckles-\d{8}-\d{6}\.pes$/);
  });

  it('routes image-backed auto-fill direct downloads through fresh modern logo export', async () => {
    let downloadedFilename: string | null = null;
    const originalCreateElement = document.createElement.bind(document);
    jest.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const element = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'a') {
        Object.defineProperty(element, 'click', {
          configurable: true,
          value: jest.fn(() => {
            downloadedFilename = (element as HTMLAnchorElement).download;
          }),
        });
      }
      return element;
    });

    const fetchMock = jest.fn((url: string, _init?: RequestInit) => {
      if (url === '/api/embroidery/analyze') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            analysis: {
              detectedType: 'illustration',
              recommendedPipeline: 'patch-simplified',
              classificationReason: 'flat-logo-wordmark',
              stitchability: {
                score: 20,
                recommendedMinWidthMm: 40,
                warnings: [],
              },
            },
          }),
        });
      }

      if (url === '/api/embroidery/compare') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            modern: {
              success: true,
              fileBase64: Buffer.from('modern-wordmark-pes').toString('base64'),
              mimeType: 'application/octet-stream',
              warnings: [],
              metrics: {
                stitchCount: 5567,
                colorChangeCount: 3,
                threadChanges: 2,
              },
            },
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        json: jest.fn().mockResolvedValue({
          success: true,
          svg: MULTI_COLOR_SVG,
          detectedColors: ['#000000', '#0a55a3'],
        }),
      });
    });
    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,abc"
        fileName="NiCE-logo"
        defaultOpen
        initialPlan={MINIMAL_STITCH_PLAN}
      />,
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/embroidery/analyze', expect.any(Object)));

    fireEvent.click(screen.getByLabelText('Download PES file'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/embroidery/compare', expect.any(Object)));

    const traceCalls = fetchMock.mock.calls.filter(([url]) => url === '/api/color-trace');
    const traceBody = traceCalls
      .map(([, init]) => JSON.parse(init?.body as string))
      .find(body => body.artworkStyle === 'logo');
    expect(traceBody.artworkStyle).toBe('logo');
    expect(traceBody.perceptionCategoryHint).toBe('logo');
    const compareCall = fetchMock.mock.calls.find(([url]) => url === '/api/embroidery/compare');
    const compareBody = JSON.parse(compareCall?.[1]?.body as string);
    expect(compareBody.options.classificationMode).toBe('logo-fill');
    expect(compareBody.options.pathAwareFill).toBe(true);
    expect(downloadedFilename).toMatch(/^NiCE-logo-\d{8}-\d{6}\.pes$/);
  });

  it('uses the visible stitch plan for PES export with added-below text', async () => {
    const TRACED_SVG = '<svg viewBox="0 0 200 100"><path d="M0 0 L20 20" fill="#000000"/></svg>';
    const TEXT_PATH_MARKER = '<path data-text="below" d="M10 120 L80 120" fill="#000000"/>';

    renderTextToSvgPathsMock.mockResolvedValue(TEXT_PATH_MARKER);
    mergeSvgWithTextPathsMock.mockImplementation((svg: string, paths: string) => (
      svg.replace('</svg>', `${paths}</svg>`)
    ));

    const fetchMock = jest.fn((url: string, _init?: RequestInit) => {
      if (url === '/api/embroidery/analyze') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            analysis: {
              detectedType: 'logo',
              recommendedPipeline: 'logo-fill',
              classificationReason: 'flat-logo',
              stitchability: {
                score: 72,
                recommendedMinWidthMm: 40,
                warnings: [],
              },
            },
          }),
        });
      }

      if (url === '/api/embroidery/compare') {
        return Promise.resolve({
          ok: true,
          json: jest.fn().mockResolvedValue({
            success: true,
            modern: {
              success: true,
              fileBase64: Buffer.from('modern-text-pes').toString('base64'),
              mimeType: 'application/octet-stream',
              warnings: [],
            },
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        json: jest.fn().mockResolvedValue({
          success: true,
          svg: TRACED_SVG,
          detectedColors: ['#000000'],
        }),
      });
    });
    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    const onStitchPlanChange = jest.fn();
    render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,abc"
        fileName="captioned-logo"
        defaultOpen
        initialPlan={MINIMAL_STITCH_PLAN}
        onStitchPlanChange={onStitchPlanChange}
      />,
    );

    await waitFor(() => expect(screen.getByText('+ Add Below')).toBeInTheDocument());
    fireEvent.click(screen.getByText('+ Add Below'));

    await waitFor(() => expect(mergeSvgWithTextPathsMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining('data-text="below"'),
      expect.any(Number),
    ));
    expect(renderTextToSvgPathsMock).toHaveBeenCalledWith(expect.objectContaining({
      fontSize: expect.any(Number),
    }));
    const belowTextRequest = renderTextToSvgPathsMock.mock.calls
      .map(([request]) => request)
      .findLast(request => typeof request.fontSize === 'number');
    expect(belowTextRequest?.fontSize).toBeGreaterThanOrEqual(12);
    expect(belowTextRequest?.bbox.width).toBeGreaterThan(50);

    const textRendersBeforeHoopChange = renderTextToSvgPathsMock.mock.calls.length;
    fireEvent.change(screen.getByLabelText('Width (mm)'), { target: { value: '120' } });
    fireEvent.change(screen.getByLabelText('Height (mm)'), { target: { value: '180' } });
    await waitFor(() => expect(renderTextToSvgPathsMock.mock.calls.length).toBeGreaterThan(textRendersBeforeHoopChange));
    const customHoopCaption = renderTextToSvgPathsMock.mock.calls
      .map(([request]) => request)
      .findLast(request => typeof request.fontSize === 'number');
    expect(customHoopCaption?.bbox.width).toBeGreaterThan(50);
    expect(customHoopCaption?.bbox.x).toBeGreaterThanOrEqual(0);

    const downloadButton = screen.getByLabelText('Download PES file');
    await waitFor(() => expect(downloadButton).not.toBeDisabled());
    await waitFor(() => expect(digitizeWithEngineMock).toHaveBeenCalledWith(
      expect.stringContaining('data-text="below"'),
      expect.any(Object),
    ));
    await waitFor(() => expect(onStitchPlanChange.mock.calls.at(-1)?.[0]).not.toBe(MINIMAL_STITCH_PLAN));
    const visiblePlan = onStitchPlanChange.mock.calls.at(-1)?.[0] as StitchPlan;
    expect(visiblePlan.stitchCount).toBeGreaterThan(0);
    const compareCallsBeforeDownload = fetchMock.mock.calls.filter(([url]) => url === '/api/embroidery/compare').length;
    const encodeSpy = jest.spyOn(stitchEncoder, 'encode');
    fireEvent.click(downloadButton);

    await waitFor(() => expect(encodeSpy).toHaveBeenCalledWith(visiblePlan, expect.objectContaining({ lockTrimmedRuns: true })));
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/embroidery/compare')).toHaveLength(compareCallsBeforeDownload);
  });

  it('uses the visible stitch plan for fallback PES export with added-below text', async () => {
    const TEXT_PATH_MARKER = '<path data-text="below" d="M10 120 L80 120" fill="#000000"/>';

    renderTextToSvgPathsMock.mockResolvedValue(TEXT_PATH_MARKER);
    mergeSvgWithTextPathsMock.mockImplementation((svg: string, paths: string) => (
      svg.replace('</svg>', `${paths}</svg>`)
    ));

    render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        fileName="captioned-fallback"
        defaultOpen
        initialPlan={MINIMAL_STITCH_PLAN}
      />,
    );

    await waitFor(() => expect(screen.getByText('+ Add Below')).toBeInTheDocument());
    fireEvent.click(screen.getByText('+ Add Below'));

    const downloadButton = screen.getByLabelText('Download PES file');
    await waitFor(() => expect(downloadButton).not.toBeDisabled());
    await waitFor(() => expect(digitizeWithEngineMock).toHaveBeenCalledWith(
      expect.stringContaining('data-text="below"'),
      expect.any(Object),
    ));
    fireEvent.click(downloadButton);

    expect(digitizeWithEngineMock).toHaveBeenCalledWith(
      expect.stringContaining('data-text="below"'),
      expect.any(Object),
    );
  });

  it('adds a thread color', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));

    // Default has 4 colors
    expect(screen.getAllByLabelText(/Thread color \d+/)).toHaveLength(4);

    fireEvent.click(screen.getByLabelText('Add thread color'));

    expect(screen.getAllByLabelText(/Thread color \d+/)).toHaveLength(5);
  });

  it('removes a thread color', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));

    expect(screen.getAllByLabelText(/Thread color \d+/)).toHaveLength(4);

    fireEvent.click(screen.getByLabelText('Remove thread color 1'));

    expect(screen.getAllByLabelText(/Thread color \d+/)).toHaveLength(3);
  });

  it('does not show remove button when only one color remains', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));

    // Remove 3 of the 4 default colors
    fireEvent.click(screen.getByLabelText('Remove thread color 4'));
    fireEvent.click(screen.getByLabelText('Remove thread color 3'));
    fireEvent.click(screen.getByLabelText('Remove thread color 2'));

    expect(screen.getAllByLabelText(/Thread color \d+/)).toHaveLength(1);
    expect(screen.queryByLabelText(/Remove thread color/)).not.toBeInTheDocument();
  });

  it('hides add button at 12 colors', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));

    // Add 8 colors to reach 12 total
    for (let i = 0; i < 8; i++) {
      fireEvent.click(screen.getByLabelText('Add thread color'));
    }

    expect(screen.getAllByLabelText(/Thread color \d+/)).toHaveLength(12);
    expect(screen.queryByLabelText('Add thread color')).not.toBeInTheDocument();
  });

  it('toggles preset pressed state and restores previous settings when pressed again', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} defaultOpen />);

    const whiteOnWhite = screen.getByRole('button', { name: 'White on White' });
    expect(whiteOnWhite).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(whiteOnWhite);

    expect(whiteOnWhite).toHaveAttribute('aria-pressed', 'true');
    let threadInputs = screen.getAllByLabelText(/Thread color \d+/);
    expect(threadInputs).toHaveLength(1);
    expect(threadInputs[0]).toHaveValue('#ffffff');

    fireEvent.click(whiteOnWhite);

    expect(whiteOnWhite).toHaveAttribute('aria-pressed', 'false');
    threadInputs = screen.getAllByLabelText(/Thread color \d+/);
    expect(threadInputs).toHaveLength(4);
    expect(threadInputs[0]).toHaveValue('#111827');
  });

  it('keeps the selected Fill + satin outline treatment when applying White on White', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} defaultOpen />);

    const stitchPlan = screen.getByLabelText('Embroidery stitch plan');
    fireEvent.change(stitchPlan, { target: { value: 'auto_fill_outline' } });
    fireEvent.click(screen.getByRole('button', { name: 'White on White' }));

    expect(stitchPlan).toHaveValue('auto_fill_outline');
    expect(screen.getAllByLabelText(/Thread color \d+/)[0]).toHaveValue('#ffffff');
  });

  it('moves pressed state between presets and clears it after manual edits', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} defaultOpen />);

    const whiteOnWhite = screen.getByRole('button', { name: 'White on White' });
    const goldOnWhite = screen.getByRole('button', { name: 'Gold on White' });

    fireEvent.click(whiteOnWhite);
    expect(whiteOnWhite).toHaveAttribute('aria-pressed', 'true');
    expect(goldOnWhite).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(goldOnWhite);
    expect(whiteOnWhite).toHaveAttribute('aria-pressed', 'false');
    expect(goldOnWhite).toHaveAttribute('aria-pressed', 'true');

    fireEvent.change(screen.getByLabelText('Embroidery stitch plan'), {
      target: { value: 'auto_fill' },
    });

    expect(goldOnWhite).toHaveAttribute('aria-pressed', 'false');
  });

  it('White on White uses balanced line tracing instead of color-traced fills', async () => {
    const fetchMock = jest.fn((url: string, _init?: RequestInit) => Promise.resolve({
      json: jest.fn().mockResolvedValue(
        url === '/api/convert'
          ? {
            success: true,
            result: {
              svg: SVG_CONTENT,
              pathCount: 1,
              nodeCount: 12,
              width: 100,
              height: 100,
              processingTimeMs: 5,
            },
          }
          : {
            success: true,
            svg: MULTI_COLOR_SVG,
            detectedColors: ['#ff0000', '#0000ff'],
          },
      ),
    }));
    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockClear();

    fireEvent.click(screen.getByText('White on White'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const requestBody = JSON.parse(fetchMock.mock.calls.at(-1)?.[1]?.body as string);
    const requestUrl = fetchMock.mock.calls.at(-1)?.[0];
    const threadInputs = screen.getAllByLabelText(/Thread color \d+/);

    expect(requestUrl).toBe('/api/convert');
    expect(requestBody.threadColors).toBeUndefined();
    expect(requestBody.settings.mode).toBe('line');
    expect(requestBody.settings.centerLine).toBe(true);
    expect(requestBody.settings.pathSimplification).toBeGreaterThanOrEqual(7);
    expect(requestBody.settings.pathSimplification).toBeLessThanOrEqual(10);
    expect(requestBody.settings.minFeatureSize).toBeGreaterThanOrEqual(12);
    expect(requestBody.settings.minFeatureSize).toBeLessThanOrEqual(40);
    expect(requestBody.settings.despeckle).toBeGreaterThanOrEqual(4);
    expect(requestBody.settings.despeckle).toBeLessThanOrEqual(12);
    expect(screen.getByLabelText('Highlights only')).not.toBeChecked();
    expect(threadInputs).toHaveLength(1);
    expect(threadInputs[0]).toHaveValue('#ffffff');
  });

  it('keeps preset retracing active after aborting an in-flight image trace', async () => {
    const processingStates: boolean[] = [];
    let resolveReplacementTrace: (() => void) | undefined;
    const fetchMock = jest.fn((url: string, init?: RequestInit) => {
      if (url === '/api/embroidery/analyze') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            success: true,
            analysis: {
              detectedType: 'line-art',
              recommendedPipeline: 'line-running',
              classificationReason: 'antialiased-monochrome-line-art',
              stitchability: { score: 90, recommendedMinWidthMm: 75, warnings: [] },
            },
          }),
        });
      }
      if (url === '/api/convert') {
        const traceCount = fetchMock.mock.calls.filter(([requestUrl]) => requestUrl === url).length;
        if (traceCount === 1) {
          return new Promise((_, reject) => {
            const signal = init?.signal;
            const rejectOnAbort = () => reject(new DOMException('Aborted', 'AbortError'));
            if (signal?.aborted) rejectOnAbort();
            else signal?.addEventListener('abort', rejectOnAbort, { once: true });
          });
        }
        return new Promise((resolve) => {
          resolveReplacementTrace = () => resolve({
            ok: true,
            json: async () => ({ success: true, result: { svg: SVG_CONTENT } }),
          });
        });
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });
    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    render(
      <EmbroideryExport
        svgContent={null}
        imageData="data:image/png;base64,abc"
        defaultOpen
        onProcessingChange={(processing) => processingStates.push(processing)}
      />,
    );

    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([url]) => url === '/api/convert')).toHaveLength(1);
    }, { timeout: 6000 });
    fireEvent.click(screen.getByRole('button', { name: 'White on White' }));

    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([url]) => url === '/api/convert')).toHaveLength(2);
      expect(resolveReplacementTrace).toBeDefined();
    }, { timeout: 6000 });
    expect(processingStates.at(-1)).toBe(true);

    await act(async () => resolveReplacementTrace?.());
    await waitFor(() => expect(processingStates.at(-1)).toBe(false));
  });

  it('reverts auto-detected auto_fill to outline_light_fill when selecting line art', async () => {
    const fetchMock = jest.fn((url: string, _init?: RequestInit) => Promise.resolve({
      ok: true,
      json: jest.fn().mockResolvedValue(
        url === '/api/convert'
          ? {
            success: true,
            result: {
              svg: SVG_CONTENT,
              pathCount: 1,
              nodeCount: 12,
              width: 100,
              height: 100,
              processingTimeMs: 5,
            },
          }
          : {
            success: true,
            svg: MULTI_COLOR_SVG,
            detectedColors: ['#111827'],
          },
      ),
    }));
    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockClear();

    fireEvent.change(getTracingModeSelect(), {
      target: { value: 'line_art' },
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const requestUrl = fetchMock.mock.calls.at(-1)?.[0];

    expect(screen.getByLabelText('Embroidery stitch plan')).toHaveValue('outline_light_fill');
    expect(requestUrl).toBe('/api/convert');
  });

  it('keeps user-chosen fill type when selecting line art', async () => {
    const fetchMock = jest.fn((url: string, _init?: RequestInit) => Promise.resolve({
      ok: true,
      json: jest.fn().mockResolvedValue(
        url === '/api/convert'
          ? {
            success: true,
            result: {
              svg: SVG_CONTENT,
              pathCount: 1,
              nodeCount: 12,
              width: 100,
              height: 100,
              processingTimeMs: 5,
            },
          }
          : {
            success: true,
            svg: MULTI_COLOR_SVG,
            detectedColors: ['#111827'],
          },
      ),
    }));
    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockClear();

    // User manually selects contour_fill (different from auto-detected auto_fill)
    fireEvent.change(screen.getByLabelText('Embroidery stitch plan'), {
      target: { value: 'contour_fill' },
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockClear();

    fireEvent.change(getTracingModeSelect(), {
      target: { value: 'line_art' },
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const requestUrl = fetchMock.mock.calls.at(-1)?.[0];

    expect(screen.getByLabelText('Embroidery stitch plan')).toHaveValue('contour_fill');
    expect(requestUrl).toBe('/api/color-trace');
  });

  it.each(['satin_column', 'satin_traced_lines'] as const)(
    'uses centerline tracing and exports the visible plan for %s',
    async (stitchType) => {
    const onStitchPlanChange = jest.fn();
    const onTraceProgressChange = jest.fn();
    const fetchMock = jest.fn((url: string, _init?: RequestInit) => Promise.resolve({
      ok: true,
      json: jest.fn().mockResolvedValue(
        url === '/api/convert'
          ? {
            success: true,
            result: {
              svg: SVG_CONTENT,
              pathCount: 1,
              nodeCount: 12,
              width: 100,
              height: 100,
              processingTimeMs: 5,
            },
          }
          : {
            success: true,
            svg: MULTI_COLOR_SVG,
            detectedColors: ['#111827'],
          },
      ),
    }));
    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen onStitchPlanChange={onStitchPlanChange} onTraceProgressChange={onTraceProgressChange} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockClear();

    fireEvent.change(getTracingModeSelect(), {
      target: { value: 'line_art' },
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockClear();

    fireEvent.change(screen.getByLabelText('Embroidery stitch plan'), {
      target: { value: stitchType },
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const requestUrl = fetchMock.mock.calls.at(-1)?.[0];
    const requestBody = JSON.parse(fetchMock.mock.calls.at(-1)?.[1]?.body as string);

    expect(requestUrl).toBe('/api/convert');
    expect(requestBody.settings.centerLine).toBe(true);
    expect(onTraceProgressChange).toHaveBeenCalledWith(expect.objectContaining({ stage: 'prepare', overallCompleted: 0, overallTotal: 11 }));
    expect(screen.getByLabelText('Satin line coverage')).toHaveValue('all');
    await waitFor(() => expect(digitizeWithEngineMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ stitchType: 'satin_traced_lines' }),
    ));
    const downloadButton = screen.getByLabelText('Download PES file');
    await waitFor(() => expect(downloadButton).not.toBeDisabled());
    const visiblePlan = onStitchPlanChange.mock.calls.at(-1)?.[0] as StitchPlan;
    const encodeSpy = jest.spyOn(stitchEncoder, 'encode');
    fireEvent.click(downloadButton);
    await waitFor(() => expect(encodeSpy).toHaveBeenCalledWith(
      visiblePlan,
      expect.objectContaining({ lockTrimmedRunsWhenPossible: true }),
    ));
    if (stitchType === 'satin_traced_lines') {
      commitOriginalDesignWidth('50');
      expect(screen.getByLabelText('Small-design detail')).toHaveValue('simplify');
      expect(screen.getByTestId('small-design-detail-warning')).toHaveTextContent('automatically removes some small traced details');
      await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url === '/api/convert').at(-1)?.[1]?.body)
        .toContain('"preserveCenterlineBranches":true'));
      await waitFor(() => {
        const resizedPlan = onStitchPlanChange.mock.calls.at(-1)?.[0] as StitchPlan | null;
        expect(resizedPlan?.width).toBeCloseTo(50, 0);
      });
      const resizedPlan = onStitchPlanChange.mock.calls.at(-1)?.[0] as StitchPlan;
      fireEvent.click(downloadButton);
      await waitFor(() => expect(encodeSpy).toHaveBeenCalledWith(
        resizedPlan,
        expect.objectContaining({ lockTrimmedRunsWhenPossible: true, trimJumpDistance: 0.1 }),
      ));
      fireEvent.change(screen.getByLabelText('Small-design detail'), { target: { value: 'keep' } });
      expect(screen.getByTestId('small-design-detail-warning')).toHaveTextContent('fine details will be lost or merged');
      await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url === '/api/convert').at(-1)?.[1]?.body)
        .toContain('"preserveCenterlineBranches":false'));
    }
    },
  );

  it('requires preview review before exporting a dense small satin trace', async () => {
    const densePaths = Array.from({ length: 100 }, (_, index) => {
      const x = 12 + (index % 10) * 7;
      const y = 20 + Math.floor(index / 10) * 5;
      return `<path d="M${x} ${y} V${y + 3}" stroke="#111"/>`;
    }).join('');
    const denseSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100" data-source-width="100"><g id="engraving-paths"><path d="M5 5 V95 H95 V5 H5" stroke="#111"/>${densePaths}</g></svg>`;
    const fetchMock = jest.fn((url: string) => Promise.resolve({
      ok: true,
      json: jest.fn().mockResolvedValue(url === '/api/convert'
        ? { success: true, result: { svg: denseSvg, pathCount: 101, nodeCount: 202,
          width: 100, height: 100, processingTimeMs: 5 } }
        : { success: true, svg: denseSvg, detectedColors: ['#111111'] }),
    }));
    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);
    fireEvent.change(getTracingModeSelect(), { target: { value: 'line_art' } });
    fireEvent.change(screen.getByLabelText('Embroidery stitch plan'), { target: { value: 'satin_traced_lines' } });
    commitOriginalDesignWidth('40');

    const warning = await screen.findByTestId('small-satin-quality-warning');
    expect(warning).toHaveTextContent('many traced lines for a 40 mm satin design');
    const downloadButton = screen.getByLabelText('Download PES file');
    expect(downloadButton).toBeDisabled();

    const review = screen.getByLabelText('I reviewed the small satin stitch preview');
    fireEvent.click(review);
    await waitFor(() => expect(downloadButton).not.toBeDisabled());

    commitOriginalDesignWidth('35');
    await waitFor(() => expect(screen.getByLabelText('I reviewed the small satin stitch preview')).not.toBeChecked());
    expect(downloadButton).toBeDisabled();

    commitOriginalDesignWidth('75');
    await waitFor(() => expect(screen.queryByTestId('small-satin-quality-warning')).not.toBeInTheDocument());
    await waitFor(() => expect(downloadButton).not.toBeDisabled());
  }, 15000);

  it('passes cartoon-render and logo artwork styles through to color tracing', async () => {
    const fetchMock = jest.fn((_url?: string, _init?: RequestInit) => Promise.resolve({
      ok: true,
      json: jest.fn().mockResolvedValue({
        success: true,
        svg: MULTI_COLOR_SVG,
        detectedColors: ['#ff0000', '#0000ff'],
      }),
    }));
    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockClear();

    fireEvent.change(getTracingModeSelect(), {
      target: { value: 'cartoon_render' },
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    let requestBody = JSON.parse(fetchMock.mock.calls.at(-1)?.[1]?.body as string);
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe('/api/color-trace');
    expect(requestBody.artworkStyle).toBe('cartoon_render');

    fetchMock.mockClear();
    fireEvent.change(getTracingModeSelect(), {
      target: { value: 'logo' },
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    requestBody = JSON.parse(fetchMock.mock.calls.at(-1)?.[1]?.body as string);
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe('/api/color-trace');
    expect(requestBody.artworkStyle).toBe('logo');
  });

  it('White on White remaps every generated block to white thread', async () => {
    const onStitchPlanChange = jest.fn();

    render(
      <EmbroideryExport
        svgContent={MULTI_COLOR_SVG}
        defaultOpen
        onStitchPlanChange={onStitchPlanChange}
      />,
    );

    fireEvent.click(screen.getByText('White on White'));

    await waitFor(() => {
      const latestPlan = onStitchPlanChange.mock.calls.at(-1)?.[0];
      expect(latestPlan?.stitchCount).toBeGreaterThan(0);
      expect(new Set(latestPlan.blocks.map((block: { color: string }) => block.color.toLowerCase()))).toEqual(
        new Set(['#ffffff']),
      );
    });
  });

  it('detects text as soon as an image is loaded, then offers Replace Text', async () => {
    render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,abc"
        defaultOpen
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Text Overlay')).toBeInTheDocument();
    });
    expect(screen.getByText('+ Add Below')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByDisplayValue('Test Text')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Replace Text' })).toBeInTheDocument();
    });
    expect(detectTextMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Replace Text' }));
    expect(screen.getByLabelText('Replace in embroidery')).toBeChecked();
  });

  it('keeps the PES download reachable when many text regions make the export panel tall', async () => {
    const { container } = render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,abc"
        defaultOpen
      />,
    );

    await screen.findByDisplayValue('Test Text');
    for (let index = 0; index < 8; index += 1) {
      fireEvent.click(screen.getByRole('button', { name: '+ Add Text Region' }));
    }

    const panel = container.querySelector('.animate-fade-in');
    const downloadButton = screen.getByRole('button', { name: 'Download PES file' });
    expect(container.querySelectorAll('[aria-label$="text"]').length).toBeGreaterThanOrEqual(9);
    expect(panel).toContainElement(downloadButton);
    expect(panel).not.toHaveClass('animate-slide-down');
  });

  it('reports an empty OCR result and still allows manual text entry', async () => {
    detectTextMock.mockResolvedValueOnce({
      regions: [],
      imageWidth: 200,
      imageHeight: 100,
    });

    render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,abc"
        defaultOpen
      />,
    );

    expect(await screen.findByText('No text was detected. Add a text region manually to continue.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '+ Add Text Region' }));

    expect(await screen.findByDisplayValue('Your text here')).toBeInTheDocument();
    expect(detectTextMock).toHaveBeenCalledTimes(1);
  });

  it('keeps manually added replacement text when OCR finishes without recognizing that line', async () => {
    let resolveDetection!: (result: Awaited<ReturnType<typeof detectText>>) => void;
    detectTextMock.mockReturnValueOnce(new Promise(resolve => {
      resolveDetection = resolve;
    }));

    render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,abc"
        defaultOpen
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: '+ Add Text Region' }));
    const manualText = await screen.findByRole('textbox', { name: 'Region 1 text' });
    fireEvent.change(manualText, { target: { value: 'Elizabeth Jensen' } });
    fireEvent.blur(manualText);
    await waitFor(() => expect(detectTextMock).toHaveBeenCalledTimes(1));

    await act(async () => {
      resolveDetection({
        regions: [{
          id: 'detected-line',
          text: 'The kitchen',
          confidence: 95,
          bbox: { x: 20, y: 70, width: 100, height: 20 },
          baseline: { x0: 20, y0: 88, x1: 120, y1: 88 },
          fontSize: 17,
        }],
        imageWidth: 200,
        imageHeight: 100,
      });
    });

    await waitFor(() => {
      expect(screen.getByDisplayValue('Elizabeth Jensen')).toBeInTheDocument();
      expect(screen.getByDisplayValue('The kitchen')).toBeInTheDocument();
    });
  });

  it('clears enabled OCR text overlay when a different image is loaded', async () => {
    const { rerender } = render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,first"
        defaultOpen
      />,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('Test Text')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Replace Text' }));
    expect(screen.getByLabelText('Replace in embroidery')).toBeChecked();

    detectTextMock.mockResolvedValueOnce({
      regions: [],
      imageWidth: 200,
      imageHeight: 100,
    });
    rerender(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,second"
        defaultOpen
      />,
    );

    await waitFor(() => {
      expect(screen.queryByDisplayValue('Test Text')).not.toBeInTheDocument();
    });
    expect(screen.queryByLabelText('Replace in embroidery')).not.toBeInTheDocument();
  });

  it('keeps merged text paths in colorSvg after preset click when trace returns identical SVG', async () => {
    // Reproduces a regression where clicking the White on White preset wiped
    // the text overlay when both the prior trace and the post-preset trace
    // hit /api/convert and returned the same SVG string. Because tracedBaseSvg
    // did not change (Object.is), the text merge effect did not re-fire — but
    // the trace effect had already overwritten colorSvg with the un-merged SVG.
    const TRACED_SVG = '<svg viewBox="0 0 200 100"><path d="M0 0 L20 20"/></svg>';
    const TEXT_PATH_MARKER = '<path data-text="true" d="M10 20 L30 20"/>';

    // Return the same SVG for BOTH endpoints — that's the regression precondition:
    // the pre-preset trace and the post-preset trace yield identical strings, so
    // tracedBaseSvg state doesn't change after the preset re-trace.
    const fetchMock = jest.fn((url: string, _init?: RequestInit) => Promise.resolve({
      ok: true,
      json: jest.fn().mockResolvedValue(
        url === '/api/convert'
          ? {
            success: true,
            result: {
              svg: TRACED_SVG,
              pathCount: 1,
              nodeCount: 12,
              width: 200,
              height: 100,
              processingTimeMs: 5,
            },
          }
          : {
            success: true,
            svg: TRACED_SVG,
            detectedColors: ['#111827'],
          },
      ),
    }));
    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    renderTextToSvgPathsMock.mockResolvedValue(TEXT_PATH_MARKER);

    mergeSvgWithTextPathsMock.mockImplementation((svg: string, paths: string) => {
      if (!paths || paths.trim().length === 0) return svg;
      return svg.replace('</svg>', `${paths}</svg>`);
    });

    // Force digitize to return null so onColorSvgChange receives the raw
    // colorSvg state (otherwise the parent would see stitchPlanToSvg output).
    digitizeMock.mockReturnValue(null as unknown as StitchPlan);

    const colorSvgHistory: (string | null)[] = [];
    const onColorSvgChange = jest.fn((svg: string | null) => {
      colorSvgHistory.push(svg);
    });

    render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,abc"
        defaultOpen
        onColorSvgChange={onColorSvgChange}
      />,
    );

    // Wait for the initial trace and automatic OCR, then edit detected text.
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByDisplayValue('Test Text')).toBeInTheDocument());
    const textInput = screen.getByRole('textbox', { name: 'Region 1 text' });
    fireEvent.change(textInput, { target: { value: 'WIFE' } });
    fireEvent.blur(textInput);
    await waitFor(() => expect(screen.getByDisplayValue('WIFE')).toBeInTheDocument());

    // Editing the detected text should activate replacement and update the preview.
    await waitFor(() => {
      const latest = colorSvgHistory.at(-1);
      expect(latest).toContain('data-text="true"');
    });

    fetchMock.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'White on White' }));

    // Wait for the preset-driven re-trace to fire (same SVG comes back).
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    // After the trace settles, the most recent colorSvg the parent observed
    // MUST still contain the text marker. With the bug, the trace effect
    // overwrote colorSvg with the un-merged SVG and the merge never re-ran
    // (because tracedBaseSvg was Object.is-equal to its previous value).
    await waitFor(() => {
      // Give effects a chance to fully settle past the trace completion.
      const latest = colorSvgHistory.at(-1);
      expect(latest).toContain('data-text="true"');
    });
  });
});
