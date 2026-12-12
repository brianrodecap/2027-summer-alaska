import { describe, expect, it } from 'vitest';

import { fakeClock } from '../test/fakeClock';
import { TEST_TODAY } from '../test/today';
import { buildLiveDays } from './liveDays';
import { isTodayOn, nowLine } from './nowLine';
import { activityNodeKey, buildTripView, instantOf, timeLabelWindowEnd } from './tripModel';
import type { Activity, Day, Place, TripData } from './types';

const ANCHORAGE: Place = { id: 'p_anc', label: 'Anchorage', timeZone: 'America/Anchorage' };

function trip(): TripData {
  return {
    trip: { _id: 'trip_t', name: 'Trip', travelers: [], images: [] },
    legs: [{ _id: 'leg_t', tripId: 'trip_t', name: 'Leg', skeletonAuthority: 'self', images: [] }],
    stays: [],
    transits: [],
    activities: [],
    scenarios: [],
    notes: [],
    bookings: [],
    travelModeOverrides: [],
    dayTitles: [],
    routes: [],
  };
}

function activity(id: string, over: Partial<Activity>): Activity {
  return {
    _id: id,
    legId: 'leg_t',
    scenarioId: null,
    startAt: null,
    durationMinutes: null,
    timeLabel: null,
    date: null,
    text: id,
    place: ANCHORAGE,
    bookingId: null,
    mealType: null,
    diningFormat: null,
    includedIn: null,
    options: null,
    travelers: null,
    images: [],
    ...over,
  };
}

const DATE = '2027-07-01';

function dayWith(...activities: Activity[]): Day {
  return dayOf(trip(), ...activities);
}

function dayOf(data: TripData, ...activities: Activity[]): Day {
  data.activities.push(...activities);
  const view = buildTripView(data, TEST_TODAY);
  const { days } = buildLiveDays(view, data, {
    scenarioPicks: new Map(),
    routeVariantIds: new Map(),
    mealOptionPicks: new Map(),
  });
  return days.find((d) => d.date === DATE)!;
}

// The wall clock in Anchorage as an epoch instant, held on a fake clock.
function clockAt(wall: string) {
  return fakeClock(instantOf(`${DATE}T${wall}`, 'America/Anchorage')!);
}

const id = (activityId: string) => activityNodeKey(activityId);

describe('the now-line', () => {
  const day = () =>
    dayWith(
      activity('a_breakfast', { startAt: `${DATE}T08:00`, durationMinutes: 60 }),
      activity('a_dinner', { startAt: `${DATE}T18:30`, durationMinutes: 60 }),
    );

  it('sits above the first row before the day starts', () => {
    const d = day();
    expect(nowLine(d.rows, DATE, clockAt('06:00').now(), d.clock)).toMatchObject({
      beforeId: id('a_breakfast'),
      label: 'Now',
    });
  });

  it('names when a row in progress ends', () => {
    const d = day();
    expect(nowLine(d.rows, DATE, clockAt('08:20').now(), d.clock)).toMatchObject({
      beforeId: id('a_breakfast'),
      label: 'Now · until 9:00am',
    });
  });

  it('moves past a row when it ends and waits for the next', () => {
    const d = day();
    const clock = clockAt('08:59');
    expect(nowLine(d.rows, DATE, clock.now(), d.clock)?.beforeId).toBe(id('a_breakfast'));
    clock.advance(60_000);
    expect(nowLine(d.rows, DATE, clock.now(), d.clock)).toMatchObject({
      beforeId: id('a_dinner'),
      label: 'Now',
    });
  });

  it('goes after the last row once everything has ended', () => {
    const d = day();
    expect(nowLine(d.rows, DATE, clockAt('21:00').now(), d.clock)).toMatchObject({
      beforeId: null,
      label: 'Now',
    });
  });

  it('measures a row by its own zone, not the reader’s', () => {
    // 08:00 Anchorage is 16:00 UTC; the reader's zone must not move the line.
    const d = day();
    const instant = Date.UTC(2027, 6, 1, 17, 0); // 09:00 in Anchorage (AKDT, UTC-8)
    expect(nowLine(d.rows, DATE, instant, d.clock)?.beforeId).toBe(id('a_dinner'));
    expect(nowLine(d.rows, DATE, instant - 1, d.clock)?.beforeId).toBe(id('a_breakfast'));
  });

  it('is null for a day with no row to measure', () => {
    const d = dayWith(activity('a_all', { date: DATE, timeLabel: 'All day' }));
    expect(nowLine(d.rows, DATE, clockAt('12:00').now(), d.clock)).toBeNull();
  });
});

describe('part-of-day and all-day rows', () => {
  const day = () =>
    dayWith(
      activity('a_all', { date: DATE, timeLabel: 'All day' }),
      activity('a_walk', { startAt: `${DATE}T10:00`, durationMinutes: 30 }),
      activity('a_pm1', { date: DATE, timeLabel: 'Afternoon' }),
      activity('a_pm2', { date: DATE, timeLabel: 'Afternoon', text: 'Second afternoon plan' }),
      activity('a_eve', { date: DATE, timeLabel: 'Evening' }),
    );

  it('ignores an all-day row however late it is', () => {
    const d = day();
    expect(nowLine(d.rows, DATE, clockAt('09:00').now(), d.clock)?.beforeId).toBe(id('a_walk'));
  });

  it('keeps the line above the first row of an afternoon run until the window ends', () => {
    const d = day();
    expect(nowLine(d.rows, DATE, clockAt('15:10').now(), d.clock)).toMatchObject({
      beforeId: id('a_pm1'),
      label: 'Now · afternoon',
    });
    // Afternoon runs to Sunset (19:00): at 19:00 both afternoon rows have ended.
    expect(nowLine(d.rows, DATE, clockAt('19:00').now(), d.clock)?.beforeId).toBe(id('a_eve'));
  });

  it('says plain Now before a part of the day begins', () => {
    const d = day();
    expect(nowLine(d.rows, DATE, clockAt('11:00').now(), d.clock)).toMatchObject({
      beforeId: id('a_pm1'),
      label: 'Now',
    });
  });

  it('lets the last part of the day run to midnight', () => {
    const d = day();
    // Evening runs to Night (22:00).
    expect(nowLine(d.rows, DATE, clockAt('21:30').now(), d.clock)?.beforeId).toBe(id('a_eve'));
    expect(nowLine(d.rows, DATE, clockAt('22:00').now(), d.clock)?.beforeId).toBeNull();
  });
});

describe('part-of-day windows', () => {
  it('runs each label to the next one’s anchor', () => {
    expect(timeLabelWindowEnd('Morning')).toBe('12:00');
    expect(timeLabelWindowEnd('Afternoon')).toBe('19:00');
  });

  it('has no end for the last label, no window for All day or an unknown label', () => {
    expect(timeLabelWindowEnd('Midnight')).toBeNull();
    expect(timeLabelWindowEnd('All day')).toBeNull();
    expect(timeLabelWindowEnd('Teatime')).toBeNull();
  });
});

describe('which rows are finished', () => {
  const day = () =>
    dayWith(
      activity('a_breakfast', { startAt: `${DATE}T08:00`, durationMinutes: 60 }),
      activity('a_dinner', { startAt: `${DATE}T18:30`, durationMinutes: 60 }),
    );

  it('is exactly the rows above the line', () => {
    const d = day();
    const finishedAt = (wall: string) => [
      ...nowLine(d.rows, DATE, clockAt(wall).now(), d.clock)!.finished,
    ];
    expect(finishedAt('06:00')).toEqual([]);
    expect(finishedAt('08:30')).toEqual([]); // inside breakfast: it has not ended
    expect(finishedAt('12:00')).toEqual([id('a_breakfast')]);
    expect(finishedAt('21:00')).toEqual([id('a_breakfast'), id('a_dinner')]);
  });
});

describe('finished rows among part-of-day and all-day rows', () => {
  const day = () =>
    dayWith(
      activity('a_all', { date: DATE, timeLabel: 'All day' }),
      activity('a_walk', { startAt: `${DATE}T10:00`, durationMinutes: 30 }),
      activity('a_pm', { date: DATE, timeLabel: 'Afternoon' }),
    );

  it('fades by position: an all-day row above the line fades, one the line has not passed does not', () => {
    const d = day();
    const at = (wall: string) => nowLine(d.rows, DATE, clockAt(wall).now(), d.clock)!;
    expect([...at('09:00').finished]).toEqual([id('a_all')]);
    expect([...at('12:00').finished]).toEqual([id('a_all'), id('a_walk')]);
    expect([...at('20:00').finished]).toEqual([id('a_all'), id('a_walk'), id('a_pm')]);
  });
});

describe('a check-out, listed first whatever its time', () => {
  const day = () => {
    const data = trip();
    data.stays.push({
      _id: 'stay_t',
      legId: 'leg_t',
      scenarioId: null,
      checkInAt: '2027-06-30T15:00',
      checkOutAt: `${DATE}T11:00`,
      bookingId: null,
      images: [],
      lodging: { place: ANCHORAGE },
    } as unknown as TripData['stays'][number]);
    return dayOf(
      data,
      activity('a_breakfast', { startAt: `${DATE}T06:15`, durationMinutes: 15 }),
      activity('a_walk', { startAt: `${DATE}T09:30`, durationMinutes: 30 }),
    );
  };

  it('holds the line while nothing below it has ended', () => {
    const d = day();
    const line = nowLine(d.rows, DATE, clockAt('06:00').now(), d.clock)!;
    expect(line.beforeId).toContain('stay_t');
    expect([...line.finished]).toEqual([]);
  });

  it('is passed over, and fades, once a row below it has ended', () => {
    const d = day();
    const line = nowLine(d.rows, DATE, clockAt('09:00').now(), d.clock)!;
    expect(line.beforeId).toBe(id('a_walk'));
    expect([...line.finished]).toEqual([expect.stringContaining('stay_t'), id('a_breakfast')]);
  });
});

describe('which day is today', () => {
  const clock = { at: ['2027-07-01T00:00'], zone: ['America/Anchorage'] };
  // Anchorage is UTC-8 in July.
  const utc = (day: number, hour: number) => Date.UTC(2027, 6, day, hour);

  it('runs midnight to midnight where the trip is, not where the reader is', () => {
    expect(isTodayOn(DATE, utc(1, 8) - 1, clock)).toBe(false);
    expect(isTodayOn(DATE, utc(1, 8), clock)).toBe(true);
    expect(isTodayOn(DATE, utc(2, 8) - 1, clock)).toBe(true);
    expect(isTodayOn(DATE, utc(2, 8), clock)).toBe(false);
  });

  it('reads both plan groups of a box, in time order', () => {
    const scenario = (scenarioId: string, groupKey: string) => ({
      _id: scenarioId,
      legId: 'leg_t',
      groupKey,
      label: scenarioId,
      tone: 'ideal' as const,
      icon: 'flight',
      images: [],
    });
    const data = trip();
    // The second group waits on the first, so both are open on the same date.
    data.scenarios.push(scenario('c_a', 'a'), {
      ...scenario('c_b', 'b'),
      requiresScenarioId: ['c_a'],
    });
    const d = dayOf(
      data,
      activity('a_late', { startAt: `${DATE}T14:00`, durationMinutes: 60, scenarioId: 'c_a' }),
      activity('a_early', { startAt: `${DATE}T09:00`, durationMinutes: 60, scenarioId: 'c_b' }),
    );
    const line = nowLine(d.rows, DATE, clockAt('12:00').now(), d.clock);
    expect(line?.beforeId).toBe(id('a_late'));
    expect(line?.finished.has(id('a_early'))).toBe(true);
  });
});
