import { describe, expect, it } from 'vitest';

import { shipStay } from '../test/onboardStays';
import { TEST_TODAY } from '../test/today';
import {
  carriedEnd,
  isAboardHop,
  isVia,
  mapEmbedUrls,
  mapPinNumbers,
  mapRefRowId,
  mapRouteNodes,
  mapStopLabels,
  numberedMapStops,
  pinLabel,
  routeUrls,
  rowHop,
  scheduledHop,
} from './dayMap';
import { dayLegs, legKeyFinder } from './listHops';
import { buildLiveDays } from './liveDays';
import { dragIdOf } from './reorder';
import { buildTripView, flattenStayBoundaries } from './tripModel';
import type {
  Activity,
  LodgingStay,
  OnboardStay,
  Scenario,
  Stay,
  Transit,
  TripData,
} from './types';

// Synthetic fixtures only. Every query here runs on a LIVE day (buildLiveDays):
// the map, route and travel queries read the day's visits, which are resolved
// for the current selections, so the tests choose selections and read results.

function tripData(): TripData {
  return {
    trip: { _id: 'trip_test', name: 'Test Trip', travelers: [], images: [] },
    legs: [
      { _id: 'leg_test', tripId: 'trip_test', name: 'Leg', skeletonAuthority: 'self', images: [] },
    ],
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

const place = (id: string | null, label: string) => ({ id, label });

const activity = (id: string, startAt: string, at: string | null, extra: Partial<Activity> = {}) =>
  ({
    _id: id,
    legId: 'leg_test',
    scenarioId: null,
    startAt,
    durationMinutes: null,
    timeLabel: null,
    date: null,
    text: id,
    place: at ? place(`p_${at}`, at) : null,
    bookingId: null,
    mealType: null,
    diningFormat: null,
    includedIn: null,
    options: null,
    travelers: null,
    images: [],
    ...extra,
  }) satisfies Activity;

const transit = (id: string, from: string, to: string, extra: Partial<Transit> = {}): Transit => ({
  _id: id,
  legId: 'leg_test',
  journeyId: null,
  travelers: null,
  scenarioId: null,
  mode: 'drive',
  from: place(`p_${from}`, from),
  to: place(`p_${to}`, to),
  departsAt: '2027-06-02T09:00',
  arrivesAt: '2027-06-02T10:00',
  routeId: null,
  routeVariant: null,
  bookingId: null,
  images: [],
  ...extra,
});

const stay = (
  id: string,
  lodge: string,
  inAt: string,
  outAt: string,
  extra: Partial<LodgingStay> | Partial<OnboardStay> = {},
) =>
  ({
    _id: id,
    legId: 'leg_test',
    scenarioId: null,
    checkInAt: inAt,
    checkOutAt: outAt,
    lodging: { place: place(`p_${lodge}`, lodge) },
    bookingId: null,
    images: [],
    ...extra,
  }) as Stay;

const scenario = (id: string, tone: 'ideal' | 'alternate', extra: Partial<Scenario> = {}) =>
  ({
    _id: id,
    legId: 'leg_test',
    tone,
    label: id,
    icon: 'help_outline',
    images: [],
    ...extra,
  }) satisfies Scenario;

function live(
  data: TripData,
  date: string,
  options: { picks?: Map<string, string>; routeVariantIds?: Map<string, string> } = {},
) {
  const view = buildTripView(data, TEST_TODAY);
  const { days } = buildLiveDays(view, data, {
    scenarioPicks: options.picks ?? new Map(),
    routeVariantIds: options.routeVariantIds ?? new Map(),
    mealOptionPicks: new Map(),
  });
  const day = days.find((d) => d.date === date)!;
  const visits = day.visits!;
  return {
    visits,
    rows: day.rows,
    stops: mapStopLabels(visits),
    embed: mapEmbedUrls(visits),
    urls: routeUrls(visits),
    segments: dayLegs(days.find((d) => d.date === date)!.rows, date),
    nodes: mapRouteNodes(visits).map(
      (n) => `${n.ref.kind}:${n.place.id}:${'rowKey' in n.ref ? n.ref.rowKey : ''}`,
    ),
  };
}

const param = (url: string, name: string) => new URL(url).searchParams.get(name);

describe("the map's numbers by day list row", () => {
  const dayOfVisits = () => {
    const data = tripData();
    data.activities.push(
      activity('a1', '2027-06-02T09:00', 'Cafe'),
      activity('a2', '2027-06-02T10:00', 'Trailhead'),
      activity('a3', '2027-06-02T11:00', 'Cafe'),
      activity('nowhere', '2027-06-02T12:00', null),
      activity('a4', '2027-06-02T13:00', 'Museum'),
    );
    return data;
  };

  it('counts up in list order, never reusing a number at a repeat visit, and skips a row with no place', () => {
    expect(mapPinNumbers(live(dayOfVisits(), '2027-06-02').visits)).toEqual(
      new Map([
        ['activity-a1', 1],
        ['activity-a2', 2],
        ['activity-a3', 3],
        ['activity-a4', 4],
      ]),
    );
  });

  it('walks a day’s visits once, and again for visits that changed', () => {
    const { visits } = live(dayOfVisits(), '2027-06-02');
    expect(mapRouteNodes(visits)).toBe(mapRouteNodes(visits));
    expect(mapPinNumbers(visits)).toBe(mapPinNumbers(visits));
    const changed = { ...visits, rest: visits.rest.slice(1) };
    expect(mapRouteNodes(changed)).not.toBe(mapRouteNodes(visits));
    expect(mapRouteNodes(changed)).toHaveLength(mapRouteNodes(visits).length - 1);
  });

  it('gives one pin per place every number of its rows', () => {
    const stops = numberedMapStops(live(dayOfVisits(), '2027-06-02').visits);
    expect(stops.map(({ stop, numbers }) => [stop.place.label, numbers])).toEqual([
      ['Cafe', [1, 3]],
      ['Trailhead', [2]],
      ['Museum', [4]],
    ]);
  });

  it('numbers a stay in progress first for the morning card that opens the day, and last where it ends', () => {
    const data = dayOfVisits();
    data.stays.push(stay('s1', 'Lodge', '2027-06-01T15:00', '2027-06-04T11:00'));
    const { visits } = live(data, '2027-06-02');
    const numbers = mapPinNumbers(visits);
    expect(numbers.get('stay-s1-morning')).toBe(1);
    expect(numbers.get('activity-a1')).toBe(2);
    expect(Math.max(...numbers.values())).toBe(6);
    expect(numberedMapStops(visits).find((s) => s.stop.place.label === 'Lodge')!.numbers).toEqual([
      1, 6,
    ]);
  });

  it("numbers only the day's own rows: the other day's end of an overnight drive takes none", () => {
    const data = tripData();
    data.transits.push(
      transit('night', 'Town', 'Park', {
        departsAt: '2027-06-01T22:00',
        arrivesAt: '2027-06-02T07:00',
        showEndpointsOnMap: true,
      }),
    );
    data.activities.push(activity('a1', '2027-06-02T09:00', 'Cafe'));
    const { visits } = live(data, '2027-06-02');
    expect(mapPinNumbers(visits)).toEqual(
      new Map([
        ['transit-night-arrive', 1],
        ['activity-a1', 2],
      ]),
    );
    expect(numberedMapStops(visits).find((s) => s.stop.place.label === 'Town')!.numbers).toEqual(
      [],
    );
  });

  // The list opens the plan with its morning card, ends the plan on the stay, and
  // lists the earlier shared breakfast after the plan's section.
  it("numbers a plan's own morning stay and its rows in the list's order", () => {
    const data = tripData();
    data.scenarios.push(scenario('plan', 'ideal', { date: '2027-06-02' }));
    data.stays.push(
      stay('camp', 'Camp', '2027-06-01T15:00', '2027-06-04T11:00', { scenarioId: 'plan' }),
    );
    data.activities.push(
      activity('shared', '2027-06-02T07:00', 'Cafe'),
      activity('inPlan', '2027-06-02T12:00', 'Trailhead', { scenarioId: 'plan' }),
    );
    expect(mapPinNumbers(live(data, '2027-06-02').visits)).toEqual(
      new Map([
        ['stay-camp-morning', 1],
        ['activity-inPlan', 2],
        ['stay-camp-2027-06-02T00:00', 3],
        ['activity-shared', 4],
      ]),
    );
  });

  it("writes a pin's numbers with runs as ranges", () => {
    expect(pinLabel([3])).toBe('3');
    expect(pinLabel([1, 2, 7])).toBe('1–2, 7');
    expect(pinLabel([3, 5, 7])).toBe('3, 5, 7');
  });
});

// A map pin and the day-list row it stands for are found by one id: the two
// functions that name them must agree for every kind of row. (A stay's card id
// also carries its own time, so stays are left to their own tests.)
describe('a map pin is named as its day-list row is', () => {
  it('names a drive end, a drive stage, a port call and an activity as their rows are', () => {
    const data = tripData();
    data.routes.push({
      _id: 'r1',
      from: place('p_Origin', 'Origin'),
      to: place('p_Dest', 'Dest'),
      variants: [
        {
          id: 'direct',
          tone: 'direct',
          label: 'Direct',
          places: [{ kind: 'waypoint', place: place('p_Mid', 'Mid'), travel: { minutes: 150 } }],
          finalTravel: { minutes: 60 },
        },
      ],
      images: [],
    });
    data.transits.push(
      transit('night', 'Origin', 'Dest', {
        departsAt: '2027-06-02T22:00',
        arrivesAt: null,
        routeId: 'r1',
        showEndpointsOnMap: true,
      }),
      transit('ferry', 'Port', 'Dock', {
        mode: 'ferry',
        departsAt: '2027-06-03T08:00',
        arrivesAt: '2027-06-03T09:00',
      }),
    );
    data.activities.push(activity('snack', '2027-06-03T01:00', 'Snack'));
    data.stays.push(
      stay('ship', 'Ship', '2027-06-01T15:00', '2027-06-04T08:00', {
        ...shipStay('Ship'),
        portCalls: [
          {
            kind: 'port',
            place: place('p_DockA', 'DockA'),
            arrivesAt: '2027-06-03T12:00',
            departsAt: '2027-06-03T16:00',
          },
        ],
      }),
    );
    const { visits, rows } = live(data, '2027-06-03');
    const rowIds = new Set(
      flattenStayBoundaries(rows)
        .filter((row) => row.type !== 'stay')
        .map((row) => dragIdOf(row, '2027-06-03')),
    );
    const refs = mapRouteNodes(visits)
      .filter((node) => !node.offDay && node.ref.kind !== 'stay' && !isVia(node.ref))
      .map((node) => node.ref);
    expect(new Set(refs.map((ref) => ref.kind))).toEqual(
      new Set(['transit', 'transit-stage', 'port', 'activity']),
    );
    for (const ref of refs) expect(rowIds, ref.kind).toContain(mapRefRowId(ref));
    // and no two pins share a row
    expect(new Set(refs.map(mapRefRowId)).size).toBe(refs.length);
  });
});

describe('pin numbers of rows at the same time', () => {
  it('never gives a hidden drive end the pin of the ferry that arrives as it leaves', () => {
    const data = tripData();
    data.transits.push(
      transit('ferry', 'Port', 'Dock', {
        mode: 'ferry',
        departsAt: '2027-06-02T08:00',
        arrivesAt: '2027-06-02T10:00',
      }),
      transit('routed', 'Town', 'Park', {
        routeId: 'r1',
        departsAt: '2027-06-02T10:00',
        arrivesAt: '2027-06-02T11:00',
      }),
    );
    const numbers = mapPinNumbers(live(data, '2027-06-02').visits);
    expect(numbers.get('transit-ferry-arrive')).toBe(2);
    expect(numbers.has('transit-routed-depart')).toBe(false);
  });
});

describe('map stops for a day', () => {
  it('bookends a day with the stay it is in, and lists drives and activities in order', () => {
    const data = tripData();
    data.stays.push(stay('s1', 'Lodge', '2027-06-01T15:00', '2027-06-04T11:00'));
    data.transits.push(transit('t1', 'Lodge', 'Trailhead'));
    data.activities.push(
      activity('a1', '2027-06-02T10:30', 'Trailhead'),
      activity('a2', '2027-06-02T13:00', 'Cafe'),
      activity('a3', '2027-06-02T16:00', 'Lodge'),
    );
    expect(live(data, '2027-06-02').stops).toEqual([['Lodge', 'Trailhead', 'Cafe', 'Lodge']]);
    // A mid-stay night is a real "Staying" lodging on the map, not just its check-in/out days.
    expect(live(data, '2027-06-03').stops.flat()).toContain('Lodge');
  });

  it("drops a same-day excursion's remote destination and everything at it, keeping the drivable dock; never splits the day", () => {
    const data = tripData();
    data.stays.push(stay('s1', 'Lodge', '2027-06-01T15:00', '2027-06-04T11:00'));
    data.transits.push(
      transit('out', 'Dock', 'Remote', {
        mode: 'flight',
        from: place('p_Test Dock', 'Test Dock'),
        to: place('p_Remote Lodge', 'Remote Lodge'),
        departsAt: '2027-06-02T08:00',
        arrivesAt: '2027-06-02T08:30',
      }),
      transit('back', 'Remote', 'Dock', {
        mode: 'flight',
        from: place('p_Remote Lodge', 'Remote Lodge'),
        to: place('p_Test Dock', 'Test Dock'),
        departsAt: '2027-06-02T16:00',
        arrivesAt: '2027-06-02T16:30',
      }),
    );
    data.activities.push(activity('inside', '2027-06-02T11:00', 'Remote Lodge'));
    const { stops, urls } = live(data, '2027-06-02');
    expect(stops).toEqual([['Lodge', 'Test Dock', 'Lodge']]);
    expect(stops.flat()).not.toContain('Remote Lodge');
    // The full route link routes through the drivable dock as its only waypoint,
    // bookended by the lodging, and never through the fly-in-only destination.
    expect(urls.length).toBeGreaterThan(0);
    expect(param(urls[0], 'origin')).toBe('Lodge');
    expect(param(urls[urls.length - 1], 'destination')).toBe('Lodge');
    expect(param(urls[0], 'waypoints')).toBe('Test Dock');
  });

  it('splits a genuine one-way relocation into separate drivable runs, never one route across both', () => {
    const data = tripData();
    data.activities.push(
      activity('before', '2027-06-03T08:00', 'Origin Cafe'),
      activity('after', '2027-06-03T14:00', 'Destination Diner'),
    );
    data.transits.push(
      transit('fly', 'Origin Airport', 'Destination Airport', {
        mode: 'flight',
        from: place('p_Origin Airport', 'Origin Airport'),
        to: place('p_Destination Airport', 'Destination Airport'),
        departsAt: '2027-06-03T10:00',
        arrivesAt: '2027-06-03T12:00',
      }),
    );
    const { stops, urls, embed } = live(data, '2027-06-03');
    expect(stops).toEqual([
      ['Origin Cafe', 'Origin Airport'],
      ['Destination Airport', 'Destination Diner'],
    ]);
    expect(urls).toHaveLength(2);
    expect(param(urls[0], 'destination')).toBe('Origin Airport');
    expect(param(urls[1], 'origin')).toBe('Destination Airport');
    expect(embed).toHaveLength(2);
  });

  it('still splits the day at a flight whose own endpoints have no place id, but never maps them', () => {
    const data = tripData();
    data.activities.push(
      activity('before', '2027-06-03T08:00', 'Origin Cafe'),
      activity('after', '2027-06-03T14:00', 'Destination Diner'),
    );
    data.transits.push(
      transit('fly', 'Origin Airport', 'Destination Airport', {
        mode: 'flight',
        from: place(null, 'Origin Airport'),
        to: place(null, 'Destination Airport'),
        departsAt: '2027-06-03T10:00',
        arrivesAt: '2027-06-03T12:00',
      }),
    );
    const { stops, urls } = live(data, '2027-06-03');
    expect(stops).toEqual([['Origin Cafe'], ['Destination Diner']]);
    expect(urls).toEqual([]); // one real place per run — nothing to route between
  });

  it('never sends a place with no id to Google, as an end or a middle stop', () => {
    const data = tripData();
    data.activities.push(
      activity('cafe', '2027-06-03T08:00', 'Cafe'),
      activity('onboard', '2027-06-03T12:00', null, { place: place(null, 'Main Dining Room') }),
      activity('museum', '2027-06-03T14:00', 'Museum'),
      activity('dinner', '2027-06-03T19:00', null, { place: place(null, 'Crown Grill') }),
    );
    const { stops, urls } = live(data, '2027-06-03');
    expect(stops).toEqual([['Cafe', 'Museum']]);
    expect(param(urls[0], 'origin')).toBe('Cafe');
    expect(param(urls[0], 'destination')).toBe('Museum');
    expect(param(urls[0], 'waypoints')).toBeNull();
  });

  it('leaves out a cruise-cabin stay with no fixed place id on a "Staying" night', () => {
    const data = tripData();
    data.stays.push(
      stay('ship', 'Ship', '2027-06-01T12:00', '2027-06-05T08:00', {
        lodging: { place: place(null, 'Test Ship') },
      }),
    );
    data.activities.push(activity('a1', '2027-06-03T10:00', 'Port'));
    const { stops } = live(data, '2027-06-03');
    expect(stops).toEqual([['Port']]);
    expect(stops.flat()).not.toContain('Test Ship');
  });

  it('leaves out a cruise-cabin stay with no place id on its check-in and check-out days too', () => {
    const data = tripData();
    data.stays.push(
      stay('ship', 'Ship', '2027-06-01T15:00', '2027-06-05T08:00', {
        lodging: { place: place(null, 'Test Ship') },
      }),
    );
    data.activities.push(
      activity('cafe', '2027-06-01T09:00', 'Cafe'),
      activity('terminal', '2027-06-01T14:00', 'Terminal'),
      activity('dock', '2027-06-05T08:30', 'Dock'),
      activity('lunch', '2027-06-05T12:00', 'Diner'),
    );
    const embark = live(data, '2027-06-01');
    expect(embark.stops).toEqual([['Cafe', 'Terminal']]);
    // The Directions link ends at the terminal, never at the bare "Test Ship" label.
    expect(param(embark.urls[0], 'destination')).toBe('Terminal');
    expect(live(data, '2027-06-05').stops).toEqual([['Dock', 'Diner']]);
  });

  it('follows the active scenario branch, and a picked alternate', () => {
    const data = tripData();
    data.scenarios.push(scenario('i', 'ideal'), scenario('a', 'alternate'));
    data.activities.push(
      activity('base', '2027-06-01T08:00', 'Lodge'),
      activity('ideal_1', '2027-06-01T10:00', 'IdealSpot', { scenarioId: 'i' }),
      activity('alt_1', '2027-06-01T10:00', 'AltSpot', { scenarioId: 'a' }),
    );
    expect(live(data, '2027-06-01').stops.flat()).toEqual(['Lodge', 'IdealSpot']);
    const alt = live(data, '2027-06-01', { picks: new Map([['a+i', 'a']]) }).stops.flat();
    expect(alt).toEqual(['Lodge', 'AltSpot']);
  });

  it("orders a scenario's rows as the day list shows them: its box after an unscoped row at the same instant", () => {
    const data = tripData();
    data.scenarios.push(scenario('i', 'ideal'), scenario('a', 'alternate'));
    data.activities.push(
      // An unscoped 09:00 row and a fuzzy "Morning" (09:00) row inside the
      // ideal branch tie on the clock; a bare clock sort would put the fuzzy
      // one first, but the day list shows the backbone row, then the box.
      activity('backbone', '2027-06-01T09:00', 'Airstrip'),
      activity('boxed', '2027-06-01T09:00', 'Airstrip', {
        scenarioId: 'i',
        startAt: null,
        date: '2027-06-01',
        timeLabel: 'Morning',
      }),
      activity('alt', '2027-06-01T09:00', 'Elsewhere', { scenarioId: 'a' }),
    );
    const { visits } = live(data, '2027-06-01');
    const ids = visits.rest.map((v) => (v.kind === 'activity' ? v.activity._id : v.kind));
    expect(ids).toEqual(['backbone', 'boxed']);
  });
});

describe('a scenario box holding only a Stay boundary', () => {
  it("pins that stay to the day's end, as the day list does", () => {
    const data = tripData();
    data.scenarios.push(
      scenario('i', 'ideal', { date: '2027-06-01' }),
      scenario('a', 'alternate', { date: '2027-06-01' }),
    );
    data.stays.push(
      stay('s_i', 'IdealLodge', '2027-06-01T15:00', '2027-06-02T11:00', { scenarioId: 'i' }),
      stay('s_a', 'AltLodge', '2027-06-01T15:00', '2027-06-02T11:00', { scenarioId: 'a' }),
    );
    data.activities.push(activity('dinner', '2027-06-01T19:00', 'Cafe'));
    // The check-in sorts at 15:00, but the list pins it below the 19:00 dinner.
    const ideal = live(data, '2027-06-01');
    expect(ideal.stops).toEqual([['Cafe', 'IdealLodge']]);
    expect(ideal.visits.checkIns.map((v) => v.place.label)).toEqual(['IdealLodge']);
    expect(live(data, '2027-06-01', { picks: new Map([['a+i', 'a']]) }).stops).toEqual([
      ['Cafe', 'AltLodge'],
    ]);
  });
});

describe('a Transit that crosses midnight', () => {
  function overnight(options: { midDrive?: boolean; stage?: boolean } = {}): TripData {
    const data = tripData();
    data.routes.push({
      _id: 'r1',
      from: place('p_Origin', 'Origin'),
      to: place('p_Dest', 'Dest'),
      variants: [
        {
          id: 'direct',
          tone: 'direct',
          label: 'Direct',
          places:
            options.stage === false
              ? []
              : [{ kind: 'waypoint', place: place('p_Mid', 'Mid'), travel: { minutes: 150 } }],
          finalTravel: { minutes: options.stage === false ? 210 : 60 },
        },
      ],
      images: [],
    });
    data.transits.push(
      transit('night', 'Origin', 'Dest', {
        departsAt: '2027-06-02T22:00',
        arrivesAt: null,
        routeId: 'r1',
        // Opted in, so these tests see the endpoints cross midnight; the
        // default (endpoints left out) is covered in its own block below.
        showEndpointsOnMap: true,
      }),
    );
    if (options.midDrive) data.activities.push(activity('snack', '2027-06-03T01:00', 'Snack'));
    return data;
  }

  it('reaches both endpoints from either day, and links through both from either day', () => {
    const data = overnight();
    for (const date of ['2027-06-02', '2027-06-03']) {
      const { stops, urls } = live(data, date);
      expect(stops).toEqual([['Origin', 'Dest']]);
      expect(urls).toHaveLength(1);
      expect(param(urls[0], 'origin')).toBe('Origin');
      expect(param(urls[0], 'destination')).toBe('Dest');
    }
  });

  it('never lists a route stage among the map labels, with or without one', () => {
    for (const stage of [true, false]) {
      const { stops } = live(overnight({ midDrive: true, stage }), '2027-06-03');
      expect(stops.flat()).not.toContain('Mid');
      expect(stops).toEqual([['Origin', 'Snack', 'Dest']]);
    }
  });

  it("puts a mid-drive Activity between the Transit's origin and destination, in true clock order", () => {
    expect(live(overnight({ midDrive: true }), '2027-06-03').stops).toEqual([
      ['Origin', 'Snack', 'Dest'],
    ]);
  });
});

describe('route variants that arrive on different days', () => {
  function twoVariants(): TripData {
    const data = tripData();
    data.routes.push({
      _id: 'r1',
      from: place('p_From', 'From'),
      to: place('p_To', 'To'),
      variants: [
        {
          id: 'direct',
          tone: 'direct',
          label: 'Direct',
          places: [],
          finalTravel: { minutes: 100 },
        },
        {
          id: 'scenic',
          tone: 'scenic',
          label: 'Scenic',
          places: [],
          finalTravel: { minutes: 240 },
        },
      ],
      images: [],
    });
    data.transits.push(
      transit('t1', 'From', 'To', {
        departsAt: '2027-06-02T22:00',
        arrivesAt: null,
        routeId: 'r1',
        showEndpointsOnMap: true,
      }),
    );
    return data;
  }

  it("widens the arrival day's map to the full trip only for the variant that spans midnight", () => {
    const data = twoVariants();
    const scenic = live(data, '2027-06-03', { routeVariantIds: new Map([['t1', 'scenic']]) });
    expect(scenic.stops.flat()).toEqual(['From', 'To']);
    // Direct never reaches Jun 3, so nothing on that day belongs to it.
    const direct = live(data, '2027-06-03', { routeVariantIds: new Map([['t1', 'direct']]) });
    expect(direct.stops.flat()).toEqual([]);
  });
});

describe("a routed drive's own endpoints", () => {
  // Lodge -> (drive: Anchorage -> Fairbanks, via one waypoint) -> Hotel. The
  // drive's own from/to are whole cities with real place ids.
  function routedDay(extra: Partial<Transit> = {}): TripData {
    const data = tripData();
    data.stays.push(
      stay('s_out', 'Lodge', '2027-05-30T15:00', '2027-06-02T08:00'),
      stay('s_in', 'Hotel', '2027-06-02T17:00', '2027-06-04T11:00'),
    );
    data.routes.push({
      _id: 'r1',
      from: place('p_Anchorage', 'Anchorage'),
      to: place('p_Fairbanks', 'Fairbanks'),
      variants: [
        {
          id: 'direct',
          tone: 'direct',
          label: 'Direct',
          places: [{ kind: 'waypoint', place: place('p_View', 'View'), travel: { minutes: 120 } }],
          finalTravel: { minutes: 120 },
        },
      ],
      images: [],
    });
    data.transits.push(
      transit('t1', 'Anchorage', 'Fairbanks', {
        departsAt: '2027-06-02T09:00',
        arrivesAt: null,
        routeId: 'r1',
        ...extra,
      }),
    );
    return data;
  }

  it('are left out of every map, link, marker and drive-total by default', () => {
    const { stops, urls, segments, nodes } = live(routedDay(), '2027-06-02');
    expect(stops).toEqual([['Lodge', 'Hotel']]);
    expect(urls).toHaveLength(1);
    expect(param(urls[0], 'origin')).toBe('Lodge');
    expect(param(urls[0], 'waypoints')).toBe('View');
    expect(param(urls[0], 'destination')).toBe('Hotel');
    expect(segments.map((s) => `${s.originId}->${s.destinationId}`)).toEqual([
      'p_Lodge->p_View',
      'p_View->p_Hotel',
    ]);
    expect(nodes.map((n) => n.split(':').slice(0, 2).join(':'))).toEqual([
      'stay:p_Lodge',
      'transit-stage:p_View',
      'stay:p_Hotel',
    ]);
  });

  it('number a waypoint but not a via, which stays on the route', () => {
    const data = routedDay();
    data.routes[0].variants.push({
      id: 'scenic',
      tone: 'scenic',
      label: 'Scenic',
      places: [
        { kind: 'waypoint', place: place('p_View', 'View'), travel: { minutes: 120 } },
        { kind: 'via', place: place('p_Pass', 'Pass'), travel: { minutes: 30 } },
      ],
      finalTravel: { minutes: 120 },
    });
    const { visits, nodes } = live(data, '2027-06-02', {
      routeVariantIds: new Map([['t1', 'scenic']]),
    });
    expect(nodes.map((n) => n.split(':').slice(0, 2).join(':'))).toContain('transit-stage:p_Pass');
    expect(mapPinNumbers(visits).size).toBe(3);
    const stops = numberedMapStops(visits);
    expect(stops.find((s) => s.stop.place.label === 'Pass')?.numbers).toEqual([]);
    expect(stops.find((s) => s.stop.place.label === 'View')?.numbers).toHaveLength(1);
  });

  it('are included when the Transit opts in', () => {
    const { stops, segments } = live(routedDay({ showEndpointsOnMap: true }), '2027-06-02');
    expect(stops).toEqual([['Lodge', 'Anchorage', 'Fairbanks', 'Hotel']]);
    expect(segments.map((s) => `${s.originId}->${s.destinationId}`)).toEqual([
      'p_Lodge->p_Anchorage',
      'p_Anchorage->p_View',
      'p_View->p_Fairbanks',
      'p_Fairbanks->p_Hotel',
    ]);
  });

  it("never drop an unrouted Transit's endpoints", () => {
    const data = routedDay();
    data.transits[0] = transit('t1', 'Anchorage', 'Fairbanks', {
      departsAt: '2027-06-02T09:00',
      arrivesAt: '2027-06-02T13:00',
    });
    expect(live(data, '2027-06-02').stops).toEqual([['Lodge', 'Anchorage', 'Fairbanks', 'Hotel']]);
  });
});

describe('travel segments', () => {
  // A drive Transit's own from/to is routinely a plain label with no resolved
  // place id ("Fairbanks" -> "Copper Center"); the drive must still be totalled,
  // connecting the checkout and check-in stays on either side of it.
  it('totals a drive whose own from/to has no place id, between the checkout and check-in stays', () => {
    const data = tripData();
    data.stays.push(
      stay('test_checkout_stay', 'Origin Lodge', '2027-05-25T15:00', '2027-06-01T11:00'),
      stay('test_checkin_stay', 'Destination Lodge', '2027-06-01T17:00', '2027-06-05T11:00'),
    );
    data.transits.push(
      transit('t1', 'x', 'y', {
        from: place(null, 'Origin Town'),
        to: place(null, 'Destination Town'),
        departsAt: '2027-06-01T12:00',
        arrivesAt: '2027-06-01T16:00',
      }),
    );
    expect(live(data, '2027-06-01').segments).toMatchObject([
      {
        originId: 'p_Origin Lodge',
        destinationId: 'p_Destination Lodge',
        segmentKey: 'segment:stay-test_checkout_stay-2027-06-01->stay-test_checkin_stay-2027-06-01',
      },
    ]);
  });

  // A connection flies on rather than coming back, so it's no excursion to
  // drive around: nothing before the first flight drives to anything after the last.
  it('totals no drive across a connection', () => {
    const data = tripData();
    data.activities.push(
      activity('a_before', '2027-06-01T05:00', 'Home Cafe'),
      activity('a_after', '2027-06-01T15:00', 'Rental Office'),
    );
    data.transits.push(
      transit('f1', 'Home Airport', 'Hub Airport', {
        mode: 'flight',
        departsAt: '2027-06-01T06:15',
        arrivesAt: '2027-06-01T08:37',
      }),
      transit('f2', 'Hub Airport', 'Far Airport', {
        mode: 'flight',
        departsAt: '2027-06-01T09:45',
        arrivesAt: '2027-06-01T13:35',
      }),
    );
    const pairs = live(data, '2027-06-01').segments.map((s) => `${s.originId}>${s.destinationId}`);
    expect(pairs).toEqual(['p_Home Cafe>p_Home Airport', 'p_Far Airport>p_Rental Office']);
  });

  // A stay in progress shows twice, and each of its two cards keys its own leg.
  it('keys a leg from a stay’s morning card, and one back to it at night', () => {
    const data = tripData();
    data.stays.push(stay('s1', 'Lodge', '2027-05-31T17:00', '2027-06-03T11:00'));
    data.activities.push(activity('a1', '2027-06-01T09:00', 'Activity Place'));
    expect(live(data, '2027-06-01').segments.map((s) => s.segmentKey)).toEqual([
      'segment:stay-s1-2027-06-01-morning->activity-a1',
      'segment:activity-a1->stay-s1-2027-06-01',
    ]);
  });
});

// A flight between two airports named by code, each its own resolved place.
const leg = (from: string, to: string, mode = 'flight') => ({
  mode,
  from: place(`p_${from}`, from),
  to: place(`p_${to}`, to),
});

describe('scheduled hops', () => {
  const row = (transit: ReturnType<typeof leg>, phase: 'depart' | 'arrive', at: string) => ({
    transit,
    phase,
    event: { at },
  });
  const first = leg('RSW', 'ORD');
  const firstOut = row(first, 'depart', '2027-06-26T06:15');
  const firstIn = row(first, 'arrive', '2027-06-26T08:37');
  const secondOut = row(leg('ORD', 'ANC'), 'depart', '2027-06-26T09:45');

  it('is no connection out of a flight’s own Depart', () => {
    expect(scheduledHop(firstOut, firstIn)).toBeNull();
  });

  it('shows a flight arriving straight into the next one as a connection', () => {
    expect(scheduledHop(firstIn, secondOut)).toEqual({ kind: 'connection', minutes: 68 });
  });

  it('keeps the drive from a drive’s own Depart', () => {
    expect(
      scheduledHop(row(leg('A', 'B', 'drive'), 'depart', '2027-06-26T06:15'), firstIn),
    ).toBeNull();
  });

  it('keeps the drive once a flight lands, unless the next row is another flight', () => {
    expect(scheduledHop(firstIn, undefined)).toBeNull();
    expect(
      scheduledHop(firstIn, row(leg('ORD', 'X', 'ferry'), 'depart', '2027-06-26T12:00')),
    ).toBeNull();
  });

  it('is no connection back to the start, from another airport, or leaving before it lands', () => {
    // An excursion's return: the time out there isn't a layover.
    expect(scheduledHop(firstIn, row(leg('ORD', 'RSW'), 'depart', '2027-06-26T15:00'))).toBeNull();
    expect(scheduledHop(firstIn, row(leg('MDW', 'ANC'), 'depart', '2027-06-26T11:00'))).toBeNull();
    expect(scheduledHop(firstIn, row(leg('ORD', 'ANC'), 'depart', '2027-06-26T08:30'))).toBeNull();
  });
});

describe('the day list’s hop from each row', () => {
  const at = (id: string | null, label = id ?? 'Somewhere') => ({
    entryPlace: place(id, label),
    exitPlace: place(id, label),
  });
  const boundary = (
    transit: ReturnType<typeof leg>,
    phase: 'depart' | 'arrive',
    time: string,
    id: string | null = phase === 'depart' ? transit.from.id : transit.to.id,
  ) => ({
    ...at(id),
    carried: carriedEnd(phase, transit),
    boundary: { transit, phase, event: { at: time } },
  });
  const spacer = { entryPlace: null, exitPlace: null };
  const toAnc = leg('OTZ', 'ANC');

  it('drives nothing across a flight whose Depart has no place id', () => {
    const rows = [
      at('p_cafe'),
      boundary(toAnc, 'depart', '2027-06-26T09:00', null),
      boundary(toAnc, 'arrive', '2027-06-26T13:00'),
    ];
    expect(rowHop(rows, 0)).toBeNull();
    // Resolved, the flight's Depart is where the drive goes.
    rows[1] = boundary(toAnc, 'depart', '2027-06-26T09:00');
    expect(rowHop(rows, 0)).toMatchObject({ kind: 'travel', to: { id: 'p_OTZ' } });
    // and nothing is driven out of it: the flight carries the party on.
    expect(rowHop(rows, 1)).toBeNull();
  });

  it('finds a connection past a row with no place', () => {
    const rows = [
      boundary(leg('RSW', 'ORD'), 'arrive', '2027-06-26T08:37'),
      spacer,
      boundary(leg('ORD', 'ANC'), 'depart', '2027-06-26T09:45'),
    ];
    expect(rowHop(rows, 0)).toEqual({ kind: 'connection', minutes: 68, next: rows[2] });
  });

  it('has no drive from a row aboard to the flight’s Arrive', () => {
    const rows = [
      boundary(toAnc, 'depart', '2027-06-26T09:00'),
      at('p_meal_aboard'),
      boundary(toAnc, 'arrive', '2027-06-26T13:00'),
    ];
    expect(rowHop(rows, 1)).toBeNull();
  });

  it('walks past a row with no place to the next real one', () => {
    const rows = [at('p_a'), spacer, at(null, 'Fairbanks'), at('p_b')];
    expect(rowHop(rows, 0)).toMatchObject({ kind: 'travel', to: { id: 'p_b' } });
    expect(rowHop([at('p_a'), at('p_a')], 0)).toBeNull();
  });
});

describe('travel around a day trip by air', () => {
  // The list draws the legs at the far end, so the day totals them too.
  it('includes the legs out there, and none across a flight', () => {
    const data = tripData();
    data.activities.push(
      activity('a_bears', '2027-06-01T15:30', 'Bear Viewing'),
      activity('a_dinner', '2027-06-01T19:00', 'Dinner Spot'),
    );
    data.transits.push(
      transit('f1', 'Home', 'Hub', {
        mode: 'flight',
        departsAt: '2027-06-01T06:00',
        arrivesAt: '2027-06-01T08:00',
      }),
      transit('f2', 'Hub', 'Base', {
        mode: 'flight',
        departsAt: '2027-06-01T09:00',
        arrivesAt: '2027-06-01T12:00',
      }),
      transit('out', 'Base', 'Lodge', {
        mode: 'flight',
        departsAt: '2027-06-01T14:00',
        arrivesAt: '2027-06-01T15:00',
      }),
      transit('back', 'Lodge', 'Base', {
        mode: 'flight',
        departsAt: '2027-06-01T17:00',
        arrivesAt: '2027-06-01T18:00',
      }),
    );
    const pairs = live(data, '2027-06-01').segments.map((s) => `${s.originId}>${s.destinationId}`);
    expect(pairs).toEqual([
      'p_Lodge>p_Bear Viewing',
      'p_Bear Viewing>p_Lodge',
      'p_Base>p_Dinner Spot',
    ]);
  });
});

describe('route nodes', () => {
  it('lists every occurrence of a place with a real id, undeduped, each with its row key', () => {
    const data = tripData();
    data.stays.push(stay('s1', 'Lodge', '2027-06-01T15:00', '2027-06-04T11:00'));
    data.activities.push(
      activity('a1', '2027-06-02T10:00', 'Cafe'),
      activity('a2', '2027-06-02T12:00', 'Lodge'),
      activity('a3', '2027-06-02T15:00', 'Cafe'),
    );
    const { nodes } = live(data, '2027-06-02');
    expect(nodes.filter((n) => n.startsWith('activity:p_Cafe'))).toHaveLength(2);
    // The stay in progress closes the day's markers; as a stay it has no row key.
    expect(nodes[0]).toBe('activity:p_Cafe:');
    expect(nodes[nodes.length - 1]).toBe('stay:p_Lodge:2027-06-02T00:00');
  });
});

describe('hops a flight carries', () => {
  const hopsOf = (data: TripData) => {
    const nodes = mapRouteNodes(live(data, '2027-06-02').visits);
    return nodes
      .slice(0, -1)
      .map(
        (n, i) => `${n.place.label}>${nodes[i + 1].place.label}:${isAboardHop(n, nodes[i + 1])}`,
      );
  };
  const flight = (extra: Partial<Transit> = {}) =>
    transit('fly', 'Home', 'Anchorage', {
      mode: 'flight',
      departsAt: '2027-06-02T06:00',
      arrivesAt: '2027-06-02T12:00',
      ...extra,
    });

  it('are not drawn between the flight’s Depart and Arrive', () => {
    const data = tripData();
    data.transits.push(flight());
    expect(hopsOf(data)).toContain('Home>Anchorage:true');
  });

  it('are not drawn to or from an activity aboard', () => {
    const data = tripData();
    data.activities.push(activity('a_lounge', '2027-06-02T09:00', 'Lounge'));
    data.transits.push(flight());
    expect(hopsOf(data)).toEqual(['Home>Lounge:true', 'Lounge>Anchorage:true']);
  });

  it('are not drawn between route stages', () => {
    const data = tripData();
    data.routes.push({
      _id: 'r1',
      from: place('p_Home', 'Home'),
      to: place('p_Anchorage', 'Anchorage'),
      variants: [
        {
          id: 'direct',
          tone: 'direct',
          label: 'Direct',
          places: [
            { kind: 'waypoint', place: place('p_Hub', 'Hub'), travel: { minutes: 60 } },
            { kind: 'waypoint', place: place('p_Stop', 'Stop'), travel: { minutes: 60 } },
          ],
          finalTravel: { minutes: 120 },
        },
      ],
      images: [],
    });
    data.transits.push(flight({ routeId: 'r1', showEndpointsOnMap: true }));
    expect(hopsOf(data)).toEqual(['Home>Hub:true', 'Hub>Stop:true', 'Stop>Anchorage:true']);
  });

  it('still draws the drive from where it lands, and a drive’s own legs', () => {
    const data = tripData();
    data.activities.push(activity('a_rental', '2027-06-02T14:00', 'Rental Center'));
    data.transits.push(
      flight(),
      transit('drive', 'Rental Center', 'Lodge', {
        departsAt: '2027-06-02T15:00',
        arrivesAt: '2027-06-02T17:00',
      }),
    );
    const hops = hopsOf(data);
    expect(hops).toContain('Anchorage>Rental Center:false');
    expect(hops).toContain('Rental Center>Lodge:false');
  });
});

describe('map stops across time zones', () => {
  const zoned = (label: string, timeZone: string) => ({
    place: { id: `p_${label}`, label, timeZone },
  });

  it('lists a scenario box’s stops in the order they happen, each on its own clock', () => {
    const data = tripData();
    data.scenarios.push(scenario('i', 'ideal'), scenario('a', 'alternate'));
    data.activities.push(
      // 11:00 at the canyon (17:00 UTC) comes before 10:30 in Page (17:30 UTC).
      activity('page_lunch', '2027-06-01T10:30', null, {
        scenarioId: 'i',
        ...zoned('Page', 'America/Phoenix'),
      }),
      activity('canyon_tour', '2027-06-01T11:00', null, {
        scenarioId: 'i',
        ...zoned('Canyon', 'America/Denver'),
      }),
      activity('alt', '2027-06-01T09:00', 'Elsewhere', { scenarioId: 'a' }),
    );
    const { visits } = live(data, '2027-06-01');
    const ids = visits.rest.map((v) => (v.kind === 'activity' ? v.activity._id : v.kind));
    expect(ids).toEqual(['canyon_tour', 'page_lunch']);
  });
});

// A travel choice is saved under the key the day list gives the leg, and the
// header total and the map have to look it up under that one.
describe('the key of a leg, as the day list saves a choice for it', () => {
  const keys = (data: TripData) => live(data, '2027-06-02').segments.map((s) => s.segmentKey);

  it('leaves from the last of several rows at one place, and arrives at the first', () => {
    const data = tripData();
    data.activities.push(
      activity('hike', '2027-06-02T09:00', 'lodge'),
      activity('tour', '2027-06-02T13:00', 'lodge'),
      activity('dinner', '2027-06-02T18:00', 'town'),
      activity('show', '2027-06-02T20:00', 'town'),
    );
    expect(keys(data)).toEqual(['segment:activity-tour->activity-dinner']);
  });

  it('names an end inside a plan section by the section when the other end is outside it', () => {
    const data = tripData();
    data.scenarios.push(scenario('plan', 'ideal'));
    data.activities.push(
      activity('breakfast', '2027-06-02T07:00', 'cafe'),
      activity('walk', '2027-06-02T09:00', 'trail', { scenarioId: 'plan' }),
      activity('swim', '2027-06-02T11:00', 'lake', { scenarioId: 'plan' }),
      activity('dinner', '2027-06-02T18:00', 'town'),
    );
    // a section's key, as saved ones read: its plans' group and the date
    const section = 'box-plan-2027-06-02';
    expect(keys(data)).toEqual([
      `segment:activity-breakfast->${section}`,
      'segment:activity-walk->activity-swim',
      `segment:${section}->activity-dinner`,
    ]);
  });
});

// The map draws its own line from place to place, and takes each one's travel
// mode from the day list's leg between the same places.
describe('the list’s key for a line on the map', () => {
  const leg = (originId: string, destinationId: string, segmentKey: string) => ({
    originId,
    destinationId,
    segmentKey,
  });

  it('is the leg between the same two places, in that direction', () => {
    const keyOf = legKeyFinder([leg('a', 'b', 'out'), leg('b', 'a', 'back')]);
    expect([keyOf('b', 'a'), keyOf('a', 'b'), keyOf('a', 'c')]).toEqual(['back', 'out', undefined]);
  });

  it('goes leg by leg through a trip made twice', () => {
    const keyOf = legKeyFinder([leg('a', 'b', 'first'), leg('a', 'b', 'second')]);
    expect([keyOf('a', 'b'), keyOf('a', 'b')]).toEqual(['first', 'second']);
  });
});

describe('a cruise day with two ship calls', () => {
  // Ashore at one dock in the morning, all aboard, then a second port that
  // afternoon; an excursion ashore at each.
  const cruiseDay = (...extra: Activity[]) => {
    const data = tripData();
    data.stays.push(
      stay('ship', 'Ship', '2027-06-01T15:00', '2027-06-04T08:00', {
        ...shipStay('Ship'),
        portCalls: [
          {
            kind: 'port',
            place: place('p_DockA', 'DockA'),
            arrivesAt: '2027-06-02T07:00',
            departsAt: '2027-06-02T12:00',
          },
          {
            kind: 'port',
            place: place('p_DockB', 'DockB'),
            arrivesAt: '2027-06-02T15:00',
            departsAt: '2027-06-02T20:00',
          },
        ],
      }),
    );
    data.activities.push(
      activity('tourA', '2027-06-02T08:00', 'TourA'),
      activity('tourB', '2027-06-02T16:00', 'TourB'),
      ...extra,
    );
    return live(data, '2027-06-02');
  };

  it('drives only between each dock and its own excursion, never dock to dock', () => {
    // A sight seen from the deck between the calls is reached by the ship too.
    const { segments } = cruiseDay(activity('deck', '2027-06-02T13:00', 'Fjord'));
    expect(segments.map((s) => `${s.originId}>${s.destinationId}`)).toEqual([
      'p_DockA>p_TourA',
      'p_TourA>p_DockA',
      'p_DockB>p_TourB',
      'p_TourB>p_DockB',
    ]);
  });

  it('maps each call as its own run, the ship carrying the party between them', () => {
    const { stops, visits } = cruiseDay();
    expect(stops).toEqual([
      ['DockA', 'TourA', 'DockA'],
      ['DockB', 'TourB', 'DockB'],
    ]);
    const nodes = mapRouteNodes(visits);
    const allAboard = nodes.findIndex((n) => n.ref.kind === 'port' && n.ref.phase === 'depart');
    expect(isAboardHop(nodes[allAboard], nodes[allAboard + 1])).toBe(true);
    expect(isAboardHop(nodes[0], nodes[1])).toBe(false);
  });

  it('numbers each dock row on the map', () => {
    const numbers = mapPinNumbers(cruiseDay().visits);
    expect([...numbers.keys()]).toEqual([
      'port-ship-arrive-2027-06-02T07:00',
      'activity-tourA',
      'port-ship-depart-2027-06-02T12:00',
      'port-ship-arrive-2027-06-02T15:00',
      'activity-tourB',
      'port-ship-depart-2027-06-02T20:00',
    ]);
  });
});

describe('ship-call rows that touch', () => {
  it('keeps a call ending the minute the next begins as two rows', () => {
    const data = tripData();
    data.stays.push(
      stay('ship', 'Ship', '2027-06-01T15:00', '2027-06-04T08:00', {
        ...shipStay('Ship'),
        portCalls: [
          {
            kind: 'scenic',
            place: place('p_Fjord', 'Fjord'),
            arrivesAt: '2027-06-02T09:00',
            departsAt: '2027-06-02T11:00',
          },
          {
            kind: 'port',
            place: place('p_Dock', 'Dock'),
            arrivesAt: '2027-06-02T11:00',
            departsAt: '2027-06-02T17:00',
          },
        ],
      }),
    );
    expect(mapPinNumbers(live(data, '2027-06-02').visits).size).toBe(4);
  });
});

describe('a ship call in port overnight', () => {
  // Ashore 20:00 one evening, all aboard 16:00 the next afternoon; a dinner
  // ashore the first night and a tour the next morning.
  const overnight = () => {
    const data = tripData();
    data.stays.push(
      stay('ship', 'Ship', '2027-06-01T15:00', '2027-06-04T08:00', {
        ...shipStay('Ship'),
        portCalls: [
          {
            kind: 'port',
            place: place('p_Dock', 'Dock'),
            arrivesAt: '2027-06-02T20:00',
            departsAt: '2027-06-03T16:00',
          },
        ],
      }),
    );
    data.activities.push(
      activity('dinner', '2027-06-02T20:30', 'Bistro'),
      activity('tour', '2027-06-03T09:00', 'Tour'),
    );
    return data;
  };
  const legs = (date: string) =>
    live(overnight(), date).segments.map((s) => `${s.originId}>${s.destinationId}`);

  it('comes back to the dock the first night and leaves from it the next morning', () => {
    expect(legs('2027-06-02')).toEqual(['p_Dock>p_Bistro', 'p_Bistro>p_Dock']);
    expect(legs('2027-06-03')).toEqual(['p_Dock>p_Tour', 'p_Tour>p_Dock']);
  });

  it('gives no overnight dock to a call without a printed departure, in the list or on the map', () => {
    const data = overnight();
    data.stays[0].portCalls![0].departsAt = null;
    const second = live(data, '2027-06-03');
    expect(second.segments).toEqual([]);
    expect(second.stops).toEqual([['Tour']]);
  });

  it('takes a plan’s own cruise stay to the dock too', () => {
    const data = overnight();
    data.scenarios.push(scenario('dry', 'ideal'), scenario('wet', 'alternate'));
    data.stays[0].scenarioId = 'dry';
    data.activities.find((a) => a._id === 'tour')!.scenarioId = 'dry';
    expect(live(data, '2027-06-03').stops).toEqual([['Dock', 'Tour', 'Dock']]);
  });

  it('maps the dock at both ends of each day ashore, numbering only its own rows', () => {
    const second = live(overnight(), '2027-06-03');
    expect(second.stops).toEqual([['Dock', 'Tour', 'Dock']]);
    expect([...mapPinNumbers(second.visits).keys()]).toEqual([
      'activity-tour',
      'port-ship-depart-2027-06-03T16:00',
    ]);
    expect(live(overnight(), '2027-06-02').stops).toEqual([['Dock', 'Bistro', 'Dock']]);
  });
});

describe('an onboard stay on the map', () => {
  // Boards at one dock on 06-01, off at another on 06-04. A lodging's check-in and
  // check-out are the day's edges; boarding and getting off happen when they do.
  const aboard = (
    sailing = shipStay('Ship', {
      boardAt: place('p_Dock', 'Dock'),
      leaveAt: place('p_Pier', 'Pier'),
    }),
  ) => {
    const data = tripData();
    data.stays.push(stay('ship', 'Ship', '2027-06-01T15:00', '2027-06-04T08:00', sailing));
    return data;
  };
  const lodged = () => {
    const data = tripData();
    data.stays.push(stay('inn', 'Inn', '2027-06-01T15:00', '2027-06-04T08:00'));
    return data;
  };

  it('numbers the check in at where it boards, among the day’s plans, not at its end', () => {
    const onboard = aboard();
    onboard.activities.push(activity('late', '2027-06-01T18:00', 'Cafe'));
    const lodging = lodged();
    lodging.activities.push(activity('late', '2027-06-01T18:00', 'Cafe'));
    // Boarding at 15:00 comes before the 18:00 café; a lodging's check-in always last.
    expect(live(onboard, '2027-06-01').nodes.map((n) => n.split(':')[1])).toEqual([
      'p_Dock',
      'p_Cafe',
    ]);
    expect(live(lodging, '2027-06-01').nodes.map((n) => n.split(':')[1])).toEqual([
      'p_Cafe',
      'p_Inn',
    ]);
  });

  it('numbers the check out at where it leaves, among the day’s plans, not at the start', () => {
    const onboard = aboard();
    onboard.activities.push(activity('early', '2027-06-04T06:00', 'Cafe'));
    const lodging = lodged();
    lodging.activities.push(activity('early', '2027-06-04T06:00', 'Cafe'));
    expect(live(onboard, '2027-06-04').nodes.map((n) => n.split(':')[1])).toEqual([
      'p_Cafe',
      'p_Pier',
    ]);
    expect(live(lodging, '2027-06-04').nodes.map((n) => n.split(':')[1])).toEqual([
      'p_Inn',
      'p_Cafe',
    ]);
  });

  it('gives the nights between no place, no pin and no stop', () => {
    const data = aboard();
    data.activities.push(activity('deck', '2027-06-02T10:00', 'Fjord'));
    const { visits, nodes } = live(data, '2027-06-02');
    expect(nodes.map((n) => n.split(':')[1])).toEqual(['p_Fjord']);
    expect([...mapPinNumbers(visits).keys()].filter((id) => id.includes('stay'))).toEqual([]);
  });
});
