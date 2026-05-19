import type { Stitch, StitchElement, EmbroiderySettings } from '../types';
import type { Point } from '../../svg-path';
import { JUMP } from '../types';
import { FillStitchElement, type FillStitchOptions } from './fill-stitch';
import { SatinColumnElement } from './satin-column';

export class FillWithSatinOutlineElement implements StitchElement {
  type = 'fill-with-satin-outline';

  constructor(
    public polylines: Point[][],
    public color: string,
    private fillOptions: FillStitchOptions = {},
  ) {}

  digitize(settings: EmbroiderySettings): Stitch[] {
    const fill = new FillStitchElement(this.polylines, this.color, this.fillOptions).digitize(settings);
    const outline = new SatinColumnElement(this.polylines, this.color).digitize(settings);

    if (fill.length === 0) return outline;
    if (outline.length === 0) return fill;

    return [
      ...fill,
      { x: outline[0].x, y: outline[0].y, cmd: JUMP },
      ...outline,
    ];
  }
}
