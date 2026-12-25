import { describe, expect, it } from 'vitest';

import { dayDriveStrip, driveStrip, labelledMarks, type StripTransit } from './driveStrip';
import { orderInstant } from './tripModel';
import type { Route, RouteStage } from './types';

// No zones anywhere: every time reads as plain wall clock.
const CLOCK = { at: [], zone: [] };
const place = (label: string) => ({ id: null, label });
const stage = (
  label: string,
  key: string,
  leavesAt: string,
  kind: 'waypoint' | 'via',
): RouteStage => ({
  kind,
  key,
  zone: null,
  leavesAt,
  placeId: null,
  place: place(label),
});
const travel = (minutes: number, miles: number) => ({ minutes, miles });

const route: Pick<Route, 'variants'> = {
  variants: [
    {
      id: 'direct',
      tone: 'direct',
      label: 'Direct',
      places: [
        { kind: 'waypoint', place: place('Sign'), travel: travel(60, 60) },
        { kind: 'via', place: place('Bend'), travel: travel(30, 20) },
      ],
      finalTravel: travel(60, 20),
    },
  ],
};

const transit: StripTransit = {
  routeId: 'r',
  departsAt: '2027-06-29T06:00',
  from: place('A'),
  to: place('B'),
  routeInfo: {
    selectedId: 'direct',
    resolvedArrivesAt: '2027-06-29T09:00',
    resolvedArrivesZone: null,
    variants: [
      {
        id: 'direct',
        tone: 'direct',
        label: 'Direct',
        arrivesAt: '2027-06-29T09:00',
        arrivesZone: null,
        // 60 min drive, a 30 min stop at the Sign, 30 min on to the via, 60 min to B.
        stages: [
          stage('Sign', '2027-06-29T07:00', '2027-06-29T07:30', 'waypoint'),
          stage('Bend', '2027-06-29T08:00', '2027-06-29T08:00', 'via'),
        ],
      },
    ],
  },
};

const at = (hhmm: string) => orderInstant({ at: `2027-06-29T${hhmm}`, zone: null }, CLOCK);

describe('driveStrip', () => {
  const strip = driveStrip(transit, route, CLOCK)!;

  it('totals the variant’s stored miles and driving time, stops not counted', () => {
    expect(strip.miles).toBe(100);
    expect(strip.drivingMinutes).toBe(150);
  });

  it('marks the ends and the waypoints by distance, and not the vias', () => {
    expect(strip.marks.map((m) => [m.label, m.fraction])).toEqual([
      ['A', 0],
      ['Sign', 0.6],
      ['B', 1],
    ]);
  });

  it('reads progress from the clock: holds through a stop, ends at 1', () => {
    expect(strip.progressAt(at('05:00'))).toBe(0);
    expect(strip.progressAt(at('07:00'))).toBeCloseTo(0.6);
    expect(strip.progressAt(at('07:15'))).toBeCloseTo(0.6);
    expect(strip.progressAt(at('08:30'))).toBeCloseTo(0.9);
    expect(strip.progressAt(at('10:00'))).toBe(1);
  });

  it('draws in the selected variant’s colour, and reads its own arrival', () => {
    expect(strip.colorIndex).toBe(0);
    expect(strip.arrivesAt).toBe('2027-06-29T09:00');
  });

  it('has no strip when the selection is unknown, the route changed, or a leg has no distance', () => {
    const info = transit.routeInfo!;
    expect(
      driveStrip({ ...transit, routeInfo: { ...info, selectedId: 'x' } }, route, CLOCK),
    ).toBeNull();
    const longer = {
      variants: [
        {
          ...route.variants[0],
          places: [...route.variants[0].places, route.variants[0].places[0]],
        },
      ],
    };
    expect(driveStrip(transit, longer, CLOCK)).toBeNull();
    const gap = { variants: [{ ...route.variants[0], finalTravel: { minutes: 60, miles: 0 } }] };
    expect(driveStrip(transit, gap, CLOCK)).toBeNull();
    const [first, second] = route.variants[0].places;
    const midGap = {
      variants: [
        { ...route.variants[0], places: [first, { ...second, travel: { minutes: 30, miles: 0 } }] },
      ],
    };
    expect(driveStrip(transit, midGap, CLOCK)).toBeNull();
    const shorter = { variants: [{ ...route.variants[0], places: [first] }] };
    expect(driveStrip(transit, shorter, CLOCK)).toBeNull();
  });

  it('has no strip without a route, or a route with no distance', () => {
    expect(driveStrip({ ...transit, routeInfo: null }, route, CLOCK)).toBeNull();
    expect(driveStrip(transit, undefined, CLOCK)).toBeNull();
    const flat = { variants: [{ ...route.variants[0], places: [], finalTravel: travel(10, 0) }] };
    expect(driveStrip(transit, flat, CLOCK)).toBeNull();
  });

  it('has no strip when nothing is marked between the ends', () => {
    const viaOnly = {
      variants: [
        {
          ...route.variants[0],
          places: [{ kind: 'via' as const, place: place('Bend'), travel: travel(30, 20) }],
          finalTravel: travel(60, 20),
        },
      ],
    };
    const [info] = transit.routeInfo!.variants;
    const viaTransit: StripTransit = {
      ...transit,
      routeInfo: {
        ...transit.routeInfo!,
        variants: [
          { ...info, stages: [stage('Bend', '2027-06-29T07:00', '2027-06-29T07:00', 'via')] },
        ],
      },
    };
    expect(driveStrip(viaTransit, viaOnly, CLOCK)).toBeNull();
    expect(driveStrip(transit, route, CLOCK)).not.toBeNull();
  });
});

describe('dayDriveStrip', () => {
  const routes = [{ _id: 'r', ...route }];
  const drive = { ...transit, mode: 'drive' as const };

  it('takes the drive that departs first, not the first listed', () => {
    const later = { ...drive, departsAt: '2027-06-29T12:00' };
    const first = dayDriveStrip([later, drive], routes, CLOCK)!;
    expect(first.departsAt).toBe('2027-06-29T06:00');
  });

  it('skips what is not a routed drive', () => {
    expect(dayDriveStrip([{ ...drive, mode: 'flight' }], routes, CLOCK)).toBeNull();
    expect(dayDriveStrip([{ ...drive, routeId: null }], routes, CLOCK)).toBeNull();
    expect(dayDriveStrip([drive], [], CLOCK)).toBeNull();
  });
});

describe('labelledMarks', () => {
  const mark = (fraction: number, end: 'start' | 'finish' | null = null) => ({
    label: String(fraction),
    at: '',
    fraction,
    end,
  });

  it('names the ends, and a stop only where it has room either side', () => {
    const marks = [
      mark(0, 'start'),
      mark(0.1),
      mark(0.5),
      mark(0.55),
      mark(0.9),
      mark(1, 'finish'),
    ];
    expect(labelledMarks(marks, 0.2).map((m) => m.fraction)).toEqual([0, 0.5, 1]);
  });
});
