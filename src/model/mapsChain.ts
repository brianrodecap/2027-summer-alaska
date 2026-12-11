// The Google Maps link a drive line or the day's travel total opens: through as many
// of the day's next stops as one link holds. Pure.
import type { TravelLeg } from './listHops';
import { buildDirectionsUrl, MAX_ROUTE_WAYPOINTS, routeStop } from './tripModel';
import type { TravelMode } from './types';

type ModeOf = (leg: TravelLeg) => TravelMode;

// Where a link starts: where the reader is, or where its first leg begins (for
// planning, away from the road).
export type MapsOrigin = 'reader' | 'leg';

// The link that starts with the leg at `at`. It takes in each leg after it that
// carries straight on: one starting where the last ended, by the same mode. It ends
// where the party boards a flight, ferry or bus, even one that comes back to the same
// stop. Public transit takes no stops on the way, so it is that one leg.
function mapsUrl(legs: TravelLeg[], at: number, modeOf: ModeOf, origin: MapsOrigin): string | null {
  const first = legs[at];
  if (!first) return null;
  const mode = modeOf(first);
  const places = [first.to];
  for (let i = at + 1; mode !== 'TRANSIT' && i < legs.length; i++) {
    const leg = legs[i];
    if (places.length > MAX_ROUTE_WAYPOINTS || legs[i - 1].boards) break;
    if (leg.originId !== legs[i - 1].destinationId || modeOf(leg) !== mode) break;
    places.push(leg.to);
  }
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
