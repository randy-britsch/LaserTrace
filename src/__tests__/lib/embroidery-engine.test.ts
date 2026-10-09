import { digitizeWithEngine } from '@/lib/embroidery-engine';
import { svgToStitchPlanV2 } from '@/lib/embroidery-v2';
import { digitize } from '@/lib/processing/stitch';
import type { StitchPlan } from '@/lib/processing/stitch';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';

jest.mock('@/lib/processing/stitch', () => ({
  digitize: jest.fn(),
}));

jest.mock('@/lib/embroidery-v2/pipeline', () => ({
  svgToStitchPlanV2: jest.fn(),
}));

const legacyPlan = { blocks: [], stitchCount: 0 } as unknown as StitchPlan;
const modernPlan = { blocks: [], stitchCount: 1 } as unknown as StitchPlan;

describe('digitizeWithEngine automatic satin conversion', () => {
  const previousEngine = process.env.EMBROIDERY_ENGINE;

  beforeEach(() => {
    delete process.env.EMBROIDERY_ENGINE;
    jest.clearAllMocks();
    jest.mocked(digitize).mockReturnValue(legacyPlan);
    jest.mocked(svgToStitchPlanV2).mockReturnValue(modernPlan);
  });

  afterAll(() => {
    if (previousEngine === undefined) delete process.env.EMBROIDERY_ENGINE;
    else process.env.EMBROIDERY_ENGINE = previousEngine;
  });

  it('keeps the default settings on v1', () => {
    const svg = '<svg />';

    expect(DEFAULT_EMBROIDERY_SETTINGS.automaticSatinConversion).toBe(false);
    expect(digitizeWithEngine(svg, DEFAULT_EMBROIDERY_SETTINGS)).toBe(legacyPlan);
    expect(digitize).toHaveBeenCalledWith(svg, DEFAULT_EMBROIDERY_SETTINGS, {});
    expect(svgToStitchPlanV2).not.toHaveBeenCalled();
  });

  it('uses the per-path v1 hybrid for automatic satin conversion', () => {
    const svg = `<svg width="100mm" height="100mm" viewBox="0 0 100 100">
      <path data-embroidery-text-element="satin" fill="#000" d="M0 0 L100 0 M0 2 L100 2" />
      <path fill="#000" d="M0 49 L100 49 L100 51 L0 51 Z" />
    </svg>`;
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS, automaticSatinConversion: true };

    expect(digitizeWithEngine(svg, settings)).toBe(legacyPlan);
    expect(digitize).toHaveBeenCalledWith(svg, settings, {});
    expect(svgToStitchPlanV2).not.toHaveBeenCalled();
  });

  it('keeps Ink/Stitch-authored satin on the legacy parser and element route', () => {
    const svg = '<svg><path inkstitch:satin_column="true" fill="#000000" d="M0 0 L100 0 M0 2 L100 2" /></svg>';
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS, automaticSatinConversion: true };

    expect(digitizeWithEngine(svg, settings)).toBe(legacyPlan);
    expect(digitize).toHaveBeenCalledWith(svg, settings, {});
    expect(svgToStitchPlanV2).not.toHaveBeenCalled();
  });

  it('keeps mixed eligible satin and ordinary closed fills on v1', () => {
    const svg = `<svg width="100mm" height="100mm" viewBox="0 0 100 100">
      <path fill="#222222" d="M 0 49 L 100 49 L 100 51 L 0 51 Z" />
      <path fill="#222222" d="M 20 20 L 40 20 L 40 40 L 20 40 Z" />
    </svg>`;
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS, automaticSatinConversion: true };

    expect(digitizeWithEngine(svg, settings)).toBe(legacyPlan);
    expect(digitize).toHaveBeenCalledWith(svg, settings, {});
    expect(svgToStitchPlanV2).not.toHaveBeenCalled();
  });

  it('still honors explicit v2 selection when automatic conversion is disabled', () => {
    process.env.EMBROIDERY_ENGINE = 'v2';
    const svg = '<svg><path fill="#000000" d="M0 0h10v10z" /></svg>';
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS, automaticSatinConversion: false };

    expect(digitizeWithEngine(svg, settings)).toBe(modernPlan);
    expect(svgToStitchPlanV2).toHaveBeenCalledWith(svg, {
      svgIngest: { hoopMm: { widthMm: settings.hoopWidth, heightMm: settings.hoopHeight } },
    });
    expect(digitize).not.toHaveBeenCalled();
  });
});