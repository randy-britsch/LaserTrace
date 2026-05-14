import type { Stitch, StitchElement, EmbroiderySettings } from '../types';
import type { Point } from '../../svg-path';
import { JUMP } from '../types';
import { FillStitchElement } from './fill-stitch';
import { OutlineOnlyElement } from './outline-only';

const LIGHT_FILL_ROW_SPACING_MULTIPLIER = 3;
const MIN_LIGHT_FILL_ROW_SPACING = 0.85;

export class FillWithRunningOutlineElement implements StitchElement {
  type = 'fill-with-running-outline';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings): Stitch[] {
    const lightFillSettings: EmbroiderySettings = {
      ...settings,
      rowSpacing: Math.max(
        settings.rowSpacing * LIGHT_FILL_ROW_SPACING_MULTIPLIER,
        MIN_LIGHT_FILL_ROW_SPACING,
      ),
    };
    const fill = new FillStitchElement(this.polylines, this.color).digitize(lightFillSettings);
    const outline = new OutlineOnlyElement(this.polylines, this.color).digitize(settings);

    if (fill.length === 0) return outline;
    if (outline.length === 0) return fill;

    return [
      ...fill,
      { x: outline[0].x, y: outline[0].y, cmd: JUMP },
      ...outline,
    ];
  }
}
