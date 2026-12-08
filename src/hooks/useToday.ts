import { useSyncExternalStore } from 'react';

import { msUntilNextMidnight, todayDateStr } from '../model/tripModel';

// The one place the UI reads the device's date ("today" on a day or place card is the
// trip's date instead, see tripDateAt). Every reader shares one clock that
// turns over at local midnight, and looks again whenever the page comes back
// into view: a sleeping laptop or a phone with the tab in the background can
// miss the midnight timer.
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function tick() {
  for (const listener of listeners) listener();
  schedule();
}

function schedule() {
  clearTimeout(timer);
  // A second past midnight, so a timer that fires a hair early still lands on the new day.
  timer = setTimeout(tick, msUntilNextMidnight(new Date()) + 1000);
}

function onVisible() {
  if (document.visibilityState === 'visible') tick();
}

function subscribe(listener: () => void) {
  if (!listeners.size) {
    schedule();
    document.addEventListener('visibilitychange', onVisible);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

// Today's date ('YYYY-MM-DD') on this device, re-rendering the caller when it changes.
export function useToday(): string {
  return useSyncExternalStore(subscribe, todayDateStr);
}
