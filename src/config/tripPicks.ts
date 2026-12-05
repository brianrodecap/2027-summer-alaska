import { readJson, safeSetItem } from './safeStorage';

// The reader's tab picks for one trip, kept per device so a reload or a later
// visit opens the same plans, routes and meal options. A pick that no longer
// matches anything is ignored where it is read, which then falls back to its
// default (a plan: the prior day's choice, then the ideal one).
export interface TripPicks {
  scenarios: Map<string, string>; // scenario group key -> picked scenario id
  routeVariants: Map<string, string>; // transitId -> route variant id
  mealOptions: Map<string, string>; // activityId -> chosen meal option id
}

interface StoredPicks {
  scenarios: Record<string, string>;
  routeVariants: Record<string, string>;
  mealOptions: Record<string, string>;
}

const storageKey = (slug: string) => `picks:${slug}`;

const isStringRecord = (value: unknown): value is Record<string, string> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((entry) => typeof entry === 'string');

function isStoredPicks(value: unknown): value is StoredPicks {
  if (typeof value !== 'object' || value === null) return false;
  const { scenarios, routeVariants, mealOptions } = value as Record<string, unknown>;
  return isStringRecord(scenarios) && isStringRecord(routeVariants) && isStringRecord(mealOptions);
}

export function getStoredTripPicks(slug: string, storage?: Storage): TripPicks {
  const stored = readJson(storageKey(slug), isStoredPicks, null, storage);
  return {
    scenarios: new Map(Object.entries(stored?.scenarios ?? {})),
    routeVariants: new Map(Object.entries(stored?.routeVariants ?? {})),
    mealOptions: new Map(Object.entries(stored?.mealOptions ?? {})),
  };
}

export function setStoredTripPicks(slug: string, picks: TripPicks, storage?: Storage): void {
  const stored: StoredPicks = {
    scenarios: Object.fromEntries(picks.scenarios),
    routeVariants: Object.fromEntries(picks.routeVariants),
    mealOptions: Object.fromEntries(picks.mealOptions),
  };
  safeSetItem(storageKey(slug), JSON.stringify(stored), storage);
}
