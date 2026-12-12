// How far a finger travels sideways before it counts as a swipe, in px.
const SWIPE_MIN_PX = 60;
// A touch starting this close to a side belongs to the browser's back and forward
// gestures.
const EDGE_PX = 24;

type Point = { x: number; y: number };

// The day step a one-finger drag asks for: 1 (leftwards, the next day), -1
// (rightwards, the day before) or 0. A drag is a swipe only when it is long and
// mostly sideways, so reading down the day never changes it.
export function swipeStep(from: Point, to: Point, screenWidth: number): -1 | 0 | 1 {
  if (from.x < EDGE_PX || from.x > screenWidth - EDGE_PX) return 0;
  const dx = to.x - from.x;
  if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < 2 * Math.abs(to.y - from.y)) return 0;
  return dx < 0 ? 1 : -1;
}

// How far a row slides left to show its button, in px.
export const REVEAL_PX = 84;

// How far a row is dragged: from where it rests (0 closed, -REVEAL_PX open) by `dx`,
// never past either end.
export const dragOffset = (open: boolean, dx: number): number =>
  Math.max(-REVEAL_PX, Math.min(0, (open ? -REVEAL_PX : 0) + dx));

// Whether a row let go at `offset` stays open: past halfway to the button.
export const snapsOpen = (offset: number): boolean => offset <= -REVEAL_PX / 2;
