import { useSyncExternalStore } from 'react';

import { isTodayOn } from '../model/nowLine';
import type { TripClock } from '../model/tripModel';

// The one clock the now-line reads: a ticking minute, shared by every reader, so
// the line moves while a page stays open. Ticks only while someone is subscribed,
// and looks again when the page comes back into view (a sleeping phone misses timers).
const TICK_MS = 30_000;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

function notify() {
  for (const listener of listeners) listener();
}

function onVisible() {
  if (document.visibilityState === 'visible') notify();
}

function subscribe(listener: () => void) {
  if (!listeners.size) {
    timer = setInterval(notify, TICK_MS);
    document.addEventListener('visibilitychange', onVisible);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

// The current minute, in epoch milliseconds, when `date` is today where the trip is;
// null on any other date (or none), so those days never re-render on a tick.
export function useNowOn(date: string | undefined, clock: TripClock | undefined): number | null {
  return useSyncExternalStore(subscribe, () => {
    const now = Date.now();
    return date && clock && isTodayOn(date, now, clock) ? Math.floor(now / 60_000) * 60_000 : null;
  });
}

// Whether the clock has passed a moment, on whatever date is shown; re-renders only
// when the answer changes.
export function useHasPassed(passedAt: (now: number) => boolean): boolean {
  return useSyncExternalStore(subscribe, () => passedAt(Date.now()));
}
