// The Google Maps link a drive line or the day's travel total opens: through as many
// of the day's next stops as one link holds. Pure.
import type { TravelLeg } from './listHops';
import { buildDirectionsUrl, MAX_ROUTE_WAYPOINTS, routeStop } from './tripModel';
import type { TravelMode } from './types';

type ModeOf = (leg: TravelLeg) => TravelMode;

// Where a link starts: where the reader is, or where its first leg begins (for
// planning, away from the road).
export type MapsOrigin = 'reader' | 'leg';

// How far the link that starts with the leg at `at` gets: the index after the last leg
// it takes in. It takes in each leg after it that carries straight on: one starting where the last ended, by the same mode. It ends
// where the party boards a flight, ferry or bus, even one that comes back to the same
// stop. Public transit takes no stops on the way, so it is that one leg.
function chainEnd(legs: TravelLeg[], at: number, modeOf: ModeOf): number {
  const first = legs[at];
  if (!first) return at;
  const mode = modeOf(first);
  let i = at + 1;
  for (; mode !== 'TRANSIT' && i < legs.length; i++) {
    const leg = legs[i];
    if (i - at > MAX_ROUTE_WAYPOINTS || legs[i - 1].boards) break;
    if (leg.originId !== legs[i - 1].destinationId || modeOf(leg) !== mode) break;
  }
  return i;
}

// The link that starts with the leg at `at`.
function mapsUrl(legs: TravelLeg[], at: number, modeOf: ModeOf, origin: MapsOrigin): string | null {
  const first = legs[at];
  if (!first) return null;
  const mode = modeOf(first);
  const places = legs.slice(at, chainEnd(legs, at, modeOf)).map((leg) => leg.to);
  const stops = places.flatMap((place) => routeStop(place) ?? []);
  const destination = stops.pop();
  const start = origin === 'leg' ? routeStop(first.from) : null;
  return destination ? buildDirectionsUrl(start, destination, stops, mode) : null;
}

// Each leg's link, by the key of its line.
export function mapsLinks(
  legs: TravelLeg[],
  modeOf: ModeOf,
  origin: MapsOrigin,
): ReadonlyMap<string, string> {
  return new Map(
    legs.flatMap((leg, at) => {
      const url = mapsUrl(legs, at, modeOf, origin);
      return url ? [[leg.segmentKey, url]] : [];
    }),
  );
}

// The link for what is left of the day: from the first leg after the last finished
// row (`finished`, the now-line's; null off today, where the day is whole).
export function nextMapsUrl(
  legs: TravelLeg[],
  finished: ReadonlySet<string> | null,
  modeOf: ModeOf,
  origin: MapsOrigin,
): string | null {
  const done = finished
    ? legs.reduce((last, leg, i) => (finished.has(leg.arrivalKey) ? i : last), -1)
    : -1;
  return mapsUrl(legs, done + 1, modeOf, origin);
}

// The link from where the reader is to where the last leg ends: through the stops
// before it where one link holds them all, else straight there. Straight there is a
// drive if any of the way is, so a long drive ending on foot isn't offered as a walk.
export function mapsUrlTo(legs: TravelLeg[], modeOf: ModeOf): string | null {
  if (chainEnd(legs, 0, modeOf) === legs.length) return mapsUrl(legs, 0, modeOf, 'reader');
  const drives = legs.some((leg) => modeOf(leg) === 'DRIVE');
  const straight: ModeOf = drives ? () => 'DRIVE' : modeOf;
  return mapsUrl(legs.slice(-1), 0, straight, 'reader');
}
