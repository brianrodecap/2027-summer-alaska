import { describe, expect, it } from 'vitest';

import { shipStay } from '../test/onboardStays';
import { TEST_TODAY } from '../test/today';
import { arrivingTransitOf, primaryStayOf } from './dayHeader';
import { buildLiveDays, type LiveDays } from './liveDays';
import { buildTripView } from './tripModel';
import type {
  Activity,
  EnrichedStay,
  EnrichedTransit,
  Scenario,
  Stay,
  Transit,
  TripData,
} from './types';

const BEFORE = '2027-07-09';
const DATE = '2027-07-10';
const AFTER = '2027-07-11';

const plan = (_id: string, tone: Scenario['tone'], requires?: string): Scenario => ({
  _id,
  legId: 'leg_t',
  tone,
  label: _id,
  icon: 'cloud',
  images: [],
  ...(requires && { requiresScenarioId: [requires] }),
});

const activity = (_id: string, scenarioId: string): Activity => ({
  _id,
  legId: 'leg_t',
  scenarioId,
  startAt: `${BEFORE}T09:00`,
  durationMinutes: null,
  timeLabel: null,
  date: null,
  text: _id,
  place: null,
  bookingId: null,
  mealType: null,
  diningFormat: null,
  includedIn: null,
  options: null,
  travelers: null,
  images: [],
});

const flight = (
  _id: string,
  scenarioId: string | null,
  from: string,
  departsAt: string,
): Transit => ({
  _id,
  legId: 'leg_t',
  journeyId: null,
  scenarioId,
  mode: 'flight',
  travelers: null,
  from: { id: `p_${from}`, label: from },
  to: { id: 'p_far', label: 'Far' },
  departsAt,
  arrivesAt: `${AFTER}T23:00`,
  routeId: null,
  routeVariant: null,
  bookingId: null,
  images: [],
});

// The day before offers two plans. Only the alternate one boards a cruise (a cabin
// with a port call on AFTER) and leads to a plan on DATE that flies.
const cruise: Stay = {
  _id: 'cruise',
  legId: 'leg_t',
  scenarioId: 'alt',
  checkInAt: `${BEFORE}T16:00`,
  checkOutAt: '2027-07-12T08:00',
  ...shipStay('Cabin', {}, { deckGroup: 'Upper' }),
  bookingId: null,
  portCalls: [
    {
      kind: 'port',
      place: { id: null, label: 'Port' },
      arrivesAt: `${AFTER}T08:00`,
      departsAt: `${AFTER}T17:00`,
    },
  ],
  images: [],
};

const data: TripData = {
  trip: { _id: 'trip_t', name: 'Trip', travelers: [], images: [] },
  legs: [{ _id: 'leg_t', tripId: 'trip_t', name: 'Leg', skeletonAuthority: 'self', images: [] }],
  stays: [cruise],
  transits: [flight('flight', 'fly', 'Gate', `${DATE}T10:00`)],
  activities: [activity('stay_in', 'ideal'), activity('head_out', 'alt')],
  scenarios: [plan('ideal', 'ideal'), plan('alt', 'alternate'), plan('fly', 'ideal', 'alt')],
  notes: [],
  bookings: [],
  travelModeOverrides: [],
  dayTitles: [],
  routes: [],
};

const ALT: [string, string] = ['alt+ideal', 'alt'];

function liveDays(trip: TripData, picks: [string, string][], previous?: LiveDays['cache']) {
  return buildLiveDays(
    buildTripView(trip, TEST_TODAY),
    trip,
    { scenarioPicks: new Map(picks), routeVariantIds: new Map(), mealOptionPicks: new Map() },
    previous,
  );
}

const on = (live: LiveDays, date: string) => live.days.find((d) => d.date === date)!;

describe('a live day’s header reads only the plans picked', () => {
  it('a plan not picked does not name, describe or classify the day', () => {
    const live = liveDays(data, []);
    expect(on(live, DATE)).toMatchObject({ kind: 'stay', location: 'Leg', summary: 'Leg' });
    expect(on(live, AFTER)).toMatchObject({ kind: 'stay', aboard: false, summary: 'Leg' });
  });

  it('the picked plan’s flight, cabin and port call do', () => {
    const live = liveDays(data, [ALT]);
    expect(on(live, DATE)).toMatchObject({ kind: 'flight', location: 'Cabin' });
    expect(on(live, AFTER)).toMatchObject({
      kind: 'port',
      aboard: true,
      location: 'Cabin',
      summary: 'Staying at Cabin',
    });
  });

  it('follows a plan switch on a cached day', () => {
    const aboard = liveDays(data, [ALT]);
    const ashore = liveDays(data, [], aboard.cache);
    expect(on(ashore, AFTER)).toMatchObject({ kind: 'stay', aboard: false, summary: 'Leg' });
  });

  it('names a day with only departures after the earliest one, in any order', () => {
    const trip: TripData = {
      ...data,
      stays: [],
      transits: [
        flight('late', null, 'Late gate', `${DATE}T15:00`),
        flight('early', null, 'Early gate', `${DATE}T07:00`),
      ],
    };
    expect(on(liveDays(trip, []), DATE).location).toBe('Early gate');
  });
});

describe('ties in the day header', () => {
  const stay = (_id: string, checkInAt: string, scenarioId: string | null = null) =>
    ({ _id, checkInAt, checkOutAt: `${AFTER}T11:00`, scenarioId }) as EnrichedStay;
  const both = <T>(items: T[], pick: (list: T[]) => unknown) => [
    pick([...items]),
    pick([...items].reverse()),
  ];

  it('picks the unscoped stay, then the latest check-in, in either list order', () => {
    const unscoped = stay('s_plain', `${DATE}T16:00`);
    const early = stay('s_early', `${DATE}T12:00`, 'c_a');
    const late = stay('s_late', `${DATE}T18:00`, 'c_b');
    for (const picked of both([early, late, unscoped], (l) => primaryStayOf(DATE, l))) {
      expect(picked).toBe(unscoped);
    }
    for (const picked of both([early, late], (l) => primaryStayOf(DATE, l))) {
      expect(picked).toBe(late);
    }
    const twin = stay('s_a', `${DATE}T12:00`);
    const other = stay('s_b', `${DATE}T12:00`);
    for (const picked of both([other, twin], (l) => primaryStayOf(DATE, l))) {
      expect(picked).toBe(twin);
    }
  });

  it('names the arrival that is latest in real time, in either list order', () => {
    const arrival = (_id: string, timeZone: string) =>
      ({ _id, legId: 'leg_t', to: { id: _id, label: _id, timeZone } }) as EnrichedTransit;
    // 10:00 in Anchorage is later than 11:00 in New York.
    const anchorage = arrival('t_akd', 'America/Anchorage');
    const newYork = arrival('t_edt', 'America/New_York');
    const arrivals = new Map([
      ['t_akd', `${DATE}T10:00`],
      ['t_edt', `${DATE}T11:00`],
    ]);
    const frame = { date: DATE, legIds: ['leg_t'] };
    const clock = { at: [], zone: [] };
    for (const picked of both([newYork, anchorage], (l) =>
      arrivingTransitOf(frame, l, arrivals, clock),
    )) {
      expect(picked).toBe(anchorage);
    }
  });
});
