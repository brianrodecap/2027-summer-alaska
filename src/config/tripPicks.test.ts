import { describe, expect, it } from 'vitest';

import { MemoryStorage } from '../test/memoryStorage';
import { getStoredTripPicks, setStoredTripPicks, type TripPicks } from './tripPicks';

const picks = (): TripPicks => ({
  scenarios: new Map([['group-a', 'plan-b']]),
  routeVariants: new Map([['transit-1', 'variant-2']]),
  mealOptions: new Map([['meal-1', 'option-2']]),
});

describe('tripPicks', () => {
  it('keeps each trip’s plan, route and meal picks', () => {
    const storage = new MemoryStorage();
    setStoredTripPicks('trip', picks(), storage);
    expect(getStoredTripPicks('trip', storage)).toEqual(picks());
  });

  it('keeps trips apart', () => {
    const storage = new MemoryStorage();
    setStoredTripPicks('trip', picks(), storage);
    expect(getStoredTripPicks('other', storage).scenarios.size).toBe(0);
  });

  it('starts empty when nothing or something unreadable is stored', () => {
    expect(getStoredTripPicks('trip', new MemoryStorage()).scenarios.size).toBe(0);
    const corrupt = new MemoryStorage({
      'picks:trip': JSON.stringify({ scenarios: { a: 1 }, routeVariants: {}, mealOptions: {} }),
    });
    expect(getStoredTripPicks('trip', corrupt).scenarios.size).toBe(0);
  });
});
