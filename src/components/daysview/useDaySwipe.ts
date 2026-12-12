import { useTheme } from '@mui/material/styles';
import { type TouchEvent, useLayoutEffect, useRef } from 'react';

import { swipeStep } from '../../model/swipe';
import { neighborDate } from './selectedDay';

// Whether the touch starts on something that uses a sideways drag itself, such as a
// row of photos or a row swiped for its own button, between the touched element and the swipe area.
function dragsSideways(target: Element, area: Element): boolean {
  for (let el: Element | null = target; el && el !== area; el = el.parentElement) {
    if (el.matches('input, textarea, [data-no-day-swipe]')) return true;
    if (el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX)) {
      return true;
    }
  }
  return false;
}

// A one-finger swipe on the area opens the day before or after the one shown, which
// slides in from the side swiped toward. Returns the area's ref and touch handlers.
export function useDaySwipe(
  dates: string[],
  shownDate: string | null,
  openDay: (date: string) => void,
) {
  const area = useRef<HTMLDivElement>(null);
  const { transitions } = useTheme();
  // The swiped-to day, until it is on screen to slide in.
  const incoming = useRef<{ date: string; step: -1 | 1 } | null>(null);
  useLayoutEffect(() => {
    const slide = incoming.current;
    incoming.current = null;
    if (slide?.date !== shownDate) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    area.current?.animate(
      [{ transform: `translateX(${slide.step * 100}%)` }, { transform: 'none' }],
      { duration: transitions.duration.enteringScreen, easing: transitions.easing.easeOut },
    );
  }, [shownDate, transitions]);

  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    ref: area,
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
      if (!step) return;
      const date = neighborDate(dates, shownDate, step);
      if (!date) return;
      incoming.current = { date, step };
      openDay(date);
    },
  };
}
