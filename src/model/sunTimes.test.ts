import { describe, expect, it } from 'vitest';

import { daySun, sunTimes } from './sunTimes';

const ordinary = sunTimes('2027-07-01T05:36', '2027-07-01T22:42', 61_560);

describe('a place’s sun on a date', () => {
  it('words both times and the daylight length', () => {
    expect(ordinary).toEqual({
      sunrise: '5:36am',
      sunset: '10:42pm',
      sunsetNextDay: false,
      allDaySun: false,
      daylight: '17h 6m daylight',
    });
  });

  it('shows only the daylight length when the sun never sets', () => {
    // How Open-Meteo reports it: midnight to the next midnight.
    expect(sunTimes('2027-06-30T00:00', '2027-07-01T00:00', 86_400)).toEqual({
      sunrise: null,
      sunset: null,
      sunsetNextDay: false,
      allDaySun: true,
      daylight: '24 hr daylight',
    });
  });

  it('does the same when the sun never rises', () => {
    const dark = sunTimes('2027-12-21T00:00', '2027-12-21T00:00', 0);
    expect([dark.sunrise, dark.sunset, dark.daylight]).toEqual([null, null, '0 hr daylight']);
  });

  it('flags a sunset dated the day after its sunrise', () => {
    const late = sunTimes('2027-07-09T02:10', '2027-07-10T01:26', 83_760);
    expect([late.sunset, late.sunsetNextDay]).toEqual(['1:26am', true]);
  });

  it('keeps the times when no daylight length is known', () => {
    const times = sunTimes('2027-07-01T05:36', '2027-07-01T22:42', null);
    expect([times.sunrise, times.daylight]).toEqual(['5:36am', null]);
  });
});

describe('a day’s sun from where it starts and ends', () => {
  const start = sunTimes('2027-07-01T04:00', '2027-07-01T21:00', 61_200);
  const allDay = sunTimes('2027-07-01T00:00', '2027-07-02T00:00', 86_400);

  it('takes sunrise from the start, sunset and daylight from the end', () => {
    expect(daySun(start, ordinary)).toEqual({ ...ordinary, sunrise: '4:00am' });
  });

  it('shows only the daylight length with unbroken sun at both ends', () => {
    expect(daySun(allDay, allDay)).toEqual(allDay);
  });

  const words = (day: ReturnType<typeof daySun>) => [day.sunrise, day.sunset, day.daylight];

  it('says when the sun is up from, when only the end has unbroken sun', () => {
    expect(words(daySun(start, allDay))).toEqual([null, null, 'Sun up from 4:00am']);
  });

  it('says when the sun is up until, when only the start has unbroken sun', () => {
    expect(words(daySun(allDay, ordinary))).toEqual([null, null, 'Sun up until 10:42pm']);
    const late = sunTimes('2027-07-09T02:10', '2027-07-10T01:26', 83_760);
    expect(daySun(allDay, late).daylight).toBe('Sun up until 1:26am (next day)');
  });

  it('records which time those words give, and none for a daylight length', () => {
    expect(daySun(start, allDay).wordsGive).toBe('sunrise');
    expect(daySun(allDay, ordinary).wordsGive).toBe('sunset');
    expect(daySun(allDay, allDay).wordsGive).toBeUndefined();
    expect(daySun(start, ordinary).wordsGive).toBeUndefined();
  });

  it('shows only the daylight length when the day ends in darkness', () => {
    const dark = sunTimes('2027-12-21T00:00', '2027-12-21T00:00', 0);
    expect(words(daySun(start, dark))).toEqual([null, null, '0 hr daylight']);
  });

  it('keeps one side when the other place could not be looked up', () => {
    expect(daySun(start, null).sunrise).toBe('4:00am');
    expect(daySun(null, ordinary).sunset).toBe('10:42pm');
  });
});
