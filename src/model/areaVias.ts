// A via that names a town or region asks to go by way of it, not to its center. Where
// the road past it already runs through it, the via keeps its row and its time but is
// no place to route to. Where the road goes elsewhere, it steers as any via does.
// This is for what the days show: a route's stored leg times still go to the via.
import { isOfflineError, memoizeAsync, PartlyOffline } from './asyncCache';
import { type LatLngPoint, lookupRoutePath } from './directions';
import { persisted } from './idbCache';
import { fetchPlaceFields } from './places';
import type { Bounds } from './routePlanner';
import type { Route, RoutePlaceEntry, RouteVariant, TripData } from './types';

const AREA_TYPES = new Set([
  'locality',
  'sublocality',
  'neighborhood',
  'postal_town',
  'administrative_area_level_1',
  'administrative_area_level_2',
  'administrative_area_level_3',
]);

interface AreaFields {
  types?: string[];
  viewport?: {
    low: { latitude: number; longitude: number };
    high: { latitude: number; longitude: number };
  };
}

const cache = new Map<string, Promise<Bounds | null>>();

// The ground a place covers, or null when it is a point to go to.
function getArea(placeId: string): Promise<Bounds | null> {
  return memoizeAsync(cache, placeId, () =>
    persisted(`place-area:v1:${placeId}`, Infinity, async () => {
      const { types, viewport } = await fetchPlaceFields<AreaFields>(placeId, 'types,viewport');
      if (!viewport || !types?.some((t) => AREA_TYPES.has(t))) return null;
      const { low, high } = viewport;
      return {
        south: low.latitude,
        west: low.longitude,
        north: high.latitude,
        east: high.longitude,
      };
    }),
  );
}

// Whether any stretch of a path enters a box: each stretch is clipped against the box's
// sides, so one that crosses between two points outside still counts.
export function pathCrosses(path: LatLngPoint[], box: Bounds): boolean {
  return path.some((a, i) => {
    const b = path[i + 1] ?? a;
    let from = 0;
    let to = 1;
    for (const [start, delta, min, max] of [
      [a.lat, b.lat - a.lat, box.south, box.north],
      [a.lng, b.lng - a.lng, box.west, box.east],
    ]) {
      if (delta === 0) {
        if (start < min || start > max) return false;
        continue;
      }
      const [near, far] = [(min - start) / delta, (max - start) / delta].sort((x, y) => x - y);
      from = Math.max(from, near);
      to = Math.min(to, far);
    }
    return from <= to;
  });
}

// Everything of a route that passedVias reads, to tell when to ask again.
export const viaStops = (route: Route) =>
  [
    route._id,
    route.from.id,
    route.to.id,
    ...route.variants.flatMap((v) => [v.id, ...v.places.map((p) => `${p.kind}:${p.place?.id}`)]),
  ].join(',');

export interface AreaLookups {
  area: (placeId: string) => Promise<Bounds | null>;
  path: (fromId: string, toId: string) => Promise<LatLngPoint[] | null>;
}

const LOOKUPS: AreaLookups = {
  area: getArea,
  path: (fromId, toId) => lookupRoutePath(fromId, toId, 'DRIVE'),
};

export const viaKey = (routeId: string, variantId: string, index: number) =>
  `${routeId}:${variantId}:${index}`;

// The first of the `dropped` vias that the road between the places still routed to, on
// either side of it, doesn't run through. Null when it runs through them all.
async function missedVia(
  route: Route,
  variant: RouteVariant,
  dropped: ReadonlyMap<number, Bounds>,
  path: AreaLookups['path'],
): Promise<number | null> {
  const idAt = (i: number) => (dropped.has(i) ? null : (variant.places[i].place?.id ?? null));
  const ids = [route.from.id, ...variant.places.map((_, i) => idAt(i)), route.to.id];
  for (const [i, area] of dropped) {
    // `ids` has the start ahead of the places, so place i is at i + 1.
    const fromId = ids
      .slice(0, i + 1)
      .reverse()
      .find((id) => id);
    const toId = ids.slice(i + 2).find((id) => id);
    const road = fromId && toId ? await path(fromId, toId) : null;
    if (!road || !pathCrosses(road, area)) return i;
  }
  return null;
}

// The area vias of these routes that the road goes through without being sent there.
// One that can't be looked up stays a via; with no connection this throws what it did
// find, to be asked again.
export async function passedVias(routes: Route[], lookups = LOOKUPS): Promise<Set<string>> {
  const passed = new Set<string>();
  let offline = false;
  const areaOf = async (entry: RoutePlaceEntry) =>
    entry.kind === 'via' && entry.place?.id ? lookups.area(entry.place.id) : null;
  const check = async (route: Route, variant: RouteVariant) => {
    try {
      const areas = await Promise.all(variant.places.map(areaOf));
      const dropped = new Map(areas.flatMap((area, i) => (area ? [[i, area] as const] : [])));
      // A via put back changes the road past the others, so they are all tried again.
      let missed = await missedVia(route, variant, dropped, lookups.path);
      while (missed !== null) {
        dropped.delete(missed);
        missed = await missedVia(route, variant, dropped, lookups.path);
      }
      for (const i of dropped.keys()) passed.add(viaKey(route._id, variant.id, i));
    } catch (err) {
      offline ||= isOfflineError(err);
    }
  };
  await Promise.all(routes.flatMap((route) => route.variants.map((v) => check(route, v))));
  if (offline) throw new PartlyOffline(passed);
  return passed;
}

// The data with those vias marked, for building days from. Never saved.
export function markPassedVias(data: TripData, passed: ReadonlySet<string>): TripData {
  if (!passed.size) return data;
  return {
    ...data,
    routes: data.routes.map((route) => ({
      ...route,
      variants: route.variants.map((variant) => ({
        ...variant,
        places: variant.places.map((entry, i) =>
          passed.has(viaKey(route._id, variant.id, i)) ? { ...entry, passedAnyway: true } : entry,
        ),
      })),
    })),
  };
}
