/**
 * SVG Path Parsing & Linearization — shared utility
 *
 * Extracted from gcode.ts for reuse by the stitch digitizer.
 * Parses SVG path `d` attributes into normalized commands,
 * linearizes Bézier curves, and approximates arcs.
 */

export interface Point {
  x: number;
  y: number;
}

export interface PathCommand {
  type: 'M' | 'L' | 'C' | 'Q' | 'Z';
  points: Point[];
}

/**
 * Parse an SVG path `d` attribute into normalized absolute commands.
 * Handles M, L, H, V, C, S, Q, T, A, Z (both absolute and relative).
 */
export function parseSvgPath(d: string, tolerance = 0.25): PathCommand[] {
  const commands: PathCommand[] = [];
  const tokens = d.match(/[MmLlCcQqZzHhVvSsTtAa][^MmLlCcQqZzHhVvSsTtAa]*/g);
  if (!tokens) return commands;

  let currentX = 0;
  let currentY = 0;
  let lastCp2: Point = { x: 0, y: 0 };
  let lastCommandType = '';

  for (const token of tokens) {
    const type = token[0];
    const nums = (token.slice(1).match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) || []).map(Number);

    switch (type) {
      case 'M':
        for (let i = 0; i < nums.length; i += 2) {
          currentX = nums[i]; currentY = nums[i + 1];
          commands.push({ type: i === 0 ? 'M' : 'L', points: [{ x: currentX, y: currentY }] });
        }
        break;
      case 'm':
        for (let i = 0; i < nums.length; i += 2) {
          currentX += nums[i]; currentY += nums[i + 1];
          commands.push({ type: i === 0 ? 'M' : 'L', points: [{ x: currentX, y: currentY }] });
        }
        break;
      case 'L':
        for (let i = 0; i < nums.length; i += 2) {
          currentX = nums[i]; currentY = nums[i + 1];
          commands.push({ type: 'L', points: [{ x: currentX, y: currentY }] });
        }
        break;
      case 'l':
        for (let i = 0; i < nums.length; i += 2) {
          currentX += nums[i]; currentY += nums[i + 1];
          commands.push({ type: 'L', points: [{ x: currentX, y: currentY }] });
        }
        break;
      case 'H':
        for (let i = 0; i < nums.length; i++) {
          currentX = nums[i];
          commands.push({ type: 'L', points: [{ x: currentX, y: currentY }] });
        }
        break;
      case 'h':
        for (let i = 0; i < nums.length; i++) {
          currentX += nums[i];
          commands.push({ type: 'L', points: [{ x: currentX, y: currentY }] });
        }
        break;
      case 'V':
        for (let i = 0; i < nums.length; i++) {
          currentY = nums[i];
          commands.push({ type: 'L', points: [{ x: currentX, y: currentY }] });
        }
        break;
      case 'v':
        for (let i = 0; i < nums.length; i++) {
          currentY += nums[i];
          commands.push({ type: 'L', points: [{ x: currentX, y: currentY }] });
        }
        break;
      case 'C':
        for (let i = 0; i < nums.length; i += 6) {
          const cp1 = { x: nums[i], y: nums[i + 1] };
          const cp2 = { x: nums[i + 2], y: nums[i + 3] };
          const end = { x: nums[i + 4], y: nums[i + 5] };
          commands.push({ type: 'C', points: [cp1, cp2, end] });
          lastCp2 = cp2; currentX = end.x; currentY = end.y;
        }
        break;
      case 'c':
        for (let i = 0; i < nums.length; i += 6) {
          const cp1 = { x: currentX + nums[i], y: currentY + nums[i + 1] };
          const cp2 = { x: currentX + nums[i + 2], y: currentY + nums[i + 3] };
          const end = { x: currentX + nums[i + 4], y: currentY + nums[i + 5] };
          commands.push({ type: 'C', points: [cp1, cp2, end] });
          lastCp2 = cp2; currentX = end.x; currentY = end.y;
        }
        break;
      case 'S':
        for (let i = 0; i < nums.length; i += 4) {
          const cp1 = isCubicPrev(lastCommandType)
            ? { x: 2 * currentX - lastCp2.x, y: 2 * currentY - lastCp2.y }
            : { x: currentX, y: currentY };
          const cp2 = { x: nums[i], y: nums[i + 1] };
          const end = { x: nums[i + 2], y: nums[i + 3] };
          commands.push({ type: 'C', points: [cp1, cp2, end] });
          lastCp2 = cp2; currentX = end.x; currentY = end.y;
        }
        break;
      case 's':
        for (let i = 0; i < nums.length; i += 4) {
          const cp1 = isCubicPrev(lastCommandType)
            ? { x: 2 * currentX - lastCp2.x, y: 2 * currentY - lastCp2.y }
            : { x: currentX, y: currentY };
          const cp2 = { x: currentX + nums[i], y: currentY + nums[i + 1] };
          const end = { x: currentX + nums[i + 2], y: currentY + nums[i + 3] };
          commands.push({ type: 'C', points: [cp1, cp2, end] });
          lastCp2 = cp2; currentX = end.x; currentY = end.y;
        }
        break;
      case 'Q':
        for (let i = 0; i < nums.length; i += 4) {
          const cp = { x: nums[i], y: nums[i + 1] };
          const end = { x: nums[i + 2], y: nums[i + 3] };
          commands.push({ type: 'Q', points: [cp, end] });
          lastCp2 = cp; currentX = end.x; currentY = end.y;
        }
        break;
      case 'q':
        for (let i = 0; i < nums.length; i += 4) {
          const cp = { x: currentX + nums[i], y: currentY + nums[i + 1] };
          const end = { x: currentX + nums[i + 2], y: currentY + nums[i + 3] };
          commands.push({ type: 'Q', points: [cp, end] });
          lastCp2 = cp; currentX = end.x; currentY = end.y;
        }
        break;
      case 'T':
        for (let i = 0; i < nums.length; i += 2) {
          const cp = isQuadPrev(lastCommandType)
            ? { x: 2 * currentX - lastCp2.x, y: 2 * currentY - lastCp2.y }
            : { x: currentX, y: currentY };
          const end = { x: nums[i], y: nums[i + 1] };
          commands.push({ type: 'Q', points: [cp, end] });
          lastCp2 = cp; currentX = end.x; currentY = end.y;
        }
        break;
      case 't':
        for (let i = 0; i < nums.length; i += 2) {
          const cp = isQuadPrev(lastCommandType)
            ? { x: 2 * currentX - lastCp2.x, y: 2 * currentY - lastCp2.y }
            : { x: currentX, y: currentY };
          const end = { x: currentX + nums[i], y: currentY + nums[i + 1] };
          commands.push({ type: 'Q', points: [cp, end] });
          lastCp2 = cp; currentX = end.x; currentY = end.y;
        }
        break;
      case 'A':
        for (let i = 0; i < nums.length; i += 7) {
          const end = { x: nums[i + 5], y: nums[i + 6] };
          for (const pt of approximateArc(currentX, currentY, nums[i], nums[i + 1], nums[i + 2], nums[i + 3] !== 0, nums[i + 4] !== 0, end.x, end.y, tolerance)) {
            commands.push({ type: 'L', points: [pt] });
          }
          currentX = end.x; currentY = end.y;
        }
        break;
      case 'a':
        for (let i = 0; i < nums.length; i += 7) {
          const end = { x: currentX + nums[i + 5], y: currentY + nums[i + 6] };
          for (const pt of approximateArc(currentX, currentY, nums[i], nums[i + 1], nums[i + 2], nums[i + 3] !== 0, nums[i + 4] !== 0, end.x, end.y, tolerance)) {
            commands.push({ type: 'L', points: [pt] });
          }
          currentX = end.x; currentY = end.y;
        }
        break;
      case 'Z': case 'z':
        commands.push({ type: 'Z', points: [] });
        break;
    }
    lastCommandType = type;
  }

  return commands;
}

/**
 * Flatten an SVG path into polylines (arrays of Points).
 * Bézier curves are linearized with adaptive subdivision.
 * Each subpath (M…Z or M…M) becomes one polyline.
 */
export function flattenPath(d: string, tolerance = 0.25): Point[][] {
  const commands = parseSvgPath(d, tolerance);
  const polylines: Point[][] = [];
  let current: Point[] = [];
  let pos: Point = { x: 0, y: 0 };
  let subpathStart: Point = { x: 0, y: 0 };

  for (const cmd of commands) {
    switch (cmd.type) {
      case 'M':
        if (current.length > 0) polylines.push(current);
        pos = cmd.points[0];
        subpathStart = pos;
        current = [pos];
        break;
      case 'L':
        pos = cmd.points[0];
        current.push(pos);
        break;
      case 'C': {
        const pts = linearizeCubic(pos, cmd.points[0], cmd.points[1], cmd.points[2], tolerance);
        current.push(...pts);
        pos = cmd.points[2];
        break;
      }
      case 'Q': {
        const pts = linearizeQuadratic(pos, cmd.points[0], cmd.points[1], tolerance);
        current.push(...pts);
        pos = cmd.points[1];
        break;
      }
      case 'Z':
        if (current.length > 0 && !pointsEqual(pos, subpathStart)) {
          current.push(subpathStart);
        }
        pos = subpathStart;
        break;
    }
  }

  if (current.length > 0) polylines.push(current);
  return polylines;
}

// ─── Bézier Linearization ───────────────────────────────────────────────────

export function linearizeCubic(p0: Point, p1: Point, p2: Point, p3: Point, tolerance: number): Point[] {
  const points: Point[] = [];
  subdivideCubic(p0, p1, p2, p3, tolerance, points, 0);
  return points;
}

function subdivideCubic(p0: Point, p1: Point, p2: Point, p3: Point, tolerance: number, result: Point[], depth: number): void {
  const ux = 3 * p1.x - 2 * p0.x - p3.x;
  const uy = 3 * p1.y - 2 * p0.y - p3.y;
  const vx = 3 * p2.x - 2 * p3.x - p0.x;
  const vy = 3 * p2.y - 2 * p3.y - p0.y;
  const flatness = Math.max(ux * ux, vx * vx) + Math.max(uy * uy, vy * vy);

  if (flatness <= 16 * tolerance * tolerance || depth > 12) {
    result.push(p3);
    return;
  }

  const m01 = mid(p0, p1);
  const m12 = mid(p1, p2);
  const m23 = mid(p2, p3);
  const m012 = mid(m01, m12);
  const m123 = mid(m12, m23);
  const m0123 = mid(m012, m123);

  subdivideCubic(p0, m01, m012, m0123, tolerance, result, depth + 1);
  subdivideCubic(m0123, m123, m23, p3, tolerance, result, depth + 1);
}

export function linearizeQuadratic(p0: Point, p1: Point, p2: Point, tolerance: number): Point[] {
  const cp1 = { x: p0.x + (2 / 3) * (p1.x - p0.x), y: p0.y + (2 / 3) * (p1.y - p0.y) };
  const cp2 = { x: p2.x + (2 / 3) * (p1.x - p2.x), y: p2.y + (2 / 3) * (p1.y - p2.y) };
  return linearizeCubic(p0, cp1, cp2, p2, tolerance);
}

function mid(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

// ─── Arc Approximation ─────────────────────────────────────────────────────

function approximateArc(
  x1: number, y1: number, rxIn: number, ryIn: number,
  angleDeg: number, largeArc: boolean, sweep: boolean,
  x2: number, y2: number, tolerance: number,
): Point[] {
  if ((x1 === x2 && y1 === y2) || rxIn === 0 || ryIn === 0) return [{ x: x2, y: y2 }];

  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  const phi = (angleDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const dx2 = (x1 - x2) / 2;
  const dy2 = (y1 - y2) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) { const s = Math.sqrt(lambda); rx *= s; ry *= s; }

  const rx2 = rx * rx, ry2 = ry * ry, x1p2 = x1p * x1p, y1p2 = y1p * y1p;
  let sq = (rx2 * ry2 - rx2 * y1p2 - ry2 * x1p2) / (rx2 * y1p2 + ry2 * x1p2);
  if (sq < 0) sq = 0;
  let root = Math.sqrt(sq);
  if (largeArc === sweep) root = -root;

  const cxp = root * (rx * y1p) / ry;
  const cyp = root * -(ry * x1p) / rx;
  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

  const startAngle = Math.atan2((y1p - cyp) / ry, (x1p - cxp) / rx);
  let dTheta = Math.atan2((-y1p - cyp) / ry, (-x1p - cxp) / rx) - startAngle;
  if (sweep && dTheta < 0) dTheta += 2 * Math.PI;
  if (!sweep && dTheta > 0) dTheta -= 2 * Math.PI;

  const maxRadius = Math.max(rx, ry);
  const safeTolerance = Math.max(0.01, Math.abs(tolerance));
  const maxSegmentAngle = Math.min(
    Math.PI / 8,
    2 * Math.acos(Math.max(-1, 1 - safeTolerance / maxRadius)),
  );
  const segments = Math.max(4, Math.ceil(Math.abs(dTheta) / maxSegmentAngle));
  const points: Point[] = [];
  for (let i = 1; i <= segments; i++) {
    const t = startAngle + (i / segments) * dTheta;
    const xr = rx * Math.cos(t);
    const yr = ry * Math.sin(t);
    points.push({ x: cosPhi * xr - sinPhi * yr + cx, y: sinPhi * xr + cosPhi * yr + cy });
  }
  return points;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

export function pointsEqual(a: Point, b: Point, epsilon = 0.001): boolean {
  return Math.abs(a.x - b.x) < epsilon && Math.abs(a.y - b.y) < epsilon;
}

export function distance(a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.sqrt(dx * dx + dy * dy);
}

function isCubicPrev(cmd: string): boolean {
  return cmd === 'C' || cmd === 'c' || cmd === 'S' || cmd === 's';
}

function isQuadPrev(cmd: string): boolean {
  return cmd === 'Q' || cmd === 'q' || cmd === 'T' || cmd === 't';
}
