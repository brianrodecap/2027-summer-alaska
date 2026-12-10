import { useEffect, useState } from 'react';

import { remToPx } from './dayLayout';
import { watchIntersection } from './intersection';
import { useAppBarHeight } from './useAppBarHeight';

// True while the element is wholly above a line `below` (a rem length) under the
// app bar. The root is stretched far below the window, so "not intersecting" can
// only mean above that line, and a jump straight past the element still reports it.
export function useScrolledAbove(element: Element | null, below = '0rem'): boolean {
  const [above, setAbove] = useState(false);
  const appBar = useAppBarHeight();

  useEffect(() => {
    if (!element) return;
    const line = remToPx(appBar) + remToPx(below);
    const rootMargin = `-${line}px 0px 1000000px 0px`;
    return watchIntersection(element, rootMargin, (isIntersecting) => setAbove(!isIntersecting));
  }, [element, below, appBar]);

  return above;
}
