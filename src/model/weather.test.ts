import { describe, expect, it } from 'vitest';

import { isAtSea, onLocalClock } from './weather';

const lodging = (extra: { deckGroup?: string; shipZone?: string }) => ({
  stays: [{ lodging: { place: { id: null, label: 'Lodging' }, ...extra } }],
});

describe('whether a day is spent aboard', () => {
  it('is when the lodging is a cabin with a deck or a ship zone', () => {
    expect(isAtSea(lodging({ deckGroup: 'Upper' }))).toBe(true);
    expect(isAtSea(lodging({ shipZone: 'Aft' }))).toBe(true);
  });

  it('is not for any other lodging, or none', () => {
    expect(isAtSea(lodging({}))).toBe(false);
    expect(isAtSea({ stays: [] })).toBe(false);
  });
});

// Open-Meteo gives every time in one response on one UTC offset, which it states,
// whatever the offset was on the date asked about.
describe('sun times as the place’s clock read them', () => {
  const response = (sunrise: string, sunset: string) => ({
    utc_offset_seconds: -32_400,
    timezone: 'America/Anchorage',
    daily: { time: [sunrise.slice(0, 10)], sunrise: [sunrise], sunset: [sunset] },
  });

  it('moves a summer time off the winter offset it came on', () => {
    expect(onLocalClock(response('2026-06-26T03:23', '2026-06-26T22:42'))).toMatchObject({
      sunrise: ['2026-06-26T04:23'],
      sunset: ['2026-06-26T23:42'],
    });
  });

  it('leaves a time already on its date’s offset', () => {
    expect(onLocalClock(response('2026-01-15T09:56', '2026-01-15T16:23'))).toMatchObject({
      sunrise: ['2026-01-15T09:56'],
      sunset: ['2026-01-15T16:23'],
    });
  });

  it('carries a late sunset over midnight into the next day', () => {
    expect(onLocalClock(response('2026-07-09T01:10', '2026-07-09T23:30'))).toMatchObject({
      sunset: ['2026-07-10T00:30'],
    });
  });

  it('keeps the times when the response names no zone, and passes over no data', () => {
    const daily = { time: ['2026-06-26'], sunrise: ['2026-06-26T03:23'] };
    expect(onLocalClock({ daily })).toEqual(daily);
    expect(onLocalClock(null)).toBeNull();
  });
});
