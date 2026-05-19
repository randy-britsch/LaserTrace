import type { Point } from '../../svg-path';
import type { Stitch, StitchElement, EmbroiderySettings } from '../types';
import { JUMP } from '../types';
import { FillStitchElement, type FillStitchOptions } from './fill-stitch';
import { BeanStitchElement } from './bean-stitch';

const WHITEWORK_FILL_SPACING_MULTIPLIER = 5;
const MIN_WHITEWORK_FILL_SPACING = 1.2;

export class WhiteworkElement implements StitchElement {
  type = 'whitework';

  constructor(
    public polylines: Point[][],
    public color: string,
    private fillOptions: FillStitchOptions = {},
  ) {}

  digitize(settings: EmbroiderySettings): Stitch[] {
    const fillSettings: EmbroiderySettings = {
      ...settings,
      rowSpacing: Math.max(
        settings.rowSpacing * WHITEWORK_FILL_SPACING_MULTIPLIER,
        MIN_WHITEWORK_FILL_SPACING,
      ),
    };

    const transposed = this.polylines.map(pl =>
      pl.map(p => ({ x: p.y, y: p.x })),
    );
    const rawFill = new FillStitchElement(transposed, this.color, this.fillOptions).digitize(fillSettings);
    const fill = rawFill.map(s => ({ ...s, x: s.y, y: s.x }));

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
