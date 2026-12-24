// Shared low-level Open-Meteo request plumbing — queueing/pacing, 429
// retry, and quota-cooldown — used by every Open-Meteo-family call this site
// makes (weather.ts's forecast/archive/air-quality/marine hosts, elevation.ts's
// own forecast-shaped call for a place's ground elevation), so all of them
// share one request queue and one quota-cooldown state rather than each
// pacing itself independently and, between them, still exceeding Open-Meteo's
// per-IP limits.
import { isOfflineError } from './asyncCache';
import type { ClientOptions } from './clientOptions';

// Open-Meteo's free tier rate-limits bursts of concurrent requests — an
// unvirtualized day list can easily resolve several dozen distinct places at
// once (every Stay/Transit endpoint, and any place with weather/elevation
// toggled on), which trips a 429 on its
// own well before that many places finish. Every call funnels through this
// queue — one request in flight at a time, each spaced at least
// MIN_DISPATCH_INTERVAL_MS after the previous one *started* — with a backoff
// retry on 429 as a fallback, rather than each caller firing its own fetch
// the moment it renders. Concurrency alone (running N at once) still lets a
// burst of N hit the API in the same instant; the spacing is what actually
// paces the request *rate*, which is what Open-Meteo enforces.
const MAX_CONCURRENT_OPEN_METEO_REQUESTS = 1;
const MIN_DISPATCH_INTERVAL_MS = 300;

// A 429 from Open-Meteo means one of three different things, and only two of
// them are worth a cooldown. A *minutely* burst limit is exactly what the
// queue above already exists to ride out — a short backoff and another
// attempt is likely to succeed within the same minute. An *hourly*/*daily*
// quota is a wall that doesn't move no matter how many times it's asked;
// retrying just spends the backoff budget hammering an API that's already
// refusing everyone, and — worse — every other viewport-triggered place
// lookup hits the same wall independently and repeats the whole retry
// ladder on its own.
//
// Confirmed against Open-Meteo's own server source (it's open source —
// Sources/App/Helper/Vapor/RateLimiter.swift): all three counters are reset
// by a callback that fires once a minute, clearing the minutely counter
// every time, the hourly counter when the wall-clock UTC time is within the
// first minute of an hour, and the daily counter within the first minute of
// UTC midnight. So these are fixed wall-clock windows, not rolling ones —
// cooldownForReason below waits for the real boundary (plus up to a minute
// of slack for that callback's own cadence) rather than guessing a flat
// duration. A minutely-only reason returns null so the retry loop below
// handles it — its own backoff comfortably clears 60s well before that
// ladder's 9 attempts run out.
function cooldownForReason(reason: string, now: number): number | null {
  const HOUR_MS = 60 * 60 * 1000;
  const DAY_MS = 24 * HOUR_MS;
  const SLACK_MS = 60 * 1000;
  if (/^Daily API request limit exceeded/i.test(reason)) {
    return DAY_MS - (now % DAY_MS) + SLACK_MS;
  }
  if (/^Hourly API request limit exceeded/i.test(reason)) {
    return HOUR_MS - (now % HOUR_MS) + SLACK_MS;
  }
  return null;
}

// What the client waits and fetches with: the browser's by default; tests pass
// their own.
export interface OpenMeteoEnv {
  fetch: NonNullable<ClientOptions['fetch']>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

// What the client throws when there is no answer to be had for now: a spent quota, a
// refused request, or an error that outlasted the retries. Thrown, so that no
// caller's cache keeps the gap.
export class NoAnswer extends Error {
  constructor() {
    super('Open-Meteo gave no answer');
  }
}

// How long nothing more is sent after a request is given up on, so that repeat asks
// don't hold the queue through the same backoff: to the whole host when it was the
// server failing, and to that one URL when the request itself was refused.
// Kept short, since what went unanswered stays blank until it is asked again.
const GIVE_UP_HOLD_MS = 60 * 1000;
// A rate limit clears within a minute, so it is worth a long ladder; a server error
// holds up every other lookup, so only a few tries.
const RATE_LIMIT_RETRIES = 9;
const SERVER_ERROR_RETRIES = 3;

const hostOf = (url: string) => new URL(url).host;

// One queue and one quota-cooldown state per client; the app shares the one
// below.
export function createOpenMeteoClient(env: OpenMeteoEnv) {
  let activeOpenMeteoRequests = 0;
  let lastDispatchAt = 0;
  const openMeteoQueue: (() => void)[] = [];

  function runQueued<T>(task: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const run = () => {
        const now = env.now();
        const wait = Math.max(0, lastDispatchAt + MIN_DISPATCH_INTERVAL_MS - now);
        lastDispatchAt = now + wait;
        activeOpenMeteoRequests++;
        env
          .sleep(wait)
          .then(task)
          .then(resolve, reject)
          .finally(() => {
            activeOpenMeteoRequests--;
            openMeteoQueue.shift()?.();
          });
      };
      if (activeOpenMeteoRequests < MAX_CONCURRENT_OPEN_METEO_REQUESTS) run();
      else openMeteoQueue.push(run);
    });
  }

  let quotaBlockedUntil = 0;
  // By host or by URL (see GIVE_UP_HOLD_MS).
  const givenUpUntil = new Map<string, number>();

  const giveUp = (key: string): never => {
    givenUpUntil.set(key, env.now() + GIVE_UP_HOLD_MS);
    throw new NoAnswer();
  };

  const isHeld = (url: string) =>
    env.now() <
    Math.max(quotaBlockedUntil, givenUpUntil.get(url) ?? 0, givenUpUntil.get(hostOf(url)) ?? 0);

  // Raw-JSON fetch/retry/cooldown, shared by every Open-Meteo-family host
  // (forecast/archive, air-quality, marine) — each has its own rate limit, but
  // they all speak the same "429, or a JSON body with an `error`/`reason`"
  // shape (a failing server may send neither), so one retry ladder and one quota-cooldown check covers all of them.
  async function fetchOpenMeteoJsonWithRetry(url: string, attempt = 0): Promise<unknown> {
    const res = await env.fetch(url);
    const json = await res.json().catch((err: unknown) => {
      // The signal can drop mid-body; that is asked again when it returns.
      if (isOfflineError(err)) throw err;
      return null;
    });
    // A refused request (a date out of range, say) would only be refused again.
    if (res.status >= 400 && res.status < 500 && res.status !== 429) giveUp(url);
    const failing = res.status === 429 || res.status >= 500;
    if (failing || (json as { error?: boolean } | null)?.error) {
      const now = env.now();
      const cooldown = cooldownForReason((json as { reason?: string } | null)?.reason ?? '', now);
      if (cooldown !== null) {
        quotaBlockedUntil = now + cooldown;
        throw new NoAnswer();
      }
      const retries = res.status >= 500 ? SERVER_ERROR_RETRIES : RATE_LIMIT_RETRIES;
      if (attempt < retries) {
        await env.sleep(Math.min(1000 * 2 ** attempt, 20_000));
        return fetchOpenMeteoJsonWithRetry(url, attempt + 1);
      }
      giveUp(hostOf(url));
    }
    // An unreadable body (a sign-in page on ship Wi-Fi, say) is no answer either.
    if (!res.ok || json === null) throw new NoAnswer();
    return json;
  }

  function fetchOpenMeteoJson(url: string): Promise<unknown> {
    if (isHeld(url)) return Promise.reject(new NoAnswer());
    // Looked at again when its turn comes: a request ahead of it may have set a hold.
    return runQueued(async () => {
      if (isHeld(url)) throw new NoAnswer();
      return fetchOpenMeteoJsonWithRetry(url);
    });
  }

  return { fetchOpenMeteoJson };
}

export const { fetchOpenMeteoJson } = createOpenMeteoClient({
  fetch: (...args) => globalThis.fetch(...args),
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});
