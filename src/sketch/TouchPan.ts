/** How far the board should scroll, in CSS pixels: positive when the fingers move right or down. */
export interface PanDelta {
  x: number;
  y: number;
}

interface Point {
  x: number;
  y: number;
}

/**
 * Follows the fingers on a board while sketching, so they can scroll it: the midpoint of every finger down
 * moves the board, as a two-finger drag does on a map. Fingers that join or leave mid-gesture move the
 * midpoint without moving the board.
 */
export class TouchPan {
  private readonly points = new Map<number, Point>();

  get fingers(): number {
    return this.points.size;
  }

  has(pointerId: number): boolean {
    return this.points.has(pointerId);
  }

  down(pointerId: number, x: number, y: number): void {
    this.points.set(pointerId, {x, y});
  }

  /** The finger's move, as the movement of the midpoint of all fingers down. */
  move(pointerId: number, x: number, y: number): PanDelta {
    const point = this.points.get(pointerId);

    if (!point) {
      return {x: 0, y: 0};
    }

    const delta = {x: (x - point.x) / this.points.size, y: (y - point.y) / this.points.size};
    point.x = x;
    point.y = y;

    return delta;
  }

  up(pointerId: number): void {
    this.points.delete(pointerId);
  }

  clear(): void {
    this.points.clear();
  }
}
