import { describe, expect, it } from 'vitest';

import { fakeClock } from '../test/fakeClock';
import { TEST_TODAY } from '../test/today';
import type { DriveInfo } from './directions';
import { type Glance, glanceFor } from './glance';
import { dayLegs } from './listHops';
import { buildLiveDays } from './liveDays';
import { buildTripView, instantOf } from './tripModel';
import type { Activity, Day, Place, RoutePlaceKind, Stay, Transit, TripData } from './types';

const ZONE = 'America/Anchorage';
const DATE = '2027-07-01';
const NEXT = '2027-07-02';

const place = (id: string, label: string): Place => ({ id, label, timeZone: ZONE });
const HOTEL = place('p_hotel', 'Hotel');
const RENTALS = place('p_rent', 'Rentals');
const MUSEUM = place('p_museum', 'Museum');
const AIRPORT = place('p_air', 'Airport');
const LODGE = place('p_lodge', 'Lodge');
const FAR = place('p_far', 'Far Town');

function trip(over: Partial<TripData> = {}): TripData {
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
    ...over,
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

const at = (id: string, time: string, where: Place | null, over: Partial<Activity> = {}) =>
  activity(id, { startAt: `${DATE}T${time}`, place: where, ...over });

function stay(id: string, where: Place, checkInAt: string, checkOutAt: string): Stay {
  return {
    _id: id,
    legId: 'leg_t',
    scenarioId: null,
    checkInAt,
    checkOutAt,
    lodging: { place: where },
    bookingId: null,
    images: [],
  };
}

// Last night at the hotel, tonight at the lodge.
const stays = () => [
  stay('s_hotel', HOTEL, '2027-06-30T16:00', `${DATE}T11:00`),
  stay('s_lodge', LODGE, `${DATE}T16:00`, `${NEXT}T11:00`),
];

function transit(id: string, over: Partial<Transit>): Transit {
  return {
    _id: id,
    legId: 'leg_t',
    journeyId: null,
    scenarioId: null,
    mode: 'flight',
    travelers: null,
    from: AIRPORT,
    to: FAR,
    departsAt: `${DATE}T12:00`,
    arrivesAt: `${DATE}T14:00`,
    routeId: null,
    routeVariant: null,
    bookingId: null,
    images: [],
    ...over,
  };
}

function days(data: TripData): [Day, Day | null] {
  const view = buildTripView(data, TEST_TODAY);
  const live = buildLiveDays(view, data, {
    scenarioPicks: new Map(),
    routeVariantIds: new Map(),
    mealOptionPicks: new Map(),
  }).days;
  return [live.find((d) => d.date === DATE)!, live.find((d) => d.date === NEXT) ?? null];
}

// Every drive of the day takes `minutes` and is `miles` long.
function drives(day: Day, minutes = 20, miles = 8): Map<string, DriveInfo> {
  return new Map(dayLegs(day.rows, day.date).map((leg) => [leg.segmentKey, { minutes, miles }]));
}

// The wall clock in Anchorage, held on a fake clock.
const clockAt = (time: string, date = DATE) =>
  fakeClock(instantOf(`${date}T${time}`, ZONE) as number);

function glanceAt(data: TripData, time: string, minutes?: number): Glance | null {
  const [day, tomorrow] = days(data);
  return glanceFor(day, tomorrow, clockAt(time).now(), drives(day, minutes));
}

// Breakfast where you slept, then a timed pick-up across town.
const morning = () =>
  trip({
    stays: stays(),
    activities: [
      at('Breakfast', '06:15', null, { durationMinutes: 15 }),
      at('Pick-up', '06:30', RENTALS),
      at('Museum', '09:00', MUSEUM),
    ],
  });

describe('the way there', () => {
  const ends = (glance: Glance | null) =>
    glance && 'legs' in glance ? glance.legs.map((l) => `${l.originId}>${l.destinationId}`) : null;

  it('leads to the card’s stop, whether or not its drive time is known', () => {
    expect(ends(glanceAt(morning(), '06:05'))).toEqual(['p_hotel>p_rent']);
    expect(ends(glanceAt(morning(), '06:25'))).toEqual(['p_hotel>p_rent']);
    const [day, tomorrow] = days(morning());
    const later = glanceFor(day, tomorrow, clockAt('06:25').now(), new Map());
    expect(ends(later)).toEqual(['p_hotel>p_rent']);
  });

  it('is nothing for something done where the party already is', () => {
    const [day, tomorrow] = days(morning());
    const glance = glanceFor(day, tomorrow, clockAt('06:05').now(), new Map());
    expect(glance).toMatchObject({ item: { title: 'Breakfast' }, legs: [] });
  });
});

describe('an overnight drive', () => {
  const overnight = () =>
    trip({
      transits: [
        transit('t_night', {
          mode: 'drive',
          departsAt: `${DATE}T19:00`,
          arrivesAt: `${NEXT}T16:00`,
        }),
      ],
    });
  const way = {
    kind: 'next',
    arriving: true,
    from: 'Airport',
    legs: [{ to: { label: 'Far Town' } }],
  };

  it('is the departure day’s whole leg', () => {
    const [day, tomorrow] = days(overnight());
    expect(dayLegs(day.rows, day.date)).toMatchObject([
      { originId: 'p_air', destinationId: 'p_far' },
    ]);
    expect(dayLegs(tomorrow!.rows, tomorrow!.date)).toEqual([]);
  });

  const routed = () => {
    const data = overnight();
    data.transits = [
      transit('t_night', {
        mode: 'drive',
        departsAt: `${DATE}T19:00`,
        arrivesAt: null,
        routeId: 'route_n',
        routeVariant: 'only',
        showEndpointsOnMap: true,
      }),
    ];
    data.routes = [
      {
        _id: 'route_n',
        from: AIRPORT,
        to: FAR,
        images: [],
        variants: [
          { id: 'd', tone: 'direct', label: 'Direct', places: [], finalTravel: { minutes: 1260 } },
          {
            id: 'only',
            tone: 'scenic',
            label: 'Only',
            places: [{ kind: 'via', place: MUSEUM, travel: { minutes: 60 } }],
            finalTravel: { minutes: 1200 },
          },
        ],
      },
    ];
    return data;
  };
  const ids = (legs: { originId: string; destinationId: string }[]) =>
    legs.map((l) => `${l.originId}>${l.destinationId}`);
  const through = ['p_air>p_museum', 'p_museum>p_far'];

  it('counts a routed drive’s whole way on the departure day', () => {
    const [day, tomorrow] = days(routed());
    expect(ids(dayLegs(day.rows, day.date))).toEqual(through);
    expect(dayLegs(tomorrow!.rows, tomorrow!.date)).toEqual([]);
  });

  it('counts the whole way when a via is only reached the next day', () => {
    const data = routed();
    data.routes[0].variants[1].places[0].travel = { minutes: 360 };
    const [day, tomorrow] = days(data);
    expect(ids(dayLegs(day.rows, day.date))).toEqual(through);
    // The next day still shows the stretch from that via, as its own.
    expect(ids(dayLegs(tomorrow!.rows, tomorrow!.date))).toEqual(['p_museum>p_far']);
  });

  it('is not under way once there is a night’s lodging on the way', () => {
    const data = routed();
    data.stays = [stay('s_motel', LODGE, `${DATE}T22:00`, `${NEXT}T08:00`)];
    const [day, tomorrow] = days(data);
    const glance = glanceFor(day, tomorrow, clockAt('23:00', DATE).now(), new Map());
    expect(glance?.kind).not.toBe('next');
  });

  it('goes through a via until it is passed, on both days', () => {
    const [day, tomorrow] = days(routed());
    const at = (on: Day, time: string, date: string) => {
      const glance = glanceFor(
        on,
        on === day ? tomorrow : null,
        clockAt(time, date).now(),
        new Map(),
      );
      return glance && 'legs' in glance ? ids(glance.legs) : null;
    };
    expect(at(day, '18:00', DATE)).toEqual(through);
    expect(at(day, '19:30', DATE)).toEqual(through);
    expect(at(day, '21:00', DATE)).toEqual(['p_museum>p_far']);
    expect(at(tomorrow!, '02:00', NEXT)).toEqual(['p_museum>p_far']);
  });

  it('still runs to the destination after a stop on the way', () => {
    const data = overnight();
    data.activities = [at('Dinner', '21:00', MUSEUM)];
    const [day] = days(data);
    expect(dayLegs(day.rows, day.date).map((l) => `${l.originId}>${l.destinationId}`)).toEqual([
      'p_air>p_museum',
      'p_museum>p_far',
    ]);
  });

  it('keeps its way with something planned after arriving', () => {
    const data = overnight();
    data.activities = [activity('Supper', { startAt: `${NEXT}T18:00`, place: MUSEUM })];
    const [day, tomorrow] = days(data);
    expect(glanceFor(tomorrow!, null, clockAt('02:00', NEXT).now(), new Map())).toMatchObject({
      ...way,
      next: [{ title: 'Supper' }],
    });
    expect(day.date).toBe(DATE);
  });

  it('leads to the arrival from the departure on', () => {
    const [day, tomorrow] = days(overnight());
    expect(glanceFor(day, tomorrow, clockAt('18:00').now(), new Map())).toMatchObject({
      item: { title: 'Depart Airport' },
      legs: [{ to: { label: 'Far Town' } }],
    });
    expect(glanceFor(day, tomorrow, clockAt('23:00').now(), new Map())).toMatchObject({
      ...way,
      item: { time: 'Tomorrow 4:00pm' },
    });
    expect(glanceFor(tomorrow!, null, clockAt('02:00', NEXT).now(), new Map())).toMatchObject({
      ...way,
      item: { time: '4:00pm' },
    });
  });
});

describe('leave by', () => {
  it('counts the drive back from a timed start, past what happens before leaving', () => {
    expect(glanceAt(morning(), '06:05')).toMatchObject({
      kind: 'leave',
      leaveBy: '6:10am',
      item: { title: 'Pick-up', time: '6:30am' },
      minutes: 20,
      miles: 8,
      next: [{ title: 'Breakfast' }, { title: 'Pick-up' }, { title: 'Museum' }],
    });
  });

  it('turns into the next stop at the time to leave', () => {
    const [day, tomorrow] = days(morning());
    const clock = clockAt('06:09');
    const travel = drives(day);
    expect(glanceFor(day, tomorrow, clock.now(), travel)?.kind).toBe('leave');
    clock.advance(60_000);
    expect(glanceFor(day, tomorrow, clock.now(), travel)).toMatchObject({
      kind: 'next',
      item: { title: 'Pick-up' },
      arriving: false,
      miles: 8,
      from: 'Hotel',
      next: [{ title: 'Museum' }],
    });
  });

  it('is the next stop and its time while no drive time is known', () => {
    const [day, tomorrow] = days(morning());
    const glance = glanceFor(day, tomorrow, clockAt('06:05').now(), new Map());
    expect(glance).toMatchObject({
      kind: 'next',
      item: { title: 'Breakfast', time: '6:15am' },
      miles: null,
      from: null,
    });
  });

  it('is never for a part of the day', () => {
    const data = trip({
      stays: stays(),
      activities: [activity('Hike', { date: DATE, timeLabel: 'Afternoon', place: MUSEUM })],
    });
    expect(glanceAt(data, '08:00')).toMatchObject({
      kind: 'next',
      item: { title: 'Hike', time: 'Afternoon' },
    });
  });

  it('is for a flight’s departure', () => {
    const data = trip({
      stays: stays(),
      activities: [at('Coffee', '08:00', HOTEL, { durationMinutes: 30 })],
      transits: [transit('t_fly', {})],
    });
    expect(glanceAt(data, '09:00', 45)).toMatchObject({
      kind: 'leave',
      leaveBy: '11:15am',
      item: { title: 'Depart Airport' },
    });
  });

  it('looks no further than a departure there is no drive to', () => {
    const data = trip({
      stays: stays(),
      activities: [
        at('Coffee', '09:00', AIRPORT, { durationMinutes: 30 }),
        at('Tour', '15:00', MUSEUM),
      ],
      transits: [transit('t_fly', {})],
    });
    expect(glanceAt(data, '09:15')).toMatchObject({
      kind: 'next',
      item: { title: 'Depart Airport', time: '12:00pm' },
    });
  });

  it('is not for a drive’s departure', () => {
    const data = trip({
      stays: stays(),
      transits: [transit('t_drive', { mode: 'drive' })],
    });
    expect(glanceAt(data, '09:00')).toMatchObject({ kind: 'next' });
  });

  it('adds the drive through a point only passed on the way', () => {
    const stop = (id: string, kind: RoutePlaceKind) => ({
      kind,
      place: place(id, id),
      travel: { minutes: 30, miles: 20 },
      ...(kind === 'waypoint' && { durationMinutes: 10 }),
    });
    const data = trip({
      stays: stays(),
      routes: [
        {
          _id: 'r_1',
          from: HOTEL,
          to: FAR,
          images: [],
          variants: [
            {
              id: 'v_direct',
              label: 'Direct',
              tone: 'direct',
              places: [],
              finalTravel: { minutes: 60, miles: 40 },
            },
            {
              id: 'v_1',
              label: 'Scenic',
              tone: 'scenic',
              places: [stop('Junction', 'via'), stop('Overlook', 'waypoint')],
              finalTravel: { minutes: 30, miles: 20 },
            },
          ],
        },
      ],
      transits: [
        transit('t_drive', {
          mode: 'drive',
          from: HOTEL,
          departsAt: `${DATE}T08:00`,
          arrivesAt: null,
          routeId: 'r_1',
          routeVariant: 'v_1',
        }),
      ],
    });
    expect(glanceAt(data, '07:00')).toMatchObject({
      kind: 'next',
      item: { title: 'Depart Hotel' },
      next: [{ title: 'Overlook' }, { title: 'Arrive Far Town' }],
    });
    // The stop beyond the junction is both legs away until the junction is behind.
    expect(glanceAt(data, '08:15')).toMatchObject({
      item: { title: 'Overlook' },
      arriving: true,
      miles: 16,
      from: 'Hotel',
    });
    expect(glanceAt(data, '08:30')).toMatchObject({ miles: 8, from: 'Junction' });
  });
});

describe('tonight and tomorrow', () => {
  const evening = (tomorrow: Activity[] = []) =>
    trip({
      stays: stays(),
      activities: [at('Dinner', '18:00', LODGE, { durationMinutes: 60 }), ...tomorrow],
    });
  const later = [
    activity('Flight check-in', { startAt: `${NEXT}T08:00` }),
    activity('Breakfast', { startAt: `${NEXT}T07:00` }),
    activity('Tour', { startAt: `${NEXT}T10:00` }),
    activity('Supper', { startAt: `${NEXT}T19:00` }),
  ];

  it('is tonight’s stay once only getting there is left, listing tomorrow', () => {
    expect(glanceAt(evening(later), '18:00')).toMatchObject({
      kind: 'tonight',
      stay: { _id: 's_lodge' },
      next: [
        { title: 'Breakfast', time: 'Tomorrow 7:00am' },
        { title: 'Flight check-in', time: 'Tomorrow 8:00am' },
        { title: 'Tour', time: 'Tomorrow 10:00am' },
      ],
    });
  });

  it('turns to tomorrow at 10pm', () => {
    const [day, tomorrow] = days(evening(later));
    const clock = clockAt('21:59');
    expect(glanceFor(day, tomorrow, clock.now(), new Map())?.kind).toBe('tonight');
    clock.advance(60_000);
    expect(glanceFor(day, tomorrow, clock.now(), new Map())).toMatchObject({
      kind: 'tomorrow',
      item: { title: 'Breakfast', time: '7:00am' },
      choices: [],
      next: [{ title: 'Flight check-in' }, { title: 'Tour' }, { title: 'Supper' }],
    });
  });

  it('lists tomorrow’s all-day plan', () => {
    const data = evening([activity('Sea day', { date: NEXT, timeLabel: 'All day' })]);
    expect(glanceAt(data, '22:00')).toMatchObject({
      kind: 'tomorrow',
      item: { title: 'Sea day', time: 'All day' },
    });
  });

  it('keeps a plan still ahead after 10pm', () => {
    const data = trip({ stays: stays(), activities: [at('Aurora', '23:00', null), ...later] });
    expect(glanceAt(data, '22:30')).toMatchObject({ kind: 'next', item: { title: 'Aurora' } });
  });

  describe('with a plan for the evening', () => {
    const program = activity('Program', { date: DATE, timeLabel: 'Evening' });
    const data = trip({ stays: stays(), activities: [program, ...later] });

    it('is the next stop until the evening starts', () => {
      expect(glanceAt(data, '19:59')).toMatchObject({ kind: 'next', item: { title: 'Program' } });
    });

    it('turns to tonight once it has started, listing it first', () => {
      expect(glanceAt(data, '20:00')).toMatchObject({
        kind: 'tonight',
        next: [
          { title: 'Program', time: 'Evening' },
          { title: 'Breakfast', time: 'Tomorrow 7:00am' },
          { title: 'Flight check-in', time: 'Tomorrow 8:00am' },
        ],
      });
    });

    it('turns to tomorrow at 10pm', () => {
      expect(glanceAt(data, '22:00')).toMatchObject({ kind: 'tomorrow' });
    });

    it('stays the next stop with no stay tonight', () => {
      const unslept = trip({ activities: [{ ...program, place: MUSEUM }] });
      expect(glanceAt(unslept, '21:00')).toMatchObject({ kind: 'next' });
    });
  });

  it('keeps a night plan under way after 10pm', () => {
    const supper = activity('Late supper', { date: DATE, timeLabel: 'Night' });
    const data = trip({ stays: stays(), activities: [supper, ...later] });
    expect(glanceAt(data, '22:30')).toMatchObject({
      kind: 'next',
      item: { title: 'Late supper' },
    });
  });

  it('keeps tonight when the trip has no tomorrow', () => {
    const [day] = days(evening());
    expect(glanceFor(day, null, clockAt('23:00').now(), new Map())).toMatchObject({
      kind: 'tonight',
      next: [],
    });
  });

  it('goes straight to tomorrow with no stay tonight, and says nothing with neither', () => {
    const data = trip({ activities: [at('Dinner', '18:00', LODGE), ...later] });
    expect(glanceAt(data, '18:30')?.kind).toBe('tomorrow');
    expect(glanceAt(trip({ activities: [at('Dinner', '18:00', LODGE)] }), '18:30')).toBeNull();
  });

  it('takes the earlier of two plan groups’ items first', () => {
    const scenario = (id: string, groupKey: string) => ({
      _id: id,
      legId: 'leg_t',
      groupKey,
      label: id,
      tone: 'ideal' as const,
      icon: 'flight',
      images: [],
    });
    const data = trip({
      // The second group waits on the first, so it is its own choice on the same date.
      scenarios: [scenario('c_a', 'a'), { ...scenario('c_b', 'b'), requiresScenarioId: ['c_a'] }],
      activities: [
        at('Late', '14:00', HOTEL, { scenarioId: 'c_a' }),
        at('Early', '09:00', HOTEL, { scenarioId: 'c_b' }),
      ],
    });
    expect(glanceAt(data, '08:00')).toMatchObject({ item: { title: 'Early' } });
  });

  it('names the plans still to be chosen tomorrow', () => {
    const scenario = (id: string, label: string, tone: 'ideal' | 'alternate') => ({
      _id: id,
      legId: 'leg_t',
      groupKey: 'weather',
      label,
      tone,
      icon: 'flight',
      images: [],
    });
    const data = trip({
      scenarios: [scenario('c_fly', 'Fly', 'ideal'), scenario('c_drive', 'Drive', 'alternate')],
      activities: [
        activity('Flight', { startAt: `${NEXT}T08:00`, scenarioId: 'c_fly' }),
        activity('Road', { startAt: `${NEXT}T08:00`, scenarioId: 'c_drive' }),
        at('Dinner', '18:00', LODGE),
      ],
    });
    expect(glanceAt(data, '23:00')).toMatchObject({
      kind: 'tomorrow',
      item: { title: 'Flight' },
      choices: [['Fly', 'Drive']],
    });
  });
});

describe('a cruise', () => {
  const cruise = (): Stay => ({
    _id: 's_ship',
    legId: 'leg_t',
    scenarioId: null,
    checkInAt: `${DATE}T13:00`,
    checkOutAt: '2027-07-05T07:00',
    onboard: {
      kind: 'ship',
      vessel: 'Ship',
      boardAt: place('p_pier', 'Pier'),
      leaveAt: FAR,
      boardingEndsAt: `${DATE}T16:00`,
    },
    bookingId: null,
    images: [],
  });

  it('counts the drive back from when boarding closes', () => {
    const data = trip({
      stays: [cruise()],
      activities: [at('Lunch', '11:00', MUSEUM, { durationMinutes: 60 })],
    });
    expect(glanceAt(data, '12:00', 30)).toMatchObject({
      kind: 'leave',
      leaveBy: '3:30pm',
      item: { title: 'Check in · Ship', time: '4:00pm' },
    });
  });

  it('waits for boarding to close before turning to tonight', () => {
    expect(glanceAt(trip({ stays: [cruise()] }), '14:00')).toMatchObject({
      kind: 'next',
      item: { title: 'Check in · Ship', time: '4:00pm' },
    });
    expect(glanceAt(trip({ stays: [cruise()] }), '16:00')).toMatchObject({
      kind: 'tonight',
      stay: { _id: 's_ship' },
    });
  });
});
