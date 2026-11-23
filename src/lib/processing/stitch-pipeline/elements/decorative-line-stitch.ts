import type { Point } from '../../svg-path';
import { distance } from '../../svg-path';
import { JUMP, STITCH, TRIM } from '../types';
import type { EmbroiderySettings, Stitch, StitchElement } from '../types';
import { RunningStitchElement } from './running-stitch';

type LinePattern = 'zigzag' | 'ripple';

/** Apply a transverse decorative pattern to the evenly sampled running path. */
export class DecorativeLineStitchElement implements StitchElement {
  type: string;

  constructor(
    public polylines: Point[][],
    public color: string,
    private pattern: LinePattern,
  ) {
    this.type = `${pattern}-stitch`;
  }

  digitize(settings: EmbroiderySettings): Stitch[] {
    const centerline = new RunningStitchElement(this.polylines, this.color).digitize(settings);
    const amplitude = Math.max(0.18, Math.min(0.8, settings.rowSpacing * 0.75));
    const waveLength = Math.max(1.2, settings.runningStitchLength * 4);
    const result: Stitch[] = [];
    let distanceOnRun = 0;
    let side = 1;

    for (let index = 0; index < centerline.length; index++) {
      const stitch = centerline[index];
      if (stitch.cmd !== STITCH) {
        result.push(stitch);
        distanceOnRun = 0;
        side = 1;
        continue;
      }

      const previous = centerline[index - 1];
      const next = centerline[index + 1];
      const before = previous?.cmd === STITCH ? previous : null;
      const after = next?.cmd === STITCH ? next : null;
      const from = before ?? stitch;
      const to = after ?? stitch;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const length = Math.hypot(dx, dy);

      if (before) distanceOnRun += distance(before, stitch);
      if (length <= 1e-8) {
        result.push({ ...stitch });
        continue;
      }

      const offset = this.pattern === 'zigzag'
        ? (side *= -1) * amplitude
        : Math.sin((distanceOnRun / waveLength) * Math.PI * 2) * amplitude;
      result.push({
        x: stitch.x - (dy / length) * offset,
        y: stitch.y + (dx / length) * offset,
        cmd: STITCH,
      });
    }

    return result.filter((stitch) => Number.isFinite(stitch.x) && Number.isFinite(stitch.y));
  }
}

/** Preserve authored path vertices as individual stitches, with safe travel gaps. */
export class ManualStitchElement implements StitchElement {
  type = 'manual-stitch';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings): Stitch[] {
    const result: Stitch[] = [];
    const scale = Math.max(1, settings.stitchScaleCompensation ?? 1);
    const minStitchLength = 0.45 * scale;
    const trimDistance = (settings.artworkStyle === 'cartoon_render' ? 10 : 7) * scale;

    for (const line of this.polylines) {
      const points = line.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
      if (points.length < 2) continue;
      const start = points[0];
      const last = result[result.length - 1];
      if (last) {
        if (distance(last, start) > trimDistance) result.push({ x: last.x, y: last.y, cmd: TRIM });
        result.push({ x: start.x, y: start.y, cmd: JUMP });
      }
      result.push({ x: start.x, y: start.y, cmd: STITCH });

      let lastPoint = start;
      for (const point of points.slice(1)) {
        if (distance(lastPoint, point) < minStitchLength) continue;
        result.push({ x: point.x, y: point.y, cmd: STITCH });
        lastPoint = point;
      }

      const end = points[points.length - 1];
      if (distance(lastPoint, end) > 1e-8 && distance(lastPoint, end) >= minStitchLength * 0.6) {
        result.push({ x: end.x, y: end.y, cmd: STITCH });
      }
    }

    return result;
  }
}
