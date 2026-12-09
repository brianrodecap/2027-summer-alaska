import { describe, expect, it } from 'vitest';

import { neighborDate, selectedDayDate } from './selectedDay';

describe('the day the single-day panel shows', () => {
  const dates = ['2027-06-29', '2027-06-30', '2027-07-01'];

  it('is the URL date when a day is shown for it', () => {
    expect(selectedDayDate(dates, '2027-06-30')).toBe('2027-06-30');
  });

  it('is the first day with no date in the URL', () => {
    expect(selectedDayDate(dates, undefined)).toBe('2027-06-29');
  });

  it('is the first day when the filters hide the URL date', () => {
    expect(selectedDayDate(dates, '2027-08-01')).toBe('2027-06-29');
  });

  it('is nothing when no day is left', () => {
    expect(selectedDayDate([], '2027-06-30')).toBeNull();
  });
});

describe('neighborDate', () => {
  const dates = ['2027-01-01', '2027-01-02', '2027-01-04'];

  it('steps to the next or previous day shown, skipping dates that are not', () => {
    expect(neighborDate(dates, '2027-01-02', 1)).toBe('2027-01-04');
    expect(neighborDate(dates, '2027-01-02', -1)).toBe('2027-01-01');
  });

  it('stops at the first and last days', () => {
    expect(neighborDate(dates, '2027-01-01', -1)).toBeNull();
    expect(neighborDate(dates, '2027-01-04', 1)).toBeNull();
  });

  it('goes nowhere with no day on screen', () => {
    expect(neighborDate(dates, null, 1)).toBeNull();
  });
});
