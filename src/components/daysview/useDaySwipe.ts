import { type TouchEvent, useRef } from 'react';

import { swipeStep } from '../../model/swipe';

// Whether the touch starts on something that uses a sideways drag itself, such as a
// row of photos, between the touched element and the swipe area.
function dragsSideways(target: Element, area: Element): boolean {
  for (let el: Element | null = target; el && el !== area; el = el.parentElement) {
    if (el.matches('input, textarea')) return true;
    if (el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX)) {
      return true;
    }
  }
  return false;
}

// Touch handlers that call `onSwipe` with the day step of a one-finger swipe.
export function useDaySwipe(onSwipe: (step: -1 | 1) => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: TouchEvent) => {
      const target = e.target as Element;
      // A dialog opened from a row is outside the area on the page, though React
      // sends its touches here. A pinch-zoomed page is being panned, not swiped.
      const ours =
        e.touches.length === 1 &&
        e.currentTarget.contains(target) &&
        (window.visualViewport?.scale ?? 1) <= 1 &&
        !dragsSideways(target, e.currentTarget);
      start.current = ours ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    },
    onTouchEnd: (e: TouchEvent) => {
      const from = start.current;
      start.current = null;
      // A drag that left text selected was selecting it.
      if (!from || window.getSelection()?.isCollapsed === false) return;
      const { clientX: x, clientY: y } = e.changedTouches[0];
      const step = swipeStep(from, { x, y }, window.innerWidth);
      if (step) onSwipe(step);
    },
  };
}
