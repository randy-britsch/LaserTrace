import type { Stitch, StitchElement, EmbroiderySettings } from '../types';
import type { Point } from '../../svg-path';
import { JUMP } from '../types';
import { FillStitchElement, type FillStitchOptions } from './fill-stitch';
import { BeanStitchElement } from './bean-stitch';

const LIGHT_FILL_ROW_SPACING_MULTIPLIER = 5;
const MIN_LIGHT_FILL_ROW_SPACING = 1.2;

export class FillWithRunningOutlineElement implements StitchElement {
  type = 'fill-with-running-outline';

  constructor(
    public polylines: Point[][],
    public color: string,
    private fillOptions: FillStitchOptions = {},
  ) {}

  digitize(settings: EmbroiderySettings): Stitch[] {
    const lightFillSettings: EmbroiderySettings = {
      ...settings,
      rowSpacing: Math.max(
        settings.rowSpacing * LIGHT_FILL_ROW_SPACING_MULTIPLIER,
        MIN_LIGHT_FILL_ROW_SPACING,
      ),
    };
    const fill = new FillStitchElement(this.polylines, this.color, this.fillOptions).digitize(lightFillSettings);
    const outline = new BeanStitchElement(this.polylines, this.color).digitize(settings);

    if (fill.length === 0) return outline;
    if (outline.length === 0) return fill;

    return [
      ...fill,
      { x: outline[0].x, y: outline[0].y, cmd: JUMP },
      ...outline,
    ];
  }
}
