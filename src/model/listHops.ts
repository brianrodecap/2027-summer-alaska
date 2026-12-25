// What the day list draws between its cards: the travel from each place to the
// next, or the layover between two flights. Pure, like the rest of src/model.
import { type CarriedEnd, carriedEnd, isRideStop, rowHop, type ScheduledHop } from './dayMap';
import { dragIdOf } from './reorder';
import { stayRowPlace } from './stayPlaces';
import {
  activeTrackOf,
  addDaysStr,
  dateOnly,
  portCallUnderway,
  segmentKey,
  shownRows,
  stayNodeKey,
  transitRowPlace,
} from './tripModel';
import type { BoxRow, DayRow, Place, TransitBoundaryRow, TransitRow } from './types';

export const isBoundaryRow = (row: DayRow | TransitRow): row is TransitBoundaryRow =>
  row.type === 'transit' && row.phase !== 'stage';

// The key a list draws the morning card of a stay in progress under, which the
// travel choice for the leg out of it is saved by too.
export const morningCardKey = (stayId: string, date: string) =>
  `${stayNodeKey(stayId, date)}-morning`;

// Which end of a carried leg a card is, if any (carriedEnd).
function rowCarriedEnd(row: Exclude<DayRow, BoxRow>): CarriedEnd | null {
  if (row.type === 'port') return carriedEnd(row.phase, 'ship');
  return row.type === 'transit' ? carriedEnd(row.phase, row.transit) : null;
}

// The place of a card that isn't a scenario box.
function cardPlace(row: Exclude<DayRow, BoxRow>): Place | null {
  if (row.type === 'stay') return stayRowPlace(row.stay, row.relation);
  // A still-open meal's is its selected candidate's, resolved with the timeline.
  return row.type === 'transit' ? transitRowPlace(row) : row.event.place;
}

// A card that isn't a scenario box.
type CardRow = Exclude<DayRow, BoxRow>;

// A scenario box's own first or last card with a place, in the branch on screen,
// walking into a nested box where that comes first or last. So the row before or
// after a box still gets travel to or from whichever end is showing. Never past a
// carried end (carriedEnd), resolved or not: no drive crosses one (rowHop stops
// there too). Null when the rows have none, false when a carried end stops the walk.
function edgeStop(rows: DayRow[], fromStart: boolean): CardRow | null | false {
  const shown = shownRows(rows);
  const ordered = fromStart ? shown : [...shown].reverse();
  for (const item of ordered) {
    if (item.type === 'box') {
      const active = activeTrackOf(item.tracks);
      const stop = active ? edgeStop(active.rows, fromStart) : null;
      if (stop !== null) return stop;
      continue;
    }
    if (cardPlace(item)?.id) return item;
    if (rowCarriedEnd(item)) return false;
  }
  return null;
}

// One card of a list, as far as travel goes: the key the list draws it under,
// and the place it's entered and left at.
export interface ListStop {
  key: string;
  row: DayRow;
  entryPlace: Place | null;
  exitPlace: Place | null;
  entryAboard?: boolean;
  exitAboard?: boolean;
  carried?: CarriedEnd | null;
  boundary?: TransitBoundaryRow;
  // The cards at those places: the row itself, or a scenario box's end ones.
  entryRow?: CardRow;
  exitRow?: CardRow;
}

// A list's cards in the order it shows them (shownRows). A stay in progress shows
// twice, and its morning card has a key of its own. A cruise in port overnight
// wakes up, and turns in, at the call's dock: the day's first trip ashore leaves
// from it and its last comes back to it.
export function listStops(rows: DayRow[], date: string): ListStop[] {
  const shown = shownRows(rows);
  const mornings = shown.length - rows.length;
  return shown.map((row, i): ListStop => {
    const morning = i < mornings && row.type === 'stay';
    const key = morning ? morningCardKey(row.stay._id, date) : dragIdOf(row, date);
    if (row.type === 'stay' && row.relation === 'Staying') {
      const place = cardPlace(row);
      const midnight = morning ? `${date}T00:00` : `${addDaysStr(date, 1)}T00:00`;
      const dock = portCallUnderway(row.stay, midnight)?.place ?? place;
      return morning
        ? { key, row, entryRow: row, exitRow: row, entryPlace: place, exitPlace: dock }
        : { key, row, entryRow: row, exitRow: row, entryPlace: dock, exitPlace: place };
    }
    if (row.type === 'box') {
      // Whichever branch is on screen; none showing gets no travel either side.
      const active = activeTrackOf(row.tracks);
      const entryRow = (active && edgeStop(active.rows, true)) || undefined;
      const exitRow = (active && edgeStop(active.rows, false)) || undefined;
      return {
        key,
        row,
        entryRow,
        exitRow,
        entryPlace: entryRow ? cardPlace(entryRow) : null,
        exitPlace: exitRow ? cardPlace(exitRow) : null,
        entryAboard: aboard(entryRow),
        exitAboard: aboard(exitRow),
      };
    }
    const place = cardPlace(row);
    return {
      key,
      row,
      entryRow: row,
      exitRow: row,
      entryPlace: place,
      exitPlace: place,
      carried: rowCarriedEnd(row),
      entryAboard: aboard(row as CardRow),
      exitAboard: aboard(row as CardRow),
      ...(isBoundaryRow(row) && { boundary: row }),
    };
  });
}

// Whether a card is a stop on a ride.
const aboard = (row: CardRow | undefined): boolean =>
  row?.type === 'transit' && row.phase === 'stage' && isRideStop(row.transit);

// What's drawn above the card `toKey`. A travel's `segmentKey` is what the
// reader's choice of mode for it is saved under.
export type ListHop =
  | (Extract<ScheduledHop, { kind: 'connection' }> & { toKey: string })
  | ({ kind: 'travel'; toKey: string } & Pick<
      TravelLeg,
      'segmentKey' | 'from' | 'to' | 'arrivalKey' | 'boards'
    >);

export function listHops(stops: ListStop[], date: string): ListHop[] {
  return stops.flatMap((stop, i): ListHop[] => {
    const hop = rowHop(stops, i);
    if (!hop) return [];
    const toKey = hop.next.key;
    if (hop.kind === 'connection') return [{ kind: 'connection', minutes: hop.minutes, toKey }];
    const { from, to, next } = hop;
    // a travel hop has a place, and so a card, where it ends
    const reached = next.entryRow as CardRow;
    return [
      {
        kind: 'travel',
        toKey,
        from,
        to,
        segmentKey: segmentKey(stop.key, toKey),
        arrivalKey: dragIdOf(reached, date),
        boards: rowCarriedEnd(reached) === 'depart',
      },
    ];
  });
}

export interface TravelLeg {
  originId: string;
  destinationId: string;
  segmentKey: string;
  // Its two ends, and the card it ends at (a scenario box's own, not the box).
  from: Place;
  to: Place;
  arrivalKey: string;
  // Ends where the party is next carried off: a flight's, a ferry's or a bus's Depart.
  boards: boolean;
  // The date an overnight drive gets there.
  arrivesOn?: string;
}

// The stops on a routed drive's selected variant that have a place to go to.
export const placedStages = ({ routeInfo }: TransitBoundaryRow['transit']) =>
  routeInfo?.variants
    .find((v) => v.id === routeInfo.selectedId)
    ?.stages.filter((stage) => stage.place.id) ?? [];

// The whole way of a drive that arrives on a later day than it leaves, which no two
// cards of one day are the ends of. Null for any other transit.
export function overnightLeg(transit: TransitBoundaryRow['transit']): TravelLeg | null {
  const { from, to, departsAt, arrivesAt } = transit;
  if (transit.mode !== 'drive' || !from.id || !to.id) return null;
  if (!arrivesAt || dateOnly(arrivesAt) <= dateOnly(departsAt) || from.id === to.id) return null;
  const key = `overnight:${transit._id}`;
  return {
    originId: from.id,
    destinationId: to.id,
    segmentKey: key,
    from,
    to,
    arrivalKey: key,
    boards: false,
    arrivesOn: dateOnly(arrivesAt),
  };
}

// The stretch of a whole drive's leg between two of its places, under a key of its own.
export function partOfLeg(whole: TravelLeg, from: Place, to: Place): TravelLeg {
  if (from.id === whole.originId && to.id === whole.destinationId) return whole;
  const end = to.id === whole.destinationId ? '' : `>${to.id}`;
  return {
    ...whole,
    from,
    to,
    originId: from.id as string,
    destinationId: to.id as string,
    segmentKey: `${whole.segmentKey}:${from.id}${end}`,
  };
}

// What is left of the overnight drive a day's list leaves on, drawn below its last
// card: from the last stop since it left, else from where it started, through the
// route's stops of later days. None once a night's lodging follows the departure: each
// day then tells its own stretch.
export function departingLegs(stops: ListStop[]): TravelLeg[] {
  let drive: TravelLeg | null = null;
  let from: Place | null = null;
  let later: Place[] = [];
  for (const { exitRow: row, exitPlace } of stops) {
    const leaving =
      row?.type === 'transit' && row.phase === 'depart' ? overnightLeg(row.transit) : null;
    if (leaving && row?.type === 'transit') {
      const { departsAt } = row.transit;
      [drive, from] = [leaving, leaving.from];
      later = placedStages(row.transit)
        .filter((s) => dateOnly(s.key) > dateOnly(departsAt))
        .map((s) => s.place);
    } else if (drive && row?.type === 'stay') drive = null;
    else if (drive && exitPlace?.id) from = exitPlace;
  }
  if (!drive || !from?.id) return [];
  const points = [from, ...later, drive.to];
  const whole = drive;
  return points
    .slice(1)
    .flatMap((to, i) => (points[i].id === to.id ? [] : [partOfLeg(whole, points[i], to)]));
}

// Every travel the day list draws on a day, top to bottom, each plan on screen
// included: what the day header totals.
export function dayLegs(rows: DayRow[], date: string): TravelLeg[] {
  return [...legsBetween(rows, date), ...departingLegs(listStops(rows, date))];
}

// The travel between a list's own cards.
function legsBetween(rows: DayRow[], date: string): TravelLeg[] {
  const stops = listStops(rows, date);
  const into = new Map(listHops(stops, date).map((hop) => [hop.toKey, hop]));
  return stops.flatMap(({ key, row }) => {
    const hop = into.get(key);
    const own =
      hop?.kind === 'travel'
        ? [
            {
              originId: hop.from.id as string,
              destinationId: hop.to.id as string,
              segmentKey: hop.segmentKey,
              from: hop.from,
              to: hop.to,
              arrivalKey: hop.arrivalKey,
              boards: hop.boards,
            },
          ]
        : [];
    const inside =
      row.type === 'box'
        ? row.tracks.flatMap((track) => (track.active ? legsBetween(track.rows, date) : []))
        : [];
    return [...own, ...inside];
  });
}

// The map draws its own line from place to place. Each takes the travel mode of
// the day list's leg between the same two places, the nth time round for the
// nth; undefined where the list has no such leg. Matching by places is close, not
// exact: a trip made twice that includes the morning card's leg, which the map
// doesn't draw, can take each other's mode.
export function legKeyFinder(
  legs: Pick<TravelLeg, 'originId' | 'destinationId' | 'segmentKey'>[],
): (originId: string, destinationId: string) => string | undefined {
  const keys = new Map<string, string[]>();
  for (const { originId, destinationId, segmentKey } of legs) {
    const pair = `${originId}>${destinationId}`;
    keys.set(pair, [...(keys.get(pair) ?? []), segmentKey]);
  }
  return (originId, destinationId) => {
    const found = keys.get(`${originId}>${destinationId}`);
    return found && found.length > 1 ? found.shift() : found?.[0];
  };
}
