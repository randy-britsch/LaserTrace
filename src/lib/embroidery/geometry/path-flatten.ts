import { closeRing, type Point } from './polygon';
import { flattenPath } from '@/lib/processing/svg-path';

export interface FlattenedPath {
  rings: Point[][];
  warnings: string[];
}

export interface FlattenPathOptions {
  curveToleranceMm?: number;
  maxCurveSegments?: number;
}

const DEFAULT_CURVE_TOLERANCE_MM = 0.5;
const DEFAULT_MAX_CURVE_SEGMENTS = 48;

export function flattenSvgPathData(
  pathData: string,
  options: FlattenPathOptions = {},
): FlattenedPath {
  const warnings: string[] = [];
  const rings: Point[][] = [];

  if (!pathData.trim()) {
    return { rings, warnings };
  }

  if (/[ASTast]/.test(pathData)) {
    const tolerance = Math.max(0.01, options.curveToleranceMm ?? DEFAULT_CURVE_TOLERANCE_MM);
    const standardRings = flattenPath(pathData, tolerance)
      .map((points) => closeRing(points))
      .filter((ring) => ring.length >= 4);
    return { rings: standardRings, warnings };
  }

  const tolerance = Math.max(0.01, options.curveToleranceMm ?? DEFAULT_CURVE_TOLERANCE_MM);
  const maxCurveSegments = Math.max(4, options.maxCurveSegments ?? DEFAULT_MAX_CURVE_SEGMENTS);
  const tokens = tokenizePath(pathData);

  let i = 0;
  let command = '';

  let currentX = 0;
  let currentY = 0;
  let subpathStartX = 0;
  let subpathStartY = 0;

  let currentRing: Point[] = [];

  const pushPoint = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const next = { x, y };
    const last = currentRing[currentRing.length - 1];
    if (!last || Math.abs(last.x - x) > 1e-9 || Math.abs(last.y - y) > 1e-9) {
      currentRing.push(next);
    }
    currentX = x;
    currentY = y;
  };

  const finalizeRing = (forceClose: boolean) => {
    if (currentRing.length === 0) return;
    const ring = forceClose ? closeRing(currentRing) : currentRing.slice();
    if (ring.length >= 4) {
      rings.push(ring);
    } else if (ring.length > 0) {
      warnings.push('Discarded degenerate ring with fewer than 3 unique points.');
    }
    currentRing = [];
  };

  while (i < tokens.length) {
    const token = tokens[i];

    if (isCommand(token)) {
      command = token;
      i += 1;
    } else if (!command) {
      warnings.push(`Ignored numeric token "${token}" before first command.`);
      i += 1;
      continue;
    }

    const relative = command === command.toLowerCase();
    const cmd = command.toUpperCase();

    if (cmd === 'M') {
      const x = readNumber(tokens, i);
      const y = readNumber(tokens, i + 1);
      if (!x.ok || !y.ok) {
        warnings.push('Incomplete M command was ignored.');
        break;
      }
      i += 2;

      finalizeRing(false);

      const nx = relative ? currentX + x.value : x.value;
      const ny = relative ? currentY + y.value : y.value;
      currentRing = [];
      pushPoint(nx, ny);
      subpathStartX = nx;
      subpathStartY = ny;

      command = relative ? 'l' : 'L';
      continue;
    }

    if (cmd === 'L') {
      const x = readNumber(tokens, i);
      const y = readNumber(tokens, i + 1);
      if (!x.ok || !y.ok) {
        warnings.push('Incomplete L command was ignored.');
        i += 1;
        continue;
      }
      i += 2;
      const nx = relative ? currentX + x.value : x.value;
      const ny = relative ? currentY + y.value : y.value;
      pushPoint(nx, ny);
      continue;
    }

    if (cmd === 'H') {
      const x = readNumber(tokens, i);
      if (!x.ok) {
        warnings.push('Incomplete H command was ignored.');
        i += 1;
        continue;
      }
      i += 1;
      const nx = relative ? currentX + x.value : x.value;
      pushPoint(nx, currentY);
      continue;
    }

    if (cmd === 'V') {
      const y = readNumber(tokens, i);
      if (!y.ok) {
        warnings.push('Incomplete V command was ignored.');
        i += 1;
        continue;
      }
      i += 1;
      const ny = relative ? currentY + y.value : y.value;
      pushPoint(currentX, ny);
      continue;
    }

    if (cmd === 'Q') {
      const x1 = readNumber(tokens, i);
      const y1 = readNumber(tokens, i + 1);
      const x = readNumber(tokens, i + 2);
      const y = readNumber(tokens, i + 3);
      if (!x1.ok || !y1.ok || !x.ok || !y.ok) {
        warnings.push('Incomplete Q command was ignored.');
        i += 1;
        continue;
      }
      i += 4;

      const p0 = { x: currentX, y: currentY };
      const p1 = {
        x: relative ? currentX + x1.value : x1.value,
        y: relative ? currentY + y1.value : y1.value,
      };
      const p2 = {
        x: relative ? currentX + x.value : x.value,
        y: relative ? currentY + y.value : y.value,
      };

      const segments = estimateCurveSegments([p0, p1, p2], tolerance, maxCurveSegments);
      for (let s = 1; s <= segments; s++) {
        const t = s / segments;
        const q = evalQuadratic(p0, p1, p2, t);
        pushPoint(q.x, q.y);
      }
      continue;
    }

    if (cmd === 'C') {
      const x1 = readNumber(tokens, i);
      const y1 = readNumber(tokens, i + 1);
      const x2 = readNumber(tokens, i + 2);
      const y2 = readNumber(tokens, i + 3);
      const x = readNumber(tokens, i + 4);
      const y = readNumber(tokens, i + 5);
      if (!x1.ok || !y1.ok || !x2.ok || !y2.ok || !x.ok || !y.ok) {
        warnings.push('Incomplete C command was ignored.');
        i += 1;
        continue;
      }
      i += 6;

      const p0 = { x: currentX, y: currentY };
      const p1 = {
        x: relative ? currentX + x1.value : x1.value,
        y: relative ? currentY + y1.value : y1.value,
      };
      const p2 = {
        x: relative ? currentX + x2.value : x2.value,
        y: relative ? currentY + y2.value : y2.value,
      };
      const p3 = {
        x: relative ? currentX + x.value : x.value,
        y: relative ? currentY + y.value : y.value,
      };

      const segments = estimateCurveSegments([p0, p1, p2, p3], tolerance, maxCurveSegments);
      for (let s = 1; s <= segments; s++) {
        const t = s / segments;
        const c = evalCubic(p0, p1, p2, p3, t);
        pushPoint(c.x, c.y);
      }
      continue;
    }

    if (cmd === 'Z') {
      i += 0;
      pushPoint(subpathStartX, subpathStartY);
      finalizeRing(true);
      i += 0;
      command = '';
      continue;
    }

    if ('AST'.includes(cmd)) {
      warnings.push(`Unsupported path command ${command} encountered and skipped.`);
    } else {
      warnings.push(`Unknown path command ${command} encountered and skipped.`);
    }

    if (i < tokens.length && !isCommand(tokens[i])) {
      i += 1;
    }
  }

  finalizeRing(false);

  return {
    rings,
    warnings: dedupeWarnings(warnings),
  };
}

function tokenizePath(pathData: string): string[] {
  return pathData.match(/[a-zA-Z]|[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?/g) ?? [];
}

function isCommand(token: string): boolean {
  return token.length === 1 && /[a-zA-Z]/.test(token);
}

function readNumber(tokens: string[], index: number): { ok: true; value: number } | { ok: false } {
  if (index >= tokens.length) return { ok: false };
  const token = tokens[index];
  if (isCommand(token)) return { ok: false };
  const value = Number(token);
  if (!Number.isFinite(value)) return { ok: false };
  return { ok: true, value };
}

function estimateCurveSegments(points: Point[], tolerance: number, maxSegments: number): number {
  let chord = 0;
  for (let i = 1; i < points.length; i++) {
    chord += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  const byTolerance = Math.ceil(chord / Math.max(0.01, tolerance));
  return Math.max(2, Math.min(maxSegments, byTolerance));
}

function evalQuadratic(p0: Point, p1: Point, p2: Point, t: number): Point {
  const mt = 1 - t;
  return {
    x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
    y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
  };
}

function evalCubic(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const mt = 1 - t;
  return {
    x:
      mt * mt * mt * p0.x
      + 3 * mt * mt * t * p1.x
      + 3 * mt * t * t * p2.x
      + t * t * t * p3.x,
    y:
      mt * mt * mt * p0.y
      + 3 * mt * mt * t * p1.y
      + 3 * mt * t * t * p2.y
      + t * t * t * p3.y,
  };
}

function dedupeWarnings(warnings: string[]): string[] {
  return [...new Set(warnings.map((warning) => warning.trim()).filter(Boolean))];
}
