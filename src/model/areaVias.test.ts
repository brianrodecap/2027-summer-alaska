import { describe, expect, it } from 'vitest';

import { type AreaLookups, markPassedVias, passedVias, pathCrosses, viaKey } from './areaVias';
import { PartlyOffline } from './asyncCache';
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

describe('passedVias', () => {
  const through = line([0, 1.5], [3, 1.5]);

  it('is an area the road runs through anyway', async () => {
    expect([...(await passedVias([route], lookups(through)))]).toEqual([viaKey('r', 'v', 0)]);
  });

  it('keeps a via the road goes elsewhere without', async () => {
    expect((await passedVias([route], lookups(line([0, 0], [3, 0])))).size).toBe(0);
  });

  it('keeps a via that is a point', async () => {
    expect((await passedVias([route], lookups(through, false))).size).toBe(0);
  });

  it('keeps a via it can’t look up', async () => {
    const failing: AreaLookups = {
      ...lookups(through),
      area: async () => {
        throw new Error('no key');
      },
    };
    expect((await passedVias([route], failing)).size).toBe(0);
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
    expect((await passedVias([two], twoCities)).size).toBe(0);
  });

  it('hands back what it found when another route has no connection', async () => {
    const lost: AreaLookups = {
      ...lookups(through),
      area: async (id) => {
        if (id === 'other') throw new TypeError('Failed to fetch');
        return box;
      },
    };
    const error: unknown = await passedVias([route, { ...two, _id: 's' }], lost).catch((e) => e);
    expect(error).toBeInstanceOf(PartlyOffline);
    expect([...(error as PartlyOffline<Set<string>>).value]).toEqual([viaKey('r', 'v', 0)]);
  });

  it('marks only the passed ones, leaving the data it was given alone', () => {
    const data = { routes: [route] } as TripData;
    const marked = markPassedVias(data, new Set([viaKey('r', 'v', 0)]));
    expect(marked.routes[0].variants[0].places[0].passedAnyway).toBe(true);
    expect(route.variants[0].places[0].passedAnyway).toBeUndefined();
  });
});
