// Live National Weather Service alerts (watches/warnings/advisories) for a
// Place, resolved at render time the same way weather.ts resolves live
// forecasts — via the Place's already-cached coordinates (placeCoordinates.ts)
// — and, like weather.ts's own forecast, deliberately never written back into
// the trip's own JSON: this is only ever as of whenever the site happens to
// be open, so it's fetched fresh every visit rather than baked into the data.
//
// NWS's alerts/active endpoint only ever answers "what's active right now"
// (including a watch/advisory issued ahead of an event that hasn't started
// yet) — there's no forecast-alerts endpoint for a future date the way
// Open-Meteo has a forecast window. That's exactly the shape this feature
// wants, though: callers only ever ask for alerts on the real-world today/
// tomorrow (see useDayAlerts), never on some arbitrary future trip date,
// since "is there a watch/warning out" only means something for a day that's
// either happening now or about to.
import { isOfflineError, memoizeAsync, PartlyOffline } from './asyncCache';
import { type Coordinates, coordKey, getCoordinates } from './placeCoordinates';
import { dateOnly, timeLabel } from './tripModel';

export type NwsSeverity = 'Extreme' | 'Severe' | 'Moderate' | 'Minor' | 'Unknown';

export interface NwsAlert {
  id: string;
  event: string;
  headline: string | null;
  severity: NwsSeverity;
  areaDesc: string;
  description: string;
  instruction: string | null;
  effective: string; // ISO timestamp, real offset included (not UTC-normalized like trip dates)
  ends: string; // the same: when the event ends
}

interface NwsAlertFeature {
  id: string;
  properties: {
    event: string;
    headline: string | null;
    severity: NwsSeverity;
    areaDesc: string;
    description: string | null;
    instruction: string | null;
    effective: string;
    expires: string;
    ends: string | null;
  };
}

interface NwsAlertsResponse {
  features: NwsAlertFeature[];
}

// NWS breaks its text into fixed-width lines, which a phone wraps a second time. A
// lone break joins its line to the one before; a blank line, and a line that is indented or
// starts a list item or heading, still break.
const unwrap = (text: string) => text.replace(/(?<=[^\n])\n(?![\n*.\- ])/g, ' ');

// Kept in-memory only, not persisted to localStorage the way weather.ts's
// climate averages are — an active alert can be issued or cancelled at any
// moment, so a cache that survives a page reload risks showing a stale
// warning as still-active. Rounding the point to 2 decimals (~0.7 mile) still
// dedupes the common case (several Day fields resolving to the same place)
// without pretending to more precision than a county-sized alert zone needs.
const alertsCache = new Map<string, Promise<NwsAlert[]>>();

async function fetchAlertsForCoordinates(coords: Coordinates): Promise<NwsAlert[]> {
  const { lat, lng } = coords;
  return memoizeAsync(alertsCache, coordKey(coords), async () => {
    const url = `https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lng.toFixed(4)}`;
    const res = await fetch(url, { headers: { Accept: 'application/geo+json' } });
    // Thrown, so a failure isn't held as "no alerts" for the rest of the visit.
    if (!res.ok) throw new Error(`NWS error ${res.status}`);
    const json = (await res.json()) as NwsAlertsResponse;
    return (json.features ?? []).map((f) => ({
      id: f.id,
      event: f.properties.event,
      headline: f.properties.headline,
      severity: f.properties.severity,
      areaDesc: f.properties.areaDesc,
      description: unwrap(f.properties.description ?? ''),
      instruction: f.properties.instruction && unwrap(f.properties.instruction),
      effective: f.properties.effective,
      // `expires` is when this message lapses; some alerts name no other end.
      ends: f.properties.ends ?? f.properties.expires,
    }));
  });
}

async function getPlaceAlerts(placeId: string): Promise<NwsAlert[]> {
  const coords = await getCoordinates(placeId);
  return fetchAlertsForCoordinates(coords);
}

// Worse-first — the whole point of surfacing these is to lead with whichever
// alert most needs a traveler's attention, same reasoning as AQI_BANDS/
// temperatureColor's own worst-first framing elsewhere in the weather UI.
const SEVERITY_RANK: Record<NwsSeverity, number> = {
  Extreme: 0,
  Severe: 1,
  Moderate: 2,
  Minor: 3,
  Unknown: 4,
};

// Merges every distinct place's active alerts into one worse-first list for
// the day, deduping by NWS's own alert id — the same real-world alert (a
// state-wide winter storm warning, say) commonly covers more than one of a
// day's places at once. Best-effort per place: one failing doesn't blank out the
// others', and one lost to a missing connection throws PartlyOffline with them.
export async function getAlertsForPlaces(placeIds: string[]): Promise<NwsAlert[]> {
  const uniqueIds = [...new Set(placeIds)];
  const settled = await Promise.allSettled(uniqueIds.map(getPlaceAlerts));
  const found = settled.flatMap((o) => (o.status === 'fulfilled' ? o.value : []));
  const alerts = [...new Map(found.map((a) => [a.id, a])).values()].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
  );
  if (settled.some((o) => o.status === 'rejected' && isOfflineError(o.reason))) {
    throw new PartlyOffline(alerts);
  }
  return alerts;
}

// When an alert ends, in words, for a day's list: the time, with the date when it
// isn't that day's.
export function alertEndLabel({ ends }: NwsAlert, date: string): string {
  return timeLabel(ends, dateOnly(ends) !== date);
}
