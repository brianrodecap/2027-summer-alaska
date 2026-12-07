import { describe, expect, it } from 'vitest';

import { flatRowProblem } from './tripModel';
import type { Activity, Package, Place } from './types';

const PLACE: Place = { id: 'p_a', label: 'Trailhead' };
const PACKAGE: Package = {
  _id: 'pk',
  name: 'Credit',
  status: 'booked',
  cost: null,
  confirmationNumber: null,
  benefits: null,
  travelers: null,
};

function activity(over: Partial<Activity>): Activity {
  return {
    _id: 'a_walk',
    legId: 'leg_t',
    scenarioId: null,
    startAt: '2027-07-01T09:00',
    durationMinutes: null,
    timeLabel: null,
    date: null,
    text: 'Walk',
    place: null,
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

function drive(over: object = {}) {
  return {
    _id: 't_drive',
    legId: 'leg_t',
    journeyId: null,
    scenarioId: null,
    mode: 'drive' as const,
    travelers: null,
    from: { id: 'p_a', label: 'A' },
    to: { id: 'p_b', label: 'B' },
    departsAt: '2027-07-01T09:00',
    arrivesAt: null,
    routeId: 'route_t',
    routeVariant: 'direct',
    bookingId: null,
    images: [],
    ...over,
  };
}

describe('a flat row holds nothing an open card shows', () => {
  it('lets an activity with no place carry nothing, and one with a place carry anything', () => {
    expect(flatRowProblem(activity({}))).toBeNull();
    expect(flatRowProblem(activity({ bookingId: 'b', place: PLACE }))).toBeNull();
  });

  it.each([
    ['a booking', { bookingId: 'b' }],
    ['packages', { packages: [PACKAGE] }],
    ['travelers', { travelers: ['t_a'] }],
  ])('turns down %s on an activity with no place', (_what, over) => {
    expect(flatRowProblem(activity(over))).toMatch(/flat row/);
  });

  it('turns down a booking on a meal candidate with no place, and takes one with a place', () => {
    const option = (place: Place | null) => ({
      _id: 'o',
      diningFormat: 'sit-down' as const,
      place,
      includedIn: null,
      bookingId: 'b',
    });
    expect(flatRowProblem(activity({ options: [option(null)] }))).toMatch(/flat row/);
    expect(flatRowProblem(activity({ options: [option(PLACE)] }))).toBeNull();
  });

  it('turns down what a routed drive holds, unless its ends are on the map', () => {
    expect(flatRowProblem(drive())).toBeNull();
    expect(flatRowProblem(drive({ travelers: ['t_a'] }))).toMatch(/flat row/);
    expect(flatRowProblem(drive({ bookingId: 'b', showEndpointsOnMap: true }))).toBeNull();
    // an unrouted flight is a tile whatever it holds
    expect(flatRowProblem(drive({ routeId: null, bookingId: 'b' }))).toBeNull();
  });
});
