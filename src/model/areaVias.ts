// A via that names a town or region asks to go by way of it, not to its center. Where
// the road past it already runs through it, the via keeps its row and its time but is
// no place to route to. Where the road goes elsewhere, it is steered by the spot where
// the way to it first reaches the town, which is still on the highway.
// This is for what is shown: a route's stored leg times still go to the center.
import { isOfflineError, memoizeAsync, PartlyOffline } from './asyncCache';
import { type LatLngPoint, lookupRoutePath } from './directions';
import { persisted } from './idbCache';
import { fetchPlaceFields } from './places';
import { type RoadPoint, roadPointId } from './roadPoint';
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

// The part of the stretch from `a` to `b` inside a box, as fractions along it; null
// when none of it is.
function clip(a: LatLngPoint, b: LatLngPoint, box: Bounds): [number, number] | null {
  let from = 0;
  let to = 1;
  for (const [start, delta, min, max] of [
    [a.lat, b.lat - a.lat, box.south, box.north],
    [a.lng, b.lng - a.lng, box.west, box.east],
  ]) {
    if (delta === 0) {
      if (start < min || start > max) return null;
      continue;
    }
    const [near, far] = [(min - start) / delta, (max - start) / delta].sort((x, y) => x - y);
    from = Math.max(from, near);
    to = Math.min(to, far);
  }
  return from <= to ? [from, to] : null;
}

// Whether any stretch of a path enters a box, one that crosses between two points
// outside included.
export function pathCrosses(path: LatLngPoint[], box: Bounds): boolean {
  return path.some((a, i) => clip(a, path[i + 1] ?? a, box) !== null);
}

// Where a path from outside first reaches a box, and which way it is heading there.
// Null for one that starts inside or never gets there.
export function entryPoint(path: LatLngPoint[], box: Bounds): RoadPoint | null {
  if (!path.length || clip(path[0], path[0], box)) return null;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const inside = clip(a, b, box);
    if (!inside) continue;
    const [t] = inside;
    const east = (b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180);
    return {
      lat: a.lat + (b.lat - a.lat) * t,
      lng: a.lng + (b.lng - a.lng) * t,
      heading: ((Math.atan2(east, b.lat - a.lat) * 180) / Math.PI + 360) % 360,
    };
  }
  return null;
}

// Everything of a route that routeAreaVias reads, to tell when to ask again.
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
  points: ReadonlyMap<number, string>,
  path: AreaLookups['path'],
): Promise<number | null> {
  const idAt = (i: number) =>
    dropped.has(i) ? null : (points.get(i) ?? variant.places[i].place?.id ?? null);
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

// How an area via of a route is shown, by viaKey: whether the road goes through the
// town anyway, and the road point on the way there, null where there is none. A via
// that can't be looked up has no entry; with no connection this throws what it did
// find, to be asked again.
export interface ViaRoute {
  passed: boolean;
  point: string | null;
}
export type ViaRouting = ReadonlyMap<string, ViaRoute>;

export async function routeAreaVias(routes: Route[], lookups = LOOKUPS): Promise<ViaRouting> {
  const routing = new Map<string, ViaRoute>();
  let offline = false;
  // Where the road from `fromId` to `toId` reaches a town; null when it can't be said.
  const roadPoint = async (fromId: string | null, toId: string | null, area: Bounds) => {
    try {
      const road = fromId && toId ? await lookups.path(fromId, toId) : null;
      const entered = road && entryPoint(road, area);
      return entered ? roadPointId(entered) : null;
    } catch (err) {
      offline ||= isOfflineError(err);
      return null;
    }
  };
  const areaOf = async (entry: RoutePlaceEntry) =>
    entry.kind === 'via' && entry.place?.id ? lookups.area(entry.place.id) : null;
  const check = async (route: Route, variant: RouteVariant) => {
    try {
      const areas = await Promise.all(variant.places.map(areaOf));
      const dropped = new Map(areas.flatMap((area, i) => (area ? [[i, area] as const] : [])));
      // What each via still routed to is steered by, in driving order: each point is
      // found on the way from the one before it.
      const steer = async () => {
        const points = new Map<number, string>();
        let fromId = route.from.id;
        for (const [i, entry] of variant.places.entries()) {
          const id = entry.place?.id ?? null;
          const area = areas[i];
          if (dropped.has(i)) continue;
          const point = area ? await roadPoint(fromId, id, area) : null;
          if (point) points.set(i, point);
          fromId = point ?? id ?? fromId;
        }
        return points;
      };
      // A town counts as passed only on the road actually routed. A via put back changes
      // that road past the others, so they are all tried again.
      let points = await steer();
      let missed = await missedVia(route, variant, dropped, points, lookups.path);
      while (missed !== null) {
        dropped.delete(missed);
        points = await steer();
        missed = await missedVia(route, variant, dropped, points, lookups.path);
      }
      for (const [i, point] of points)
        routing.set(viaKey(route._id, variant.id, i), { passed: false, point });
      for (const i of areas.keys())
        if (areas[i] && !dropped.has(i) && !points.has(i))
          routing.set(viaKey(route._id, variant.id, i), { passed: false, point: null });
      // What is known already, so that a point that can't be had doesn't lose it.
      for (const i of dropped.keys())
        routing.set(viaKey(route._id, variant.id, i), { passed: true, point: null });
      // A passed town's own point, for a map that keeps its line on the road: found on
      // the way to the next place still routed to.
      const routed = (i: number) =>
        dropped.has(i) ? null : (points.get(i) ?? variant.places[i].place?.id ?? null);
      for (const [i, area] of dropped) {
        const fromId =
          variant.places
            .map((_, j) => routed(j))
            .slice(0, i)
            .reverse()
            .find((id) => id) ?? route.from.id;
        const toId =
          variant.places
            .map((_, j) => routed(j))
            .slice(i + 1)
            .find((id) => id) ?? route.to.id;
        const point = await roadPoint(fromId, toId, area);
        routing.set(viaKey(route._id, variant.id, i), { passed: true, point });
      }
    } catch (err) {
      offline ||= isOfflineError(err);
    }
  };
  await Promise.all(routes.flatMap((route) => route.variants.map((v) => check(route, v))));
  if (offline) throw new PartlyOffline(routing);
  return routing;
}

// A route with its area vias marked for showing, never saved. The days leave a passed
// town out of the routing and steer by the point of any other; a map of the route
// itself steers by the point of both, to keep its one line on the road.
export function markRoute(route: Route, routing: ViaRouting, on: 'days' | 'map'): Route {
  return {
    ...route,
    variants: route.variants.map((variant) => ({
      ...variant,
      places: variant.places.map((entry, i) => {
        const via = routing.get(viaKey(route._id, variant.id, i));
        if (!via) return entry;
        if (via.passed && on === 'days') return { ...entry, routeBy: null };
        return via.point ? { ...entry, routeBy: via.point } : entry;
      }),
    })),
  };
}

export function markAreaVias(data: TripData, routing: ViaRouting): TripData {
  if (!routing.size) return data;
  return { ...data, routes: data.routes.map((route) => markRoute(route, routing, 'days')) };
}
