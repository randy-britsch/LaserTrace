import type { Point } from '../../svg-path';
import { pointsEqual } from '../../svg-path';
import { STITCH, JUMP } from '../types';
import type { Stitch, StitchElement, EmbroiderySettings } from '../types';
import { RunningStitchElement } from './running-stitch';

export interface FillStitchOptions {
  solidFill?: boolean;
}

function scanlineFillPolygons(
  polygons: Point[][],
  rowSpacing: number,
  stitchLen: number,
  pullComp: number,
): Stitch[] {
  const allEdges: { a: Point; b: Point }[] = [];
  let gMinX = Infinity, gMaxX = -Infinity, gMinY = Infinity, gMaxY = -Infinity;

  for (const closed of polygons) {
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

  if (!Number.isFinite(gMinX) || !Number.isFinite(gMaxX) ||
      !Number.isFinite(gMinY) || !Number.isFinite(gMaxY)) {
    return [];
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
      if (rowLen < 0.4) continue;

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

  return stitches;
}

function appendStitchGroup(target: Stitch[], group: Stitch[]): void {
  if (group.length === 0) return;
  const firstNeedlePoint = group.find(stitch => stitch.cmd === STITCH) ?? group[0];
  if (target.length > 0) {
    target.push({ x: firstNeedlePoint.x, y: firstNeedlePoint.y, cmd: JUMP });
  }
  target.push(...group);
}

export class FillStitchElement implements StitchElement {
  type = 'fill-stitch';

  constructor(
    public polylines: Point[][],
    public color: string,
    private options: FillStitchOptions = {},
  ) {}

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

    const stitches: Stitch[] = [];
    if (this.options.solidFill) {
      for (const closed of closedPolygons) {
        const group = scanlineFillPolygons([closed], rowSpacing, stitchLen, pullComp);
        appendStitchGroup(stitches, group);
      }
    } else {
      stitches.push(...scanlineFillPolygons(closedPolygons, rowSpacing, stitchLen, pullComp));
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
