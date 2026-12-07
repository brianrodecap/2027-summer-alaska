import { describe, expect, it } from 'vitest';

import { shipStay } from '../test/onboardStays';
import { TEST_TODAY } from '../test/today';
import { buildFilterGroups, dayHasVisibleContent, filterRows, rowMatches } from './filters';
import { buildLiveDays } from './liveDays';
import { buildTripView } from './tripModel';
import type { Activity, Stay, Transit, TripData } from './types';

// Synthetic fixtures only — never the real public/data/*.json content, which is
// the site's live, actively-edited itinerary rather than a fixed test fixture.

const activity = (id: string, legId: string, startAt: string, extra: Partial<Activity> = {}) =>
  ({
    _id: id,
    legId,
    scenarioId: null,
    startAt,
    durationMinutes: null,
    timeLabel: null,
    date: null,
    text: id,
    place: null,
    bookingId: null,
    mealType: null,
    diningFormat: null,
    includedIn: null,
    options: null,
    travelers: null,
    images: [],
    ...extra,
  }) satisfies Activity;

// Two legs — a road leg then a cruise leg — each with a day of its own.
function twoLegTrip(): TripData {
  return {
    trip: { _id: 'trip_test', name: 'Test Trip', travelers: [], images: [] },
    legs: [
      {
        _id: 'leg_parks',
        tripId: 'trip_test',
        name: 'Parks',
        skeletonAuthority: 'self',
        images: [],
      },
      {
        _id: 'leg_cruise',
        tripId: 'trip_test',
        name: 'Cruise',
        skeletonAuthority: 'self',
        images: [],
      },
    ],
    stays: [],
    transits: [],
    activities: [
      activity('park_hike', 'leg_parks', '2027-06-01T09:00', {
        bookingId: 'booking_hike',
        place: { id: 'p_hike', label: 'Trailhead' },
      }),
      activity('park_lunch', 'leg_parks', '2027-06-01T12:00'),
      activity('cruise_show', 'leg_cruise', '2027-06-10T20:00'),
    ],
    scenarios: [],
    notes: [],
    bookings: [
      { _id: 'booking_hike', status: 'planning', pricing: null, confirmationNumber: null },
    ],
    travelModeOverrides: [],
    dayTitles: [],
    routes: [],
  };
}

describe('filters', () => {
  const data = twoLegTrip();
  const view = buildTripView(data, TEST_TODAY);
  const { days } = buildLiveDays(view, data, {
    scenarioPicks: new Map(),
    routeVariantIds: new Map(),
    mealOptionPicks: new Map(),
  });

  it('builds a Booking/Attributes group plus one Leg option per leg, in leg order', () => {
    const groups = buildFilterGroups(view.legSummaries);
    expect(groups.map((g) => g.id)).toEqual(['booking', 'attr', 'leg']);
    expect(groups.find((g) => g.id === 'leg')!.options.map((o) => o.token)).toEqual(
      data.legs.map((l) => `leg:${l._id}`),
    );
  });

  it('rowMatches ANDs across groups but ORs within one', () => {
    const tags = ['leg:leg_parks', 'booking:needs'];
    expect(rowMatches(tags, new Set())).toBe(true); // no active filters matches everything
    expect(rowMatches(tags, new Set(['leg:leg_parks']))).toBe(true);
    expect(rowMatches(tags, new Set(['leg:leg_cruise']))).toBe(false);
    expect(rowMatches(tags, new Set(['leg:leg_parks', 'leg:leg_cruise']))).toBe(true); // OR within the leg group
    expect(rowMatches(tags, new Set(['leg:leg_parks', 'attr:attention']))).toBe(false); // AND across groups
    expect(rowMatches(tags, new Set(['leg:leg_parks', 'booking:needs']))).toBe(true);
  });

  const lookup = { activities: view.activitiesById, transits: view.transitsById };

  it('dayHasVisibleContent hides a day once its own leg is filtered out, and keeps it once that leg is active', () => {
    const cruiseDay = days.find((d) => d.leg._id === 'leg_cruise');
    expect(cruiseDay).toBeDefined();
    expect(dayHasVisibleContent(cruiseDay!, new Set(), lookup)).toBe(true);
    expect(dayHasVisibleContent(cruiseDay!, new Set(['leg:leg_parks']), lookup)).toBe(false);
    expect(dayHasVisibleContent(cruiseDay!, new Set(['leg:leg_cruise']), lookup)).toBe(true);
  });

  it('dayHasVisibleContent keeps a day whose only match is in a scenario tab the reader is not on', () => {
    const trip = twoLegTrip();
    trip.activities = [
      activity('ideal_walk', 'leg_parks', '2027-06-01T09:00', { scenarioId: 'ideal' }),
      activity('alt_tour', 'leg_parks', '2027-06-01T10:00', {
        scenarioId: 'alt',
        bookingId: 'booking_hike',
        place: { id: 'p_tour', label: 'Dock' },
      }),
    ];
    trip.scenarios = ['ideal', 'alt'].map((id) => ({
      _id: id,
      legId: 'leg_parks',
      tone: id === 'ideal' ? ('ideal' as const) : ('alternate' as const),
      label: id,
      icon: 'help_outline',
      images: [],
    }));
    const tripView = buildTripView(trip, TEST_TODAY);
    const live = buildLiveDays(tripView, trip, {
      scenarioPicks: new Map(),
      routeVariantIds: new Map(),
      mealOptionPicks: new Map(),
    }).days.find((d) => d.date === '2027-06-01')!;
    const entities = { activities: tripView.activitiesById, transits: tripView.transitsById };
    // The alternate (holding the unbooked activity) is not the selected tab, so
    // its activity has no row — but the day must still match "needs booking".
    expect(live.rows.some((r) => r.type === 'activity')).toBe(false);
    expect(dayHasVisibleContent(live, new Set(['booking:needs']), entities)).toBe(true);
    expect(dayHasVisibleContent(live, new Set(['attr:attention']), entities)).toBe(false);
  });

  it('flags a meal for attention by the candidate selected right now', () => {
    const trip = twoLegTrip();
    const option = (id: string, diningFormat: 'grab-and-go' | 'sit-down') => ({
      _id: id,
      diningFormat,
      place: { id: `place_${id}`, label: id },
      includedIn: null,
      bookingId: null,
    });
    trip.activities = [
      activity('lunch', 'leg_parks', '2027-06-01T12:00', {
        mealType: 'lunch',
        options: [option('quick', 'grab-and-go'), option('slow', 'sit-down')],
      }),
      activity('tour', 'leg_parks', '2027-06-01T12:30'),
    ];
    const tripView = buildTripView(trip, TEST_TODAY);
    const lunchFlagged = (optionId: string) => {
      const day = buildLiveDays(tripView, trip, {
        scenarioPicks: new Map(),
        routeVariantIds: new Map(),
        mealOptionPicks: new Map([['lunch', optionId]]),
      }).days.find((d) => d.date === '2027-06-01')!;
      return filterRows(day.rows, day, new Set(['attr:attention'])).some(
        (r) => r.type === 'activity' && r.activity._id === 'lunch',
      );
    };
    // A 15-minute grab-and-go lunch is done before the 12:30 tour; a sit-down
    // one runs into it.
    expect(lunchFlagged('quick')).toBe(false);
    expect(lunchFlagged('slow')).toBe(true);
  });

  it('filterRows keeps every row when nothing is active', () => {
    const day = days[0];
    expect(filterRows(day.rows, day, new Set())).toBe(day.rows); // identity short-circuit
  });

  it('filterRows drops the rows that no longer match, one row per event', () => {
    const dayWithUnbooked = days.find((d) =>
      d.rows.some((r) => r.type === 'activity' && r.activity._id === 'park_hike'),
    );
    expect(dayWithUnbooked).toBeDefined();
    const filtered = filterRows(
      dayWithUnbooked!.rows,
      dayWithUnbooked!,
      new Set(['booking:needs']),
    );
    expect(filtered.flatMap((r) => (r.type === 'activity' ? [r.activity._id] : []))).toEqual([
      'park_hike',
    ]);
  });
});

describe('filters match what a row shows of a shared booking', () => {
  // Two connecting flights on one ticket: the booking and the ticket's
  // warning note (made about the second flight) show on the first Depart.
  const flight = (id: string, from: string, to: string, departsAt: string, arrivesAt: string) =>
    ({
      _id: id,
      legId: 'leg_parks',
      journeyId: null,
      travelers: null,
      scenarioId: null,
      mode: 'flight',
      from: { id: `p_${from}`, label: from },
      to: { id: `p_${to}`, label: to },
      departsAt,
      arrivesAt,
      routeId: null,
      routeVariant: null,
      bookingId: 'booking_ticket',
      images: [],
    }) satisfies Transit;
  const data = twoLegTrip();
  data.transits.push(
    flight('f_out', 'RSW', 'ORD', '2027-06-01T06:15', '2027-06-01T08:37'),
    flight('f_on', 'ORD', 'ANC', '2027-06-01T09:45', '2027-06-01T13:35'),
  );
  data.bookings.push({ _id: 'booking_ticket', status: 'booked' } as never);
  data.notes.push({
    _id: 'note_refund',
    kind: 'warning',
    text: 'Non-refundable',
    concerns: [{ entity: 'transit', id: 'f_on' }],
    images: [],
  });
  const view = buildTripView(data, TEST_TODAY);
  const { days } = buildLiveDays(view, data, {
    scenarioPicks: new Map(),
    routeVariantIds: new Map(),
    mealOptionPicks: new Map(),
  });
  const day = days.find((d) => d.date === '2027-06-01')!;
  const kept = (token: string) =>
    filterRows(day.rows, day, new Set([token])).flatMap((r) =>
      r.type === 'transit' ? [`${r.transit._id}:${r.phase}`] : [],
    );

  it('keeps every row of a booked flight, and the first Depart for the note it carries', () => {
    expect(kept('booking:booked')).toEqual([
      'f_out:depart',
      'f_out:arrive',
      'f_on:depart',
      'f_on:arrive',
    ]);
    // The note is the second flight's, shown on the first Depart: both match.
    expect(kept('attr:attention')).toEqual(['f_out:depart', 'f_on:depart', 'f_on:arrive']);
  });
});

describe('filters and a ship call', () => {
  const data = twoLegTrip();
  data.stays.push({
    _id: 'ship',
    legId: 'leg_cruise',
    scenarioId: null,
    checkInAt: '2027-06-09T15:00',
    checkOutAt: '2027-06-11T08:00',
    ...shipStay('Ship'),
    bookingId: null,
    portCalls: [
      {
        kind: 'port',
        place: { id: 'p_dock', label: 'Dock' },
        arrivesAt: '2027-06-10T07:00',
        departsAt: '2027-06-10T17:00',
      },
    ],
    images: [],
  } satisfies Stay);
  const view = buildTripView(data, TEST_TODAY);
  const { days } = buildLiveDays(view, data, {
    scenarioPicks: new Map(),
    routeVariantIds: new Map(),
    mealOptionPicks: new Map(),
  });
  const day = days.find((d) => d.date === '2027-06-10')!;
  const portRows = (tokens: string[]) =>
    filterRows(day.rows, day, new Set(tokens)).filter((r) => r.type === 'port').length;
  const lookup = { activities: new Map(), transits: new Map() };

  it('shows a call wherever its cruise shows', () => {
    expect(portRows(['leg:leg_cruise'])).toBe(2);
    expect(portRows(['leg:leg_parks'])).toBe(0);
  });

  it('never keeps a day in the list on its own', () => {
    const callsOnly = { ...day, rows: day.rows.filter((r) => r.type === 'port') };
    expect(callsOnly.rows).toHaveLength(2);
    expect(dayHasVisibleContent(callsOnly, new Set(['leg:leg_cruise']), lookup)).toBe(false);
  });
});
