import type { Point } from '../../svg-path';
import { STITCH, JUMP, TRIM } from '../types';
import type { Stitch, StitchElement, EmbroiderySettings } from '../types';
import { RunningStitchElement } from './running-stitch';

export class BeanStitchElement implements StitchElement {
  type = 'bean-stitch';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings): Stitch[] {
    // Generate running stitch anchor points first
    const runner = new RunningStitchElement(this.polylines, this.color);
    const baseStitches = runner.digitize(settings);

    if (baseStitches.length === 0) return [];

    // Apply the bean modifier: for each pair of consecutive STITCH anchors,
    // produce forward -> back -> forward (triple stitch)
    const result: Stitch[] = [];
    let prev: Stitch | null = null;

    for (const stitch of baseStitches) {
      if (stitch.cmd !== STITCH) {
        // Pass through JUMP/TRIM commands as-is
        result.push(stitch);
        prev = null;
        continue;
      }

      if (prev === null) {
        // First stitch in a segment
        result.push({ x: stitch.x, y: stitch.y, cmd: STITCH });
        prev = stitch;
        continue;
      }

      // Bean pattern: forward to current, back to previous, forward to current
      result.push({ x: stitch.x, y: stitch.y, cmd: STITCH });
      result.push({ x: prev.x, y: prev.y, cmd: STITCH });
      result.push({ x: stitch.x, y: stitch.y, cmd: STITCH });

      prev = stitch;
    }

    return result.filter(s => Number.isFinite(s.x) && Number.isFinite(s.y));
  }
}
