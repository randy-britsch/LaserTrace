import type { Point } from '../svg-path';

const CELL_MM = 2.4;
const MIN_SATIN_WIDTH_MM = 0.8;
const MIN_CROWDED_SATIN_WIDTH_MM = 0.35;
const CLEARANCE_MARGIN_MM = 0.25;
const SAMPLE_FRACTIONS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

interface IndexedSegment {
  start: Point;
  end: Point;
  owner: number;
  startDistance: number;
  endDistance: number;
}

interface IndexedPolyline {
  points: Point[];
  owner: number;
  length: number;
  closed: boolean;
  verticalFraction: number;
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
}

export interface TracedSatinDetailRegion {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  owner?: Point[];
}

export interface TracedSatinClearancePlan {
  widths: Array<Array<number | null>>;
  detailRegions: TracedSatinDetailRegion[];
}

function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

function distanceToSegment(point: Point, segment: IndexedSegment): number {
  const dx = segment.end.x - segment.start.x;
  const dy = segment.end.y - segment.start.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1,
    ((point.x - segment.start.x) * dx + (point.y - segment.start.y) * dy) / lengthSquared,
  ));
  return Math.hypot(point.x - segment.start.x - t * dx, point.y - segment.start.y - t * dy);
}

function pointAtDistance(points: Point[], target: number): Point {
  let walked = 0;
  for (let index = 1; index < points.length; index++) {
    const start = points[index - 1];
    const end = points[index];
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (walked + length >= target && length > 0) {
      const t = (target - walked) / length;
      return { x: start.x + t * (end.x - start.x), y: start.y + t * (end.y - start.y) };
    }
    walked += length;
  }
  return points.at(-1) ?? { x: 0, y: 0 };
}

/**
 * Size satin from nearby traced centerlines so narrow openings remain visible.
 * Thin-only coverage can return null for crowded details. Full coverage keeps
 * those details as narrower satin columns instead.
 */
export function planTracedSatinClearance(
  polylinesByPath: Point[][][],
  targetWidthMm: number,
  includeCrowdedLines = false,
): TracedSatinClearancePlan {
  const records: IndexedPolyline[][] = [];
  const grid = new Map<string, IndexedSegment[]>();
  let nextOwner = 0;

  for (const pathPolylines of polylinesByPath) {
    const pathRecords: IndexedPolyline[] = [];
    for (const points of pathPolylines) {
      const owner = nextOwner++;
      const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
      for (const point of points) {
        bounds.minX = Math.min(bounds.minX, point.x);
        bounds.maxX = Math.max(bounds.maxX, point.x);
        bounds.minY = Math.min(bounds.minY, point.y);
        bounds.maxY = Math.max(bounds.maxY, point.y);
      }
      let walked = 0;
      let verticalLength = 0;
      for (let index = 1; index < points.length; index++) {
        const start = points[index - 1];
        const end = points[index];
        const length = Math.hypot(end.x - start.x, end.y - start.y);
        if (Math.abs(end.y - start.y) > Math.abs(end.x - start.x) * 2) verticalLength += length;
        const parts = Math.max(1, Math.ceil(length / CELL_MM));
        for (let part = 0; part < parts; part++) {
          const from = part / parts;
          const to = (part + 1) / parts;
          const segment: IndexedSegment = {
            start: { x: start.x + (end.x - start.x) * from, y: start.y + (end.y - start.y) * from },
            end: { x: start.x + (end.x - start.x) * to, y: start.y + (end.y - start.y) * to },
            owner,
            startDistance: walked + length * from,
            endDistance: walked + length * to,
          };
          const minX = Math.floor(Math.min(segment.start.x, segment.end.x) / CELL_MM);
          const maxX = Math.floor(Math.max(segment.start.x, segment.end.x) / CELL_MM);
          const minY = Math.floor(Math.min(segment.start.y, segment.end.y) / CELL_MM);
          const maxY = Math.floor(Math.max(segment.start.y, segment.end.y) / CELL_MM);
          for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) {
            const key = cellKey(x, y);
            const bucket = grid.get(key) ?? [];
            bucket.push(segment);
            grid.set(key, bucket);
          }
        }
        walked += length;
      }
      const first = points[0];
      const last = points.at(-1);
      pathRecords.push({
        points,
        owner,
        length: walked,
        closed: !!first && !!last && Math.hypot(first.x - last.x, first.y - last.y) < 0.001,
        verticalFraction: walked > 0 ? verticalLength / walked : 0,
        bounds,
      });
    }
    records.push(pathRecords);
  }

  const allRecords = records.flat();
  const designWidth = Math.max(...allRecords.map(record => record.bounds.maxX))
    - Math.min(...allRecords.map(record => record.bounds.minX));
  const designHeight = Math.max(...allRecords.map(record => record.bounds.maxY))
    - Math.min(...allRecords.map(record => record.bounds.minY));
  // Larger sewouts can support a sturdier minimum satin column. At a small
  // size, keep the narrow minimum so neighboring window openings stay open.
  const crowdedWidthFloor = Number.isFinite(designWidth * designHeight)
    ? Math.min(0.55, Math.max(MIN_CROWDED_SATIN_WIDTH_MM,
      0.0045 * Math.sqrt(Math.max(0, designWidth * designHeight))))
    : MIN_CROWDED_SATIN_WIDTH_MM;

  // A dense, upright contour is a likely window, door, or similar inset.
  // Nearby small paths include its mullions and panes. Keep broad roof and
  // facade lines at full satin width even when the source has double edges.
  const detailRegions = records.flat().filter(record => {
    const width = record.bounds.maxX - record.bounds.minX;
    const height = record.bounds.maxY - record.bounds.minY;
    return width > 0.001 && width <= 18
      && height >= 4 && height <= 25
      && height >= width * 0.7
      && record.length >= height * 1.5 && record.length <= 100
      && (width <= 5 || record.verticalFraction >= 0.4);
  });

  const widths = records.map(pathRecords => pathRecords.map(record => {
    if (record.points.length < 2 || record.length < 0.001) return null;
    const centerX = (record.bounds.minX + record.bounds.maxX) / 2;
    const centerY = (record.bounds.minY + record.bounds.maxY) / 2;
    const isInsetDetail = detailRegions.some(region => region.owner === record.owner || (
      centerX >= region.bounds.minX - 0.4 && centerX <= region.bounds.maxX + 0.4
      && centerY >= region.bounds.minY - 0.4 && centerY <= region.bounds.maxY + 0.4
      && record.bounds.maxX - record.bounds.minX <= region.bounds.maxX - region.bounds.minX + 0.8
      && record.bounds.maxY - record.bounds.minY <= region.bounds.maxY - region.bounds.minY + 0.8
    ));
    if (!isInsetDetail && !includeCrowdedLines) return targetWidthMm;
    const clearances = SAMPLE_FRACTIONS.map(fraction => {
      const along = record.length * fraction;
      const point = pointAtDistance(record.points, along);
      const cellX = Math.floor(point.x / CELL_MM);
      const cellY = Math.floor(point.y / CELL_MM);
      let nearest = Infinity;
      for (let x = cellX - 1; x <= cellX + 1; x++) for (let y = cellY - 1; y <= cellY + 1; y++) {
        for (const segment of grid.get(cellKey(x, y)) ?? []) {
          if (segment.owner === record.owner) {
            const pathGap = along < segment.startDistance
              ? segment.startDistance - along
              : along > segment.endDistance ? along - segment.endDistance : 0;
            const nonlocalGap = record.closed ? Math.min(pathGap, record.length - pathGap) : pathGap;
            if (nonlocalGap < targetWidthMm * 2) continue;
          }
          nearest = Math.min(nearest, distanceToSegment(point, segment));
        }
      }
      return nearest;
    }).sort((left, right) => left - right);
    // A single crossing or shared endpoint does not make the whole path crowded.
    let width = Math.min(targetWidthMm, clearances[2] - CLEARANCE_MARGIN_MM);
    if (record.closed) {
      const opening = Math.min(
        record.bounds.maxX - record.bounds.minX,
        record.bounds.maxY - record.bounds.minY,
      );
      width = Math.min(width, opening * 0.5);
    }
    if (width < MIN_SATIN_WIDTH_MM && !includeCrowdedLines) return null;
    return Math.min(targetWidthMm, Math.max(
      includeCrowdedLines ? crowdedWidthFloor : MIN_SATIN_WIDTH_MM,
      Math.floor(width * 10) / 10,
    ));
  }));
  // Arch tops commonly sit just above narrow vertical pane paths. Thin-only
  // coverage uses these regions to switch crowded portions to running stitch.
  return {
    widths,
    detailRegions: detailRegions.map(record => ({
      minX: record.bounds.minX - 3,
      maxX: record.bounds.maxX + 3,
      minY: record.bounds.minY - 5,
      maxY: record.bounds.maxY + 0.4,
      owner: record.points,
    })),
  };
}
