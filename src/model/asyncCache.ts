// The shared "cache by key, store the promise" helper, used everywhere a live
// lookup is worth deduping within a page load — weather.ts, placeCoordinates.ts,
// elevation.ts, holidays.ts and directions.ts all share it rather than each
// hand-rolling the same pattern. Caching across visits is idbCache.ts's `persisted`.

// Get-or-compute-and-cache the in-flight/resolved promise for `key` — a
// repeat lookup within one page load never re-fires the underlying fetch. A
// lookup that fails is forgotten once it settles, so the next ask tries again
// (signal comes and goes on a trip) rather than failing for the rest of the
// page; callers ask again only when something new asks, never on a timer.
export function memoizeAsync<K, V>(
  cache: Map<K, Promise<V>>,
  key: K,
  compute: () => Promise<V>,
): Promise<V> {
  const cached = cache.get(key);
  if (cached) return cached;
  const promise = compute();
  cache.set(key, promise);
  promise.catch(() => {
    if (cache.get(key) === promise) cache.delete(key);
  });
  return promise;
}

// Whether a failed lookup never reached its server: fetch rejects with a
// TypeError when there's no connection ("Failed to fetch" in Chrome, "Load
// failed" in Safari, "NetworkError when attempting to fetch resource." in
// Firefox). Worth asking again once the signal is back; an answer the server
// gave (a 404, a quota error) isn't, since it would only come back the same
// and some of these lookups are billed.
export function isOfflineError(err: unknown): boolean {
  return err instanceof TypeError && /fetch|network|load failed/i.test(err.message);
}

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
