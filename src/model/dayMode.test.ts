import { describe, expect, it } from 'vitest';

import { dayModePath, tripOpeningDate } from './dayMode';

describe('tripOpeningDate', () => {
  const dates = ['2027-06-07', '2027-06-05', '2027-06-06'];

  it('opens on today during the trip', () => {
    expect(tripOpeningDate(dates, '2027-06-06')).toBe('2027-06-06');
  });

  it('opens on day one before the trip starts', () => {
    expect(tripOpeningDate(dates, '2027-01-01')).toBe('2027-06-05');
  });

  it('opens on day one after the trip ends', () => {
    expect(tripOpeningDate(dates, '2027-12-31')).toBe('2027-06-05');
  });

  it('opens on the next day when today has no day of its own', () => {
    expect(tripOpeningDate(['2027-06-05', '2027-06-08'], '2027-06-06')).toBe('2027-06-08');
  });

  it('has nothing to open with no days', () => {
    expect(tripOpeningDate([], '2027-06-06')).toBeNull();
  });
});

describe('dayModePath', () => {
  it('puts Plan at days and Trip at trip', () => {
    expect(dayModePath('ak', 'plan')).toBe('/ak/days');
    expect(dayModePath('ak', 'trip', '2027-06-05')).toBe('/ak/trip/2027-06-05');
  });
});
