import type { Stitch, StitchElement, EmbroiderySettings } from '../types';
import type { Point } from '../../svg-path';
import { JUMP } from '../types';
import { FillStitchElement, type FillStitchOptions } from './fill-stitch';
import { BeanStitchElement } from './bean-stitch';

const LIGHT_FILL_ROW_SPACING_MULTIPLIER = 5;
const MIN_LIGHT_FILL_ROW_SPACING = 1.2;
const GENERATED_FILL_ROW_SPACING_MULTIPLIER = 3;
const MIN_GENERATED_FILL_ROW_SPACING = 1.6;
const MAX_GENERATED_FILL_ROW_SPACING = 2.2;

function joinStitches(fill: Stitch[], outline: Stitch[]): Stitch[] {
  const joined: Stitch[] = [];
  for (const stitch of fill) joined.push(stitch);
  joined.push({ x: outline[0].x, y: outline[0].y, cmd: JUMP });
  for (const stitch of outline) joined.push(stitch);
  return joined;
}

export class FillWithRunningOutlineElement implements StitchElement {
  type = 'fill-with-running-outline';

  constructor(
    public polylines: Point[][],
    public color: string,
    private fillOptions: FillStitchOptions = {},
  ) {}

  digitize(settings: EmbroiderySettings): Stitch[] {
    const rowSpacing = this.fillOptions.sparseFill && this.fillOptions.sparseRowSpacing !== undefined
      ? Math.max(settings.rowSpacing, this.fillOptions.sparseRowSpacing)
      : this.fillOptions.sparseFill
      ? Math.min(
        Math.max(settings.rowSpacing * GENERATED_FILL_ROW_SPACING_MULTIPLIER, MIN_GENERATED_FILL_ROW_SPACING),
        MAX_GENERATED_FILL_ROW_SPACING,
      )
      : Math.max(
        settings.rowSpacing * LIGHT_FILL_ROW_SPACING_MULTIPLIER,
        MIN_LIGHT_FILL_ROW_SPACING,
      );
    const lightFillSettings: EmbroiderySettings = {
      ...settings,
      rowSpacing,
    };
    const fill = new FillStitchElement(this.polylines, this.color, this.fillOptions).digitize(lightFillSettings);
    const outline = new BeanStitchElement(this.polylines, this.color).digitize(settings);

    if (this.fillOptions.suppressOutline) return fill.length > 0 ? fill : outline;
    if (fill.length === 0) return outline;
    if (outline.length === 0) return fill;

    return joinStitches(fill, outline);
  }
}
