import { useEffect, useRef, useState } from 'react';

import { isOfflineError } from '../model/asyncCache';

interface KeyedAsyncResult<K, V> {
  key: K | null;
  value: V | null;
  failed: boolean;
  offline: boolean; // failed without reaching the server (isOfflineError)
}

// A stable empty-Map identity, reused (via cast) by callers wherever a
// `useKeyedAsync` result hasn't resolved yet (useSegmentLookup, DayMapSidebar's
// own coordinate lookup) — a fresh Map per render would defeat the very
// reference-stability `value` is meant to give a downstream memo/effect.
export const EMPTY_MAP = new Map() as Map<never, never>;

// A batch lookup that got some of its answers and lost the rest to a missing
// connection: `value` shows what did arrive, and it is asked again like any other
// offline failure.
export class PartlyOffline<V> extends Error {
  value: V;
  constructor(value: V) {
    super('Some lookups never reached their server');
    this.value = value;
  }
}

export interface KeyedAsyncState<V> {
  value: V | null;
  loading: boolean;
  failed: boolean;
}

// Generic "key the last async result by what it was fetched for" hook —
// shared by usePlaceDetails and useDayWeather, both of which look up the
// same key (a place id, or a composite of several place ids + a date) more
// than once across a page session and need to avoid a stale-render flicker
// when `key` changes before the previous fetch has resolved. `value`/
// `loading`/`failed` are derived by comparing the last-resolved `key`
// against the current one at render time, rather than trusting whichever
// fetch happens to resolve last. `fetch` is read through a ref rather than
// listed as a dependency, so a fresh closure every render doesn't retrigger
// the effect — only a real change to `key`/`shouldFetch` does, or a retry.
//
// A lookup that failed for want of a connection (isOfflineError) asks again
// when the device comes back online or the page back into view: on a trip the
// signal comes and goes. Only those events retry, never a timer, and never an
// answer a server gave, so nothing hammers a rate-limited or billed API
// (memoizeAsync forgets the failure so the retry reaches it).
export function useKeyedAsync<K, V>(
  key: K | null,
  shouldFetch: boolean,
  fetch: (key: K) => Promise<V>,
): KeyedAsyncState<V> {
  const [result, setResult] = useState<KeyedAsyncResult<K, V>>({
    key: null,
    value: null,
    failed: false,
    offline: false,
  });
  const retrying = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const fetchRef = useRef(fetch);
  useEffect(() => {
    fetchRef.current = fetch;
  });

  useEffect(() => {
    if (!shouldFetch || key === null) return;
    let cancelled = false;
    fetchRef
      .current(key)
      .then((value) => {
        if (!cancelled) setResult({ key, value, failed: false, offline: false });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const partly = err instanceof PartlyOffline;
        const value = partly ? (err.value as V) : null;
        setResult({ key, value, failed: true, offline: partly || isOfflineError(err) });
      })
      .finally(() => {
        if (!cancelled) retrying.current = false;
      });
    return () => {
      cancelled = true;
    };
  }, [key, shouldFetch, attempt]);

  const loading = shouldFetch && result.key !== key;
  const value = result.key === key ? result.value : null;
  const failed = result.key === key && result.failed;
  const offline = failed && result.offline;

  useEffect(() => {
    if (!offline) return;
    const again = () => {
      // One retry at a time: the next waits for this one's answer.
      if (document.visibilityState !== 'visible' || retrying.current) return;
      retrying.current = true;
      setAttempt((n) => n + 1);
    };
    window.addEventListener('online', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.removeEventListener('online', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, [offline]);

  return { value, loading, failed };
}
