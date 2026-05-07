import type { Point } from '../../svg-path';
import { distance } from '../../svg-path';
import { STITCH, JUMP } from '../types';
import type { Stitch, StitchElement, EmbroiderySettings } from '../types';

function computePathLength(points: Point[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += distance(points[i - 1], points[i]);
  }
  return len;
}

function interpolateAlongPath(points: Point[], t: number): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1 || t <= 0) return points[0];
  if (t >= 1) return points[points.length - 1];

  const totalLen = computePathLength(points);
  const targetLen = t * totalLen;
  let accumulated = 0;

  for (let i = 1; i < points.length; i++) {
    const segLen = distance(points[i - 1], points[i]);
    if (accumulated + segLen >= targetLen) {
      const segT = segLen > 0 ? (targetLen - accumulated) / segLen : 0;
      return {
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * segT,
        y: points[i - 1].y + (points[i].y - points[i - 1].y) * segT,
      };
    }
    accumulated += segLen;
  }

  return points[points.length - 1];
}

export class SatinColumnElement implements StitchElement {
  type = 'satin-column';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings): Stitch[] {
    const stitches: Stitch[] = [];
    const columnWidth = settings.rowSpacing * 4;
    const halfWidth = columnWidth / 2;
    const zigzagSpacing = settings.rowSpacing;
    const pullComp = settings.pullCompensation;

    for (let pi = 0; pi < this.polylines.length; pi++) {
      const path = this.polylines[pi];
      if (path.length < 2) continue;

      if (stitches.length > 0) {
        stitches.push({ x: path[0].x, y: path[0].y, cmd: JUMP });
      }

      const railLeft: Point[] = [];
      const railRight: Point[] = [];
      const centerPoints: Point[] = [];

      for (let i = 0; i < path.length; i++) {
        const p = path[i];

        let tx: number, ty: number;
        if (i === 0) {
          tx = path[1].x - path[0].x;
          ty = path[1].y - path[0].y;
        } else if (i === path.length - 1) {
          tx = path[i].x - path[i - 1].x;
          ty = path[i].y - path[i - 1].y;
        } else {
          tx = path[i + 1].x - path[i - 1].x;
          ty = path[i + 1].y - path[i - 1].y;
        }

        const len = Math.sqrt(tx * tx + ty * ty);
        if (len < 0.001) continue;

        // Perpendicular normal
        const nx = -ty / len;
        const ny = tx / len;

        railLeft.push({ x: p.x + nx * (halfWidth + pullComp), y: p.y + ny * (halfWidth + pullComp) });
        railRight.push({ x: p.x - nx * (halfWidth + pullComp), y: p.y - ny * (halfWidth + pullComp) });
        centerPoints.push(p);
      }

      if (railLeft.length < 2) continue;

      // Center-run underlay for stability
      stitches.push({ x: centerPoints[0].x, y: centerPoints[0].y, cmd: STITCH });
      let walked = 0;
      for (let i = 1; i < centerPoints.length; i++) {
        walked += distance(centerPoints[i - 1], centerPoints[i]);
        if (walked >= zigzagSpacing * 2) {
          stitches.push({ x: centerPoints[i].x, y: centerPoints[i].y, cmd: STITCH });
          walked = 0;
        }
      }
      const lastCenter = centerPoints[centerPoints.length - 1];
      stitches.push({ x: lastCenter.x, y: lastCenter.y, cmd: STITCH });

      // Jump back to start of left rail for satin pass
      stitches.push({ x: railLeft[0].x, y: railLeft[0].y, cmd: JUMP });

      // Cross-stitch zigzag between left/right rails
      const totalLen = computePathLength(centerPoints);
      const numPairs = Math.max(2, Math.round(totalLen / zigzagSpacing));

      for (let i = 0; i <= numPairs; i++) {
        const t = i / numPairs;
        const leftPt = interpolateAlongPath(railLeft, t);
        const rightPt = interpolateAlongPath(railRight, t);

        if (i % 2 === 0) {
          stitches.push({ x: leftPt.x, y: leftPt.y, cmd: STITCH });
          stitches.push({ x: rightPt.x, y: rightPt.y, cmd: STITCH });
        } else {
          stitches.push({ x: rightPt.x, y: rightPt.y, cmd: STITCH });
          stitches.push({ x: leftPt.x, y: leftPt.y, cmd: STITCH });
        }
      }
    }

    return stitches.filter(s => Number.isFinite(s.x) && Number.isFinite(s.y));
  }
}
