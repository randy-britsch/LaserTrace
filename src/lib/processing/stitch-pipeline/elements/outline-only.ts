import type { Point } from '../../svg-path';
import { distance } from '../../svg-path';
import { STITCH, JUMP, TRIM } from '../types';
import type { Stitch, StitchElement, EmbroiderySettings } from '../types';

// Shoelace formula: positive area = clockwise in screen coords (Y-down) = outer contour
function signedArea(points: Point[]): number {
  let area = 0;
  for (let i = 0; i < points.length - 1; i++) {
    area += points[i].x * points[i + 1].y - points[i + 1].x * points[i].y;
  }
  return area * 0.5;
}

function isFinitePoint(p: Point): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

export class OutlineOnlyElement implements StitchElement {
  type = 'outline-only';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings): Stitch[] {
    const outerContours = this.classifyContours();
    if (outerContours.length === 0) return [];

    const stitches: Stitch[] = [];
    const len = Math.max(0.5, settings.runningStitchLength);

    for (let ci = 0; ci < outerContours.length; ci++) {
      const contour = outerContours[ci];
      if (contour.length < 2) continue;

      const start = contour[0];
      if (!isFinitePoint(start)) continue;

      if (stitches.length > 0) {
        stitches.push({ x: start.x, y: start.y, cmd: TRIM });
        stitches.push({ x: start.x, y: start.y, cmd: JUMP });
      }

      stitches.push({ x: start.x, y: start.y, cmd: STITCH });

      // Compute total length for even distribution
      let totalLen = 0;
      for (let i = 1; i < contour.length; i++) {
        if (!isFinitePoint(contour[i]) || !isFinitePoint(contour[i - 1])) continue;
        totalLen += distance(contour[i - 1], contour[i]);
      }

      if (totalLen < 0.001) continue;

      const numStitches = Math.ceil(totalLen / len);
      const evenLen = totalLen / numStitches;

      let accumulated = 0;
      let nextThreshold = evenLen;

      for (let i = 1; i < contour.length; i++) {
        const prev = contour[i - 1];
        const curr = contour[i];
        if (!isFinitePoint(prev) || !isFinitePoint(curr)) continue;

        const segLen = distance(prev, curr);
        if (segLen < 0.001) continue;

        const dx = (curr.x - prev.x) / segLen;
        const dy = (curr.y - prev.y) / segLen;
        const segStart = accumulated;

        while (nextThreshold <= accumulated + segLen + 0.0001) {
          const offset = nextThreshold - segStart;
          if (offset > 0 && offset <= segLen) {
            const x = prev.x + dx * offset;
            const y = prev.y + dy * offset;
            if (Number.isFinite(x) && Number.isFinite(y)) {
              stitches.push({ x, y, cmd: STITCH });
            }
          }
          nextThreshold += evenLen;
        }

        accumulated += segLen;
      }

      // Always stitch the endpoint
      const last = contour[contour.length - 1];
      if (isFinitePoint(last)) {
        const prevStitch = stitches[stitches.length - 1];
        if (!prevStitch || distance(prevStitch, last) > 0.1) {
          stitches.push({ x: last.x, y: last.y, cmd: STITCH });
        }
      }
    }

    // Final validation: reject any non-finite coordinates
    return stitches.filter(s => Number.isFinite(s.x) && Number.isFinite(s.y));
  }

  private classifyContours(): Point[][] {
    if (this.polylines.length === 0) return [];

    // Polylines with < 3 points can't form a closed contour, treat as outer
    const openLines: Point[][] = [];
    const closedContours: { points: Point[]; area: number }[] = [];

    for (const pl of this.polylines) {
      if (pl.length < 3) {
        if (pl.length >= 2) openLines.push(pl);
        continue;
      }

      const area = signedArea(pl);
      closedContours.push({ points: pl, area });
    }

    if (closedContours.length === 0) return openLines;

    // Check if all areas have the same sign — Ink/Stitch fallback
    const allPositive = closedContours.every(c => c.area >= 0);
    const allNegative = closedContours.every(c => c.area <= 0);

    let outers: Point[][];

    if (allPositive || allNegative) {
      // All same winding — largest absolute area is outer, rest are also outer
      // (can't reliably distinguish holes when winding is uniform)
      outers = closedContours.map(c => c.points);
    } else {
      // Mixed winding: positive (CW in Y-down) = outer, negative = hole
      outers = closedContours
        .filter(c => c.area >= 0)
        .map(c => c.points);
    }

    return [...outers, ...openLines];
  }
}
