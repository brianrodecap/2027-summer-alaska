import { describe, expect, it } from 'vitest';

import {
  type AreaLookups,
  entryPoint,
  markAreaVias,
  markRoute,
  pathCrosses,
  routeAreaVias,
  viaKey,
  type ViaRouting,
} from './areaVias';
import { PartlyOffline } from './asyncCache';
import { eitherWay, parseRoadPoint, roadPointId } from './roadPoint';
import { buildDirectionsUrl, routeStop } from './tripModel';
import type { Route, TripData } from './types';

const box = { south: 1, west: 1, north: 2, east: 2 };
const line = (...points: [number, number][]) => points.map(([lat, lng]) => ({ lat, lng }));

const route: Route = {
  _id: 'r',
  from: { id: 'start', label: 'Start' },
  to: { id: 'end', label: 'End' },
  images: [],
  variants: [
    {
      id: 'v',
      tone: 'scenic',
      label: 'By the city',
      places: [{ kind: 'via', place: { id: 'city', label: 'City' }, travel: { minutes: 60 } }],
      finalTravel: { minutes: 60 },
    },
  ],
};

const lookups = (path: ReturnType<typeof line>, isArea = true): AreaLookups => ({
  area: async () => (isArea ? box : null),
  path: async () => path,
});

describe('pathCrosses', () => {
  it('counts a stretch that crosses between two points outside', () => {
    expect(pathCrosses(line([0, 1.5], [3, 1.5]), box)).toBe(true);
  });

  it('is false for a road that goes by', () => {
    expect(pathCrosses(line([0, 0], [3, 0], [3, 3]), box)).toBe(false);
    expect(pathCrosses(line([0, 1.5], [1.5, 3]), box)).toBe(false);
  });
});

describe('routeAreaVias', () => {
  const through = line([0, 1.5], [3, 1.5]);

  it('is an area the road runs through anyway', async () => {
    expect((await routeAreaVias([route], lookups(through))).get(viaKey('r', 'v', 0))?.passed).toBe(
      true,
    );
  });

  it('keeps a via the road goes elsewhere without', async () => {
    const routing = await routeAreaVias([route], lookups(line([0, 0], [3, 0])));
    expect(routing.get(viaKey('r', 'v', 0))).toEqual({ passed: false, point: null });
  });

  it('keeps a via that is a point', async () => {
    expect((await routeAreaVias([route], lookups(through, false))).size).toBe(0);
  });

  it('keeps a via it can’t look up', async () => {
    const failing: AreaLookups = {
      ...lookups(through),
      area: async () => {
        throw new Error('no key');
      },
    };
    expect((await routeAreaVias([route], failing)).size).toBe(0);
  });

  // Two city vias: the road straight from start to end runs through `city` only.
  const two: Route = {
    ...route,
    variants: [
      {
        ...route.variants[0],
        places: ['city', 'other'].map((id) => ({
          kind: 'via' as const,
          place: { id, label: id },
          travel: { minutes: 30 },
        })),
      },
    ],
  };
  const away = { south: 5, west: 5, north: 6, east: 6 };
  const twoCities: AreaLookups = {
    area: async (id) => (id === 'city' ? box : away),
    // Only the road by way of `other` misses `city`.
    path: async (from, to) => (from === 'other' || to === 'other' ? line([0, 0], [6, 0]) : through),
  };

  it('judges a via against the road as the others leave it', async () => {
    const routing = await routeAreaVias([two], twoCities);
    expect([...routing.values()].filter((via) => via.passed)).toEqual([]);
  });

  it('hands back what it found when another route has no connection', async () => {
    const lost: AreaLookups = {
      ...lookups(through),
      area: async (id) => {
        if (id === 'other') throw new TypeError('Failed to fetch');
        return box;
      },
    };
    const error: unknown = await routeAreaVias([route, { ...two, _id: 's' }], lost).catch((e) => e);
    expect(error).toBeInstanceOf(PartlyOffline);
    expect([...(error as PartlyOffline<ViaRouting>).value.keys()]).toEqual([viaKey('r', 'v', 0)]);
  });

  // The way to the city comes up from the south and stops at its center.
  const toCity: AreaLookups = {
    area: async () => box,
    path: async (_, to) => (to === 'city' ? line([0, 1.5], [1.5, 1.5]) : line([0, 0], [3, 0])),
  };

  it('steers a via off the road by where the way to it reaches the town', async () => {
    const routing = await routeAreaVias([route], toCity);
    const point = roadPointId({ lat: 1, lng: 1.5, heading: 0 });
    expect(routing.get(viaKey('r', 'v', 0))).toEqual({ passed: false, point });
    const data = markAreaVias({ routes: [route] } as TripData, routing);
    expect(data.routes[0].variants[0].places[0].routeBy).toBe(point);
    expect(route.variants[0].places[0].routeBy).toBeUndefined();
  });

  // `city` steers the road; the way on from its center runs through `next`, the way on
  // from the point where the road reaches it doesn't.
  it('counts a town as passed only on the road actually routed', async () => {
    const two: Route = {
      ...route,
      variants: [
        {
          ...route.variants[0],
          places: ['city', 'next'].map((id) => ({
            kind: 'via' as const,
            place: { id, label: id },
            travel: { minutes: 30 },
          })),
        },
      ],
    };
    const north = { south: 5, west: 1, north: 6, east: 2 };
    const found = await routeAreaVias([two], {
      area: async (id) => (id === 'city' ? box : north),
      path: async (from, to) => {
        if (to === 'city') return line([0, 1.5], [1.5, 1.5]);
        return from === 'city' ? line([1.5, 1.5], [7, 1.5]) : line([0, 0], [3, 0]);
      },
    });
    expect(found.get(viaKey('r', 'v', 1))?.passed).toBe(false);
  });

  it('leaves a passed town out of the days but keeps its map on the road', async () => {
    const routing = await routeAreaVias([route], lookups(through));
    expect(markRoute(route, routing, 'days').variants[0].places[0].routeBy).toBeNull();
    expect(markRoute(route, routing, 'map').variants[0].places[0].routeBy).toBe(
      roadPointId({ lat: 1, lng: 1.5, heading: 0 }),
    );
  });
});

describe('a drive the other way', () => {
  it('keeps the spot and drops the heading', () => {
    const spot = roadPointId({ lat: 1, lng: 1.5, heading: 45 });
    expect(parseRoadPoint(eitherWay(spot))).toEqual({ lat: 1, lng: 1.5, heading: null });
    expect(eitherWay('p_city')).toBe('p_city');
  });
});

describe('entryPoint', () => {
  it('heads the way the road is going', () => {
    expect(entryPoint(line([1.5, 3], [1.5, 1.5]), box)).toEqual({
      lat: 1.5,
      lng: 2,
      heading: 270,
    });
  });

  it('has none for a road that starts in town or never gets there', () => {
    expect(entryPoint(line([1.5, 1.5], [3, 3]), box)).toBeNull();
    expect(entryPoint(line([0, 0], [3, 0]), box)).toBeNull();
  });
});

describe('a Google Maps link', () => {
  it('names a road point by its spot and drops the ids that no longer line up', () => {
    const spot = roadPointId({ lat: 1, lng: 1.5, heading: 0 });
    const url = new URL(
      buildDirectionsUrl(null, routeStop({ id: 'end', label: 'End' })!, [
        routeStop({ id: spot, label: 'City' })!,
      ]),
    );
    expect(url.searchParams.get('waypoints')).toBe('1,1.5');
    expect(url.searchParams.has('waypoint_place_ids')).toBe(false);
    expect(url.searchParams.get('destination_place_id')).toBe('end');
  });
});
