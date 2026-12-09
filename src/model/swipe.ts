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
