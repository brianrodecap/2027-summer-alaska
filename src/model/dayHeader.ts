// A day's header — its location, summary and the places its live
// weather/sunrise/sunset strip reads — derived from the LIVE layout (the
// active scenario branches' rows), so it follows what the reader has
// selected rather than always describing the planned branch.
import { dayKind } from './dayKind';
import { stayName, stayRowPlace } from './stayPlaces';
import { inScope } from './timeline';
import type { TripClock } from './tripModel';
import {
  activeTrackOf,
  dateOnly,
  departure,
  deriveSummary,
  isResolved,
  orderedPlaces,
  orderInstant,
} from './tripModel';
import type { Day, DayRow, EnrichedStay, EnrichedTransit, ScenarioTrack } from './types';
import { isAtSea } from './weather';

// Small readers of "the active branch" out of a live Day's tracks
// (activeTrackOf, tripModel.ts), so none of them re-derives the gating or the
// picks themselves.

// The scenario id the day's active top-level branch resolves to, or null when
// the day has none (no scenario tracks, or every group gated out).
export function resolveActiveScenarioId(day: Pick<Day, 'scenarioTracks'> | null): string | null {
  return day ? (activeTrackOf(day.scenarioTracks)?.scenario._id ?? null) : null;
}

const byId = (a: { _id: string }, b: { _id: string }) =>
  a._id < b._id ? -1 : a._id > b._id ? 1 : 0;

export interface LiveHeaderInput {
  frame: Pick<Day, 'date' | 'leg' | 'legIds' | 'stays' | 'transits'>;
  rows: DayRow[];
  scenarioTracks: ScenarioTrack[];
  activeScenarioIds: ReadonlySet<string>;
  transits: Iterable<EnrichedTransit>; // every trip transit — for "who arrives here"
  arrivalOf: ReadonlyMap<string, string>; // the selected variant's arrival, per in-scope transit
  clock: TripClock; // the trip's clock, to order times
}

export type LiveHeader = Pick<
  Day,
  'location' | 'sunrisePlace' | 'sunsetPlace' | 'weatherPlace' | 'summary' | 'kind' | 'aboard'
>;

// The stay whose checkout is today but check-in wasn't (only touching this day
// on the way out) is skipped in favor of wherever the day actually ends up.
// When more than one live Stay claims the same night, an unscoped Stay wins
// outright (it happens whichever branch is taken), then the one checked in latest
// (stays sharing a night are read on one clock), then the smaller id: never the
// order of the list.
export function primaryStayOf(date: string, stays: EnrichedStay[]): EnrichedStay | null {
  const eligible = stays.filter(
    (s) => !(dateOnly(s.checkOutAt) === date && dateOnly(s.checkInAt) !== date),
  );
  const unscoped = eligible.filter((s) => !s.scenarioId);
  const [first] = (unscoped.length ? unscoped : eligible).sort(
    (a, b) => (a.checkInAt === b.checkInAt ? 0 : a.checkInAt < b.checkInAt ? 1 : -1) || byId(a, b),
  );
  return first ?? null;
}

// Looked up against every one of the day's legs' Transits, not just the ones
// departing today — a day with nothing else to name itself after still needs
// to know one arrived here. The latest arrival by real time names the day, the
// smaller id on a tie.
export function arrivingTransitOf(
  frame: Pick<Day, 'date' | 'legIds'>,
  transits: Iterable<EnrichedTransit>,
  arrivalOf: ReadonlyMap<string, string>,
  clock: TripClock,
): EnrichedTransit | undefined {
  const legIds = new Set(frame.legIds);
  const arrivals: Array<{ transit: EnrichedTransit; at: number }> = [];
  for (const transit of transits) {
    const arrival = arrivalOf.get(transit._id);
    if (legIds.has(transit.legId) && arrival && dateOnly(arrival) === frame.date) {
      arrivals.push({
        transit,
        at: orderInstant({ at: arrival, zone: transit.to.timeZone ?? null }, clock),
      });
    }
  }
  arrivals.sort((a, b) => b.at - a.at || byId(a.transit, b.transit));
  return arrivals[0]?.transit;
}

// What names the day: the stay it ends in, else where a Transit arrives, else
// where the first one departs, else the leg.
function locationOf(
  leg: Day['leg'],
  primaryStay: EnrichedStay | null,
  arriving: EnrichedTransit | undefined,
  transits: EnrichedTransit[],
  clock: TripClock,
): string {
  const at = (t: EnrichedTransit) => orderInstant(departure(t), clock);
  const [first] = [...transits].sort((a, b) => at(a) - at(b));
  const names = [primaryStay && stayName(primaryStay), arriving?.to.label, first?.from.label];
  return names.find((name) => name) ?? leg.name;
}

// Everything in a day's header except its title (which may borrow a followed
// day's, so it needs every day's layout first — see buildLiveDays).
export function liveHeader(input: LiveHeaderInput): LiveHeader {
  const { frame, rows, scenarioTracks } = input;
  // Only what belongs to no plan or to a picked one: a plan the reader hasn't
  // picked doesn't name, describe or classify the day.
  const live = ({ scenarioId }: { scenarioId: string | null }) =>
    inScope(input.activeScenarioIds, scenarioId);
  const stays = frame.stays.filter(live);
  const transits = frame.transits.filter(live);
  const primaryStay = primaryStayOf(frame.date, stays);
  const arriving = arrivingTransitOf(frame, input.transits, input.arrivalOf, input.clock);
  const location = locationOf(frame.leg, primaryStay, arriving, transits, input.clock);

  // Sunrise/sunset track wherever the day actually starts and ends — the
  // first/last place with a resolvable id in the day's own rows.
  const dayPlaces = orderedPlaces(rows);
  const sunsetPlace = dayPlaces[dayPlaces.length - 1] ?? null;
  const lodging = primaryStay && stayRowPlace(primaryStay, 'Staying');
  return {
    location,
    sunrisePlace: dayPlaces[0] ?? null,
    sunsetPlace,
    // Where you sleep; a stay with no real place (a ship's cabin) or no
    // stay at all leaves where the day ends.
    weatherPlace: isResolved(lodging) ? lodging : sunsetPlace,
    summary: deriveSummary({
      scenarioTracks,
      rows,
      stay: primaryStay,
      location,
    }),
    kind: dayKind({ date: frame.date, scenarioTracks, stays, transits }),
    aboard: isAtSea({ stays }),
  };
}
