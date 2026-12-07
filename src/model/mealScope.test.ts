import { describe, expect, it } from 'vitest';

import { shipStay } from '../test/onboardStays';
import { TEST_TODAY } from '../test/today';
import { buildLiveDays, type LiveDays } from './liveDays';
import { activeMealOptions, liveWarnings } from './mealOptions';
import { buildTripView } from './tripModel';
import type { Activity, MealOption, Scenario, Stay, TripData } from './types';

// A row in no plan is judged against the stays of the plans the reader picked. The
// meal row's options, the timeline's chosen meal and the row's warnings each read
// those stays, so they must agree.
const DAY = '2027-07-10';

const plan = (_id: string, tone: Scenario['tone']): Scenario => ({
  _id,
  legId: 'leg_t',
  tone,
  label: _id,
  icon: 'cloud',
  images: [],
});

const option = (_id: string, fields: Partial<MealOption>): MealOption => ({
  _id,
  diningFormat: 'sit-down',
  place: { id: `p_${_id}`, label: _id },
  includedIn: null,
  bookingId: null,
  ...fields,
});

const topLevel = (_id: string, startAt: string, fields: Partial<Activity> = {}): Activity => ({
  _id,
  legId: 'leg_t',
  scenarioId: null,
  startAt,
  durationMinutes: 60,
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
  ...fields,
});

// Only the alternate plan boards a ship: breakfast aboard is included, and it sails
// from the museum's port before the visit.
const ship: Stay = {
  _id: 'ship',
  legId: 'leg_t',
  scenarioId: 'alt',
  checkInAt: '2027-07-09T16:00',
  checkOutAt: '2027-07-11T10:00',
  ...shipStay('Cabin'),
  bookingId: null,
  portCalls: [
    {
      kind: 'port',
      place: { id: 'p_port', label: 'Port' },
      arrivesAt: `${DAY}T07:00`,
      departsAt: `${DAY}T09:00`,
    },
  ],
  images: [],
};

const data: TripData = {
  trip: { _id: 'trip_t', name: 'Trip', travelers: [], images: [] },
  legs: [{ _id: 'leg_t', tripId: 'trip_t', name: 'Leg', skeletonAuthority: 'self', images: [] }],
  stays: [ship],
  transits: [],
  activities: [
    topLevel('breakfast', `${DAY}T08:00`, {
      mealType: 'breakfast',
      durationMinutes: null,
      options: [
        option('aboard', {
          diningFormat: 'included',
          includedIn: { entity: 'stay', id: 'ship' },
        }),
        option('cafe', {}),
      ],
    }),
    topLevel('museum', `${DAY}T09:30`, { place: { id: 'p_port', label: 'Port' } }),
    // The day before offers the two plans.
    topLevel('stay_in', '2027-07-09T09:00', { scenarioId: 'ideal' }),
    topLevel('head_out', '2027-07-09T09:00', { scenarioId: 'alt' }),
  ],
  scenarios: [plan('ideal', 'ideal'), plan('alt', 'alternate')],
  notes: [],
  bookings: [],
  travelModeOverrides: [],
  dayTitles: [],
  routes: [],
};

const ALT: [string, string] = ['alt+ideal', 'alt'];

function live(picks: [string, string][], previous?: LiveDays['cache']) {
  return buildLiveDays(
    buildTripView(data, TEST_TODAY),
    data,
    { scenarioPicks: new Map(picks), routeVariantIds: new Map(), mealOptionPicks: new Map() },
    previous,
  );
}

function read(days: LiveDays) {
  const day = days.days.find((d) => d.date === DAY)!;
  const breakfast = days.activitiesById.get('breakfast')!;
  return {
    rowOptions: activeMealOptions(breakfast, day).map((o) => o._id),
    timelineMeal: day.selectedMeals.get('breakfast')?._id,
    museumWarned: liveWarnings(days.activitiesById.get('museum')!, day).length > 0,
  };
}

describe('meal scope parity: a row in no plan is judged against the plans picked', () => {
  it('a plan not picked offers no included meal and raises no warning', () => {
    expect(read(live([]))).toEqual({
      rowOptions: ['cafe'],
      timelineMeal: 'cafe',
      museumWarned: false,
    });
  });

  it('the picked plan’s ship does, on every path', () => {
    expect(read(live([ALT]))).toEqual({
      rowOptions: ['aboard', 'cafe'],
      timelineMeal: 'aboard',
      museumWarned: true,
    });
  });

  it('follows a plan switch on a cached day', () => {
    const picked = live([ALT]);
    expect(read(live([], picked.cache))).toMatchObject({
      rowOptions: ['cafe'],
      museumWarned: false,
    });
  });
});
