import type {Stroke, StrokePoint} from '@/types/sketch';

/** Points are kept to half a sketch unit, and pressure to 1%, which is finer than the eye can tell on a board. */
const POSITION_STEPS = 2;
const PRESSURE_STEPS = 100;

/**
 * Writes points compactly for storage: each point's rounded x, y and pressure as the difference from the
 * previous point's, all comma-separated. A stroke of a few hundred points comes to a few kilobytes at most.
 */
export function encodePoints(points: readonly StrokePoint[]): string {
  const values: number[] = [];
  let previous: [number, number, number] = [0, 0, 0];

  for (const [x, y, pressure] of points) {
    const current: [number, number, number] = [
      Math.round(x * POSITION_STEPS),
      Math.round(y * POSITION_STEPS),
      Math.round(pressure * PRESSURE_STEPS),
    ];
    values.push(current[0] - previous[0], current[1] - previous[1], current[2] - previous[2]);
    previous = current;
  }

  return values.join(',');
}

/** Reads points written by `encodePoints`. Malformed values give no points, so a broken stroke is simply not drawn. */
export function decodePoints(encoded: string): StrokePoint[] {
  const values = encoded.split(',').map(Number);

  if (encoded === '' || values.length % 3 !== 0 || !values.every(Number.isInteger)) {
    return [];
  }

  const points: StrokePoint[] = [];
  let [x, y, pressure] = [0, 0, 0];

  for (let i = 0; i < values.length; i += 3) {
    x += values[i];
    y += values[i + 1];
    pressure += values[i + 2];
    points.push([x / POSITION_STEPS, y / POSITION_STEPS, pressure / PRESSURE_STEPS]);
  }

  return points;
}

function distanceToSegment(
  [px, py]: readonly number[],
  [ax, ay]: readonly number[],
  [bx, by]: readonly number[],
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));

  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * How far each point strays in Ramer–Douglas–Peucker: the greatest tolerance at which simplifying still keeps it.
 * Where the algorithm splits a line does not depend on the tolerance, only where it stops, so one pass serves
 * every tolerance. A point's own distance is capped by the line it splits, since that line must be split first.
 * The ends are always kept. Ranges are tracked by index on a stack, so long strokes need no copying or recursion.
 */
function pointSignificance(points: readonly StrokePoint[]): number[] {
  const last = points.length - 1;
  const significance: number[] = Array.from({length: points.length}, () => 0);
  significance[0] = Infinity;
  significance[last] = Infinity;
  const ranges: [start: number, end: number, cap: number][] = [[0, last, Infinity]];

  while (ranges.length > 0) {
    const [start, end, cap] = ranges.pop()!;
    let furthest = -1;
    let furthestDistance = 0;

    for (let i = start + 1; i < end; i++) {
      const distance = distanceToSegment(points[i], points[start], points[end]);

      if (distance > furthestDistance) {
        furthest = i;
        furthestDistance = distance;
      }
    }

    if (furthest === -1) {
      continue;
    }

    const split = Math.min(furthestDistance, cap);
    significance[furthest] = split;
    ranges.push([start, furthest, split], [furthest, end, split]);
  }

  return significance;
}

function keepSignificant(
  points: readonly StrokePoint[],
  significance: readonly number[],
  tolerance: number,
): StrokePoint[] {
  return points.filter((_, i) => significance[i] > tolerance);
}

/**
 * Drops points that barely change the line's shape (Ramer–Douglas–Peucker), keeping every point that strays
 * more than `tolerance` sketch units from the simplified line. The ends are always kept.
 */
export function simplifyPoints(points: readonly StrokePoint[], tolerance: number): StrokePoint[] {
  if (points.length <= 2) {
    return [...points];
  }

  return keepSignificant(points, pointSignificance(points), tolerance);
}

/** Whether a point is within `radius` sketch units of the stroke's line, as the eraser needs. */
export function strokeHitsPoint(stroke: Stroke, point: readonly [number, number], radius: number): boolean {
  const {points} = stroke;

  if (points.length === 1) {
    return Math.hypot(point[0] - points[0][0], point[1] - points[0][1]) <= radius;
  }

  for (let i = 1; i < points.length; i++) {
    if (distanceToSegment(point, points[i - 1], points[i]) <= radius) {
      return true;
    }
  }

  return false;
}

/** The lowest point any stroke reaches, so the board can grow to fit a sketch. */
export function sketchBottom(strokes: readonly Stroke[]): number {
  let bottom = 0;

  for (const stroke of strokes) {
    for (const [, y] of stroke.points) {
      bottom = Math.max(bottom, y);
    }
  }

  return bottom;
}

/**
 * Fits a finished stroke within `maxLength` once encoded. A stroke that fits is kept exactly as drawn, since
 * simplifying changes how it looks: `perfect-freehand` draws sparse points differently, and the simplification
 * ignores pressure, which leaves a pen's line lumpy. Only a very long scribble is simplified, more and more
 * until it fits, rather than failing to save.
 */
export function fitPoints(points: readonly StrokePoint[], maxLength: number): StrokePoint[] {
  if (encodePoints(points).length <= maxLength) {
    return [...points];
  }

  if (points.length <= 2) {
    return [...points];
  }

  const significance = pointSignificance(points);
  let tolerance = 0.5;
  let fitted = keepSignificant(points, significance, tolerance);

  while (encodePoints(fitted).length > maxLength && fitted.length > 2) {
    tolerance *= 2;
    fitted = keepSignificant(points, significance, tolerance);
  }

  return fitted;
}
