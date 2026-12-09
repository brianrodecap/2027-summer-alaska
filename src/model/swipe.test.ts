import { describe, expect, it } from 'vitest';

import { swipeStep } from './swipe';

const swipe = (dx: number, dy = 0, x = 200) =>
  swipeStep({ x, y: 300 }, { x: x + dx, y: 300 + dy }, 390);

describe('swipeStep', () => {
  it('steps forward on a leftward swipe and back on a rightward one', () => {
    expect(swipe(-100)).toBe(1);
    expect(swipe(100)).toBe(-1);
  });

  it('ignores a short drag', () => {
    expect(swipe(-59)).toBe(0);
    expect(swipe(-60)).toBe(1);
  });

  it('ignores a drag that is not mostly sideways', () => {
    expect(swipe(-100, 51)).toBe(0);
    expect(swipe(-100, -50)).toBe(1);
  });

  it("leaves a drag from either screen edge to the browser's own gestures", () => {
    expect(swipe(100, 0, 23)).toBe(0);
    expect(swipe(-100, 0, 367)).toBe(0);
  });
});
