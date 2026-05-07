import type { Point } from '../../svg-path';
import { distance, pointsEqual } from '../../svg-path';
import { STITCH, JUMP } from '../types';
import type { Stitch, StitchElement, EmbroiderySettings } from '../types';
import { RunningStitchElement } from './running-stitch';

function isFinitePoint(p: Point): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

function pointInPolygon(pt: Point, polygon: Point[]): boolean {
  let inside = false;
  const n = polygon.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i].x, yi = polygon[i].y;
    const xj = polygon[j].x, yj = polygon[j].y;
    if ((yi > pt.y) !== (yj > pt.y) &&
        pt.x < (xj - xi) * (pt.y - yi) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export class FillStitchElement implements StitchElement {
  type = 'fill-stitch';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings): Stitch[] {
    const rowSpacing = Math.max(0.1, settings.rowSpacing);
    const stitchLen = Math.max(0.5, settings.fillStitchLength);
    const pullComp = settings.pullCompensation;

    const closedPolygons: Point[][] = [];
    const tooSmall: Point[][] = [];

    for (const polygon of this.polylines) {
      if (polygon.length < 3) {
        tooSmall.push(polygon);
        continue;
      }
      const closed = [...polygon];
      if (!pointsEqual(closed[0], closed[closed.length - 1])) {
        closed.push(closed[0]);
      }
      closedPolygons.push(closed);
    }

    // Fall back to running stitch for polylines with < 3 points
    if (closedPolygons.length === 0) {
      const runner = new RunningStitchElement(this.polylines, this.color);
      return runner.digitize(settings);
    }

    // Collect all edges for combined scanline fill (even-odd rule handles holes)
    const allEdges: { a: Point; b: Point }[] = [];
    let gMinX = Infinity, gMaxX = -Infinity, gMinY = Infinity, gMaxY = -Infinity;

    for (const closed of closedPolygons) {
      for (let i = 0; i < closed.length - 1; i++) {
        allEdges.push({ a: closed[i], b: closed[i + 1] });
      }
      for (const pt of closed) {
        if (pt.x < gMinX) gMinX = pt.x;
        if (pt.x > gMaxX) gMaxX = pt.x;
        if (pt.y < gMinY) gMinY = pt.y;
        if (pt.y > gMaxY) gMaxY = pt.y;
      }
    }

    const stitches: Stitch[] = [];
    let rowDir = 1;
    const startY = Math.ceil(gMinY / rowSpacing) * rowSpacing;
    let rowIndex = 0;

    for (let y = startY; y < gMaxY; y += rowSpacing) {
      const intersections: number[] = [];

      for (const edge of allEdges) {
        const { a, b } = edge;
        if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
          const t = (y - a.y) / (b.y - a.y);
          const x = a.x + t * (b.x - a.x);
          if (Number.isFinite(x)) {
            intersections.push(x);
          }
        }
      }

      intersections.sort((a, b) => a - b);

      // Diamond pattern stagger: shift each row's start position
      const stagger = (rowIndex % 4) * stitchLen / 4;

      for (let i = 0; i + 1 < intersections.length; i += 2) {
        let xStart = intersections[i] - pullComp;
        let xEnd = intersections[i + 1] + pullComp;
        const rowLen = Math.abs(xEnd - xStart);
        if (rowLen < rowSpacing) continue;

        // Boustrophedon: alternate direction each row
        if (rowDir < 0) [xStart, xEnd] = [xEnd, xStart];

        if (stitches.length > 0) {
          stitches.push({ x: xStart, y, cmd: JUMP });
        }

        const dir = xEnd > xStart ? 1 : -1;
        const steps = Math.max(1, Math.floor(rowLen / stitchLen));

        for (let s = 0; s <= steps; s++) {
          let x: number;
          if (s === steps) {
            x = xEnd;
          } else {
            // Apply stagger offset to the start position
            x = xStart + dir * (s * stitchLen + stagger);
            // Clamp within row bounds
            if (dir > 0) {
              x = Math.min(x, xEnd);
            } else {
              x = Math.max(x, xEnd);
            }
          }
          if (Number.isFinite(x) && Number.isFinite(y)) {
            stitches.push({ x, y, cmd: STITCH });
          }
        }
      }

      rowDir *= -1;
      rowIndex++;
    }

    // Handle polylines too small for fill — running stitch along outline
    if (tooSmall.length > 0 && stitches.length > 0) {
      const runner = new RunningStitchElement(tooSmall, this.color);
      const outlineStitches = runner.digitize(settings);
      if (outlineStitches.length > 0) {
        stitches.push({ x: outlineStitches[0].x, y: outlineStitches[0].y, cmd: JUMP });
        stitches.push(...outlineStitches);
      }
    }

    return stitches.filter(s => Number.isFinite(s.x) && Number.isFinite(s.y));
  }
}
