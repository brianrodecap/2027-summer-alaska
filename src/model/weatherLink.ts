// A deep link into Apple's Weather app for a place, for tapping any weather
// reading (DayWeatherFacts's own rows, PlaceConditionsLine's weather line).
// `weather://` accepts `lat`/`long` query params to open Weather scoped to
// that location, rather than whatever it was already showing.
import type { Coordinates } from './placeCoordinates';

// Only Apple's devices have an app that opens it, so anywhere else there's no
// link: null for any other `userAgent`.
export function weatherAppUrl({ lat, lng }: Coordinates, userAgent: string): string | null {
  return /iPhone|iPad|Macintosh/.test(userAgent) ? `weather://?lat=${lat}&long=${lng}` : null;
}
