import {describe, expect, it} from 'vite-plus/test';
import {TouchPan} from '@/sketch/TouchPan';

describe('TouchPan', () => {
  it('moves the board with a single finger', () => {
    const pan = new TouchPan();
    pan.down(1, 100, 100);

    expect(pan.move(1, 110, 95)).toEqual({x: 10, y: -5});
    expect(pan.move(1, 110, 95)).toEqual({x: 0, y: 0});
  });

  it('moves the board by the midpoint of two fingers', () => {
    const pan = new TouchPan();
    pan.down(1, 0, 0);
    pan.down(2, 100, 0);

    // Both fingers move 20 px down: the midpoint does too.
    expect(pan.move(1, 0, 20)).toEqual({x: 0, y: 10});
    expect(pan.move(2, 100, 20)).toEqual({x: 0, y: 10});
  });

  it('counts fingers, and ignores moves of a finger that has lifted', () => {
    const pan = new TouchPan();
    pan.down(1, 0, 0);
    pan.down(2, 50, 50);
    expect(pan.fingers).toBe(2);

    pan.up(2);
    expect(pan.has(2)).toBe(false);
    expect(pan.move(2, 80, 80)).toEqual({x: 0, y: 0});

    pan.clear();
    expect(pan.fingers).toBe(0);
  });
});
