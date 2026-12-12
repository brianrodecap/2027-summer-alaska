// Map, route and per-row travel rules for one day, read off the day's own laid-out
// rows (layoutDay). A day's "visits" are the places it touches in order — its
// stays, its transit events, its activities — already resolved for the
// reader's current selections (the selected route variant's stages, the chosen
// meal candidate, only the active scenario branches), so none of the queries
// below carries any selection state or has anything to hide or widen:
//   - a Transit that crosses midnight contributes ALL its events to both
//     days' visits (its other-day events come from the timeline index);
//   - a route variant that isn't selected, a scenario branch that isn't
//     active, a meal candidate that isn't chosen, never exist to begin with.
//
// A routed drive's own Depart/Arrive endpoints are left out unless the
// Transit opts in (transitPhaseOnMap) — they're usually a whole city or
// park, so its selected variant's stages carry the drive instead.
//
// Output rules: the day list's Stay check-outs first and check-ins last (the
// same split the list uses), a same-day excursion's interior dropped, a
// genuine one-way relocation splitting the day into separate drivable runs.
// Everything else is in the list's own order, so an Activity reached mid-drive
// on the arrival day of an overnight Transit sits between the Transit's stages
// and its Arrive, rather than ahead of the whole widened Transit.
import { rowOrder } from './dayLayout';
import { sameName } from './formatting';
import { stayRowPlace } from './stayPlaces';
import type { Timeline, TimelineEvent } from './timeline';
import {
  activityNodeKey,
  addDaysStr,
  buildDirectionsUrl,
  type DayMapPlaceRef,
  type DayMapRouteNode,
  dedupeDayMapPlaceStops,
  diffMinutesIso,
  findNextResolvableStop,
  MAX_ROUTE_WAYPOINTS,
  portCallNodeKey,
  portCallUnderway,
  type RouteStop,
  routeStop,
  splitOutStayBoundaries,
  stageNodeKey,
  stayNodeKey,
  transitBoundaryKey,
  transitPhaseOnMap,
} from './tripModel';
import type {
  DayRow,
  EnrichedActivity,
  EnrichedStay,
  EnrichedTransit,
  Place,
  PortCall,
  RouteStage,
  StayRelation,
  StayRow,
  Transit,
  TransitBoundaryRow,
} from './types';

export type DayVisit =
  | {
      kind: 'stay';
      stay: EnrichedStay;
      relation: StayRelation;
      place: Place;
      key: string;
      order: number;
    }
  | {
      kind: 'transit';
      transit: EnrichedTransit;
      phase: 'depart' | 'arrive';
      place: Place;
      key: string;
      order: number;
    }
  | {
      kind: 'stage';
      transit: EnrichedTransit;
      stage: RouteStage;
      stageIndex: number;
      place: Place;
      key: string;
      order: number;
    }
  | {
      kind: 'port';
      stay: EnrichedStay;
      call: PortCall;
      phase: 'arrive' | 'depart';
      place: Place;
      key: string;
      order: number;
    }
  | { kind: 'activity'; activity: EnrichedActivity; place: Place; key: string; order: number };

// A visit that has no row on this day: the other day's part of a Transit that
// crosses midnight.
type OffDay = { offDay?: boolean };

export interface DayVisits {
  date: string;
  checkOuts: DayVisit[]; // unscoped Stay check-outs — always the day's first stops
  checkIns: DayVisit[]; // unscoped check-ins and stays in progress — always its last
  rest: (DayVisit & OffDay)[]; // everything else, in the order it happens
}

export interface DayVisitsInput {
  date: string;
  // The day's laid-out rows (layoutDay) — the one place the display order, the
  // active scenario branches and the stay-boundary pinning are decided.
  rows: DayRow[];
  // Built once per timeline (see indexTimeline), shared by every day.
  index: TimelineIndex;
}

export interface TimelineIndex {
  order: ReadonlyMap<TimelineEvent, number>; // position in the timeline's own sort
  byTransit: ReadonlyMap<string, TimelineEvent[]>;
  byStay: ReadonlyMap<string, TimelineEvent[]>; // each stay's ship calls
  byDate: ReadonlyMap<string, TimelineEvent[]>;
}

export function indexTimeline(timeline: Timeline): TimelineIndex {
  const order = new Map<TimelineEvent, number>();
  const byTransit = new Map<string, TimelineEvent[]>();
  const byStay = new Map<string, TimelineEvent[]>();
  const byDate = new Map<string, TimelineEvent[]>();
  timeline.events.forEach((event, i) => {
    order.set(event, i);
    const list = byDate.get(event.date);
    if (list) list.push(event);
    else byDate.set(event.date, [event]);
    const into = event.source.kind === 'transit' ? byTransit : event.portCall ? byStay : null;
    if (into) {
      const own = into.get(event.source.id);
      if (own) own.push(event);
      else into.set(event.source.id, [event]);
    }
  });
  return { order, byTransit, byStay, byDate };
}

function rowVisits(row: DayRow): DayVisit[] {
  switch (row.type) {
    case 'stay': {
      const place = stayRowPlace(row.stay, row.relation);
      if (!place) return [];
      return [
        {
          kind: 'stay',
          stay: row.stay,
          relation: row.relation,
          place,
          key: row.key,
          order: rowOrder(row),
        },
      ];
    }
    case 'activity':
      return row.event.place
        ? [
            {
              kind: 'activity',
              activity: row.activity,
              place: row.event.place,
              key: row.key,
              order: rowOrder(row),
            },
          ]
        : [];
    case 'transit': {
      const place = row.event.place;
      if (!place || !transitPhaseOnMap(row.transit, row.phase)) return [];
      return row.phase === 'stage'
        ? [
            {
              kind: 'stage',
              transit: row.transit,
              stage: row.stage,
              stageIndex: row.stageIndex,
              place,
              key: row.key,
              order: rowOrder(row),
            },
          ]
        : [
            {
              kind: 'transit',
              transit: row.transit,
              phase: row.phase,
              place,
              key: row.key,
              order: rowOrder(row),
            },
          ];
    }
    case 'port':
      return [portVisit(row.stay, row.call, row.phase, row.event)];
    // A scenario box contributes only the branches on screen, in the list's order:
    // each branch's check-outs first and check-ins last, the rest as they happen
    // (nested boxes flatten into the outermost one).
    case 'box': {
      const branches = row.tracks
        .filter((track) => track.active)
        .map((track) => splitOutStayBoundaries(track.rows));
      return [
        ...branches.flatMap((b) => b.checkOuts),
        ...branches.flatMap((b) => b.rest).sort((a, b) => rowOrder(a) - rowOrder(b)),
        ...branches.flatMap((b) => b.checkIns),
      ].flatMap(rowVisits);
    }
  }
}

// Every Transit a row list (and its active boxes) touches.
function transitsIn(rows: DayRow[], into = new Map<string, EnrichedTransit>()) {
  for (const row of rows) {
    if (row.type === 'transit') into.set(row.transit._id, row.transit);
    else if (row.type === 'box') {
      for (const track of row.tracks) if (track.active) transitsIn(track.rows, into);
    }
  }
  return into;
}

// Every stay row a row list (and its active boxes) shows, as transitsIn reads transits.
function staysIn(rows: DayRow[]): StayRow[] {
  return rows.flatMap((row) =>
    row.type === 'stay'
      ? [row]
      : row.type === 'box'
        ? row.tracks.flatMap((track) => (track.active ? staysIn(track.rows) : []))
        : [],
  );
}

// One end of a ship call, as the map visits it: at the call's place, when its
// event happens.
function portVisit(
  stay: EnrichedStay,
  call: PortCall,
  phase: 'arrive' | 'depart',
  event: TimelineEvent,
): DayVisit {
  return {
    kind: 'port',
    stay,
    call,
    phase,
    place: call.place,
    key: event.at,
    order: event.instant,
  };
}

function eventVisit(event: TimelineEvent, transit: EnrichedTransit): DayVisit | null {
  if (!event.place) return null;
  if (event.kind === 'route-stage') {
    return event.stage && event.stageIndex !== undefined
      ? {
          kind: 'stage',
          transit,
          stage: event.stage,
          stageIndex: event.stageIndex,
          place: event.place,
          key: event.at,
          order: event.instant,
        }
      : null;
  }
  const phase = event.kind === 'depart' ? 'depart' : 'arrive';
  if (!transitPhaseOnMap(transit, phase)) return null;
  return {
    kind: 'transit',
    transit,
    phase,
    place: event.place,
    key: event.at,
    order: event.instant,
  };
}

// The places a day touches, read off its own laid-out rows so the map and its
// route URLs can never disagree with the list about what is on the
// day or in what order. Stay check-outs and check-ins are pinned to the day's
// edges by the same split the list uses (splitOutStayBoundaries).
//
// The one thing rows can't say is a Transit that crosses midnight: it
// contributes ALL its events to both days' visits, so its origin and
// destination are reachable from either. Its events on the other day are
// added here — before the day's own places if earlier, after them if later.
export function buildDayVisits({ date, rows, index }: DayVisitsInput): DayVisits {
  const { checkOuts, rest, checkIns } = splitOutStayBoundaries(rows);
  const dayStart = `${date}T00:00`;
  const before: (DayVisit & OffDay)[] = [];
  const after: (DayVisit & OffDay)[] = [];
  for (const [id, transit] of transitsIn(rest)) {
    for (const event of index.byTransit.get(id) ?? []) {
      if (event.date === date) continue; // already a row of this day
      const visit = eventVisit(event, transit);
      if (visit) (event.at < dayStart ? before : after).push({ ...visit, offDay: true });
    }
  }
  // Likewise a ship in port across midnight (portCallUnderway, as the list's
  // stay cards read it): its dock, reached the day before or left the day after,
  // bookends the trips ashore it holds today.
  const dayEnd = `${addDaysStr(date, 1)}T00:00`;
  for (const row of staysIn(rows)) {
    if (row.relation !== 'Staying') continue;
    const events = index.byStay.get(row.stay._id) ?? [];
    for (const [at, phase, into] of [
      [dayStart, 'arrive', before],
      [dayEnd, 'depart', after],
    ] as const) {
      const call = portCallUnderway(row.stay, at);
      const event = call && events.find((e) => e.portCall === call && e.kind === `port-${phase}`);
      if (call && event) into.push({ ...portVisit(row.stay, call, phase, event), offDay: true });
    }
  }
  return {
    date,
    checkOuts: checkOuts.flatMap(rowVisits),
    checkIns: checkIns.flatMap(rowVisits),
    rest: [...before, ...rest.flatMap(rowVisits), ...after],
  };
}

// ---------- drivable runs ----------

// A flight or a ferry: it runs to its own schedule, from its Depart straight
// to its Arrive, so nothing between those two is driven.
export const isScheduled = (transit: Pick<Transit, 'mode'>) => transit.mode !== 'drive';

// The transit ends of carriedEnd: the ones an excursion's there-and-back pairs.
const isNonDriveBoundary = (v: DayVisit): v is Extract<DayVisit, { kind: 'transit' }> =>
  v.kind === 'transit' && isScheduled(v.transit);

// An end of a leg the party is carried along, not driven: a flight's or a
// ferry's own Depart or Arrive, or a ship call's (the ship brings the party in
// and takes it away). Nothing is driven out of a carried 'depart' or into a
// carried 'arrive', and no drive is walked past either: the day list's travel
// lines (rowHop), its scenario boxes' edges, the map's drivable runs and its
// route lines all stop there.
export type CarriedEnd = 'depart' | 'arrive';

export function carriedEnd(
  phase: CarriedEnd | 'stage',
  carrier: Pick<Transit, 'mode'> | 'ship',
): CarriedEnd | null {
  if (phase === 'stage') return null;
  return carrier === 'ship' || isScheduled(carrier) ? phase : null;
}

function visitCarriedEnd(v: DayVisit): CarriedEnd | null {
  if (v.kind === 'port') return carriedEnd(v.phase, 'ship');
  return v.kind === 'transit' ? carriedEnd(v.phase, v.transit) : null;
}

function refCarriedEnd(ref: DayMapPlaceRef): CarriedEnd | null {
  if (ref.kind === 'port') return carriedEnd(ref.phase, 'ship');
  return ref.kind === 'transit' ? carriedEnd(ref.phase, ref.entity) : null;
}

// Whether two transit endpoints are one place: the same place id when both
// have one, else exactly the same name.
function sameEndpoint(a: Place, b: Place): boolean {
  return a.id && b.id ? a.id === b.id : sameName(a.label, b.label);
}

// A same-day "there and back" excursion (a floatplane day trip, a shuttle past
// a private-vehicle closure): an outbound non-drive `depart` from A to B, and
// a later `arrive` back from B to A. Returns each pair's [out, back] span. A
// connection (A to B, then B on to C) isn't one: it never comes back. Every
// depart stays open until an arrive comes back from it, so a connection
// earlier in the day doesn't hide a later excursion; an arrive closes the
// latest one it returns from, and any opened after it.
function excursionPairs(visits: DayVisit[]): Array<[number, number]> {
  const pairs: Array<[number, number]> = [];
  const open: { index: number; transit: EnrichedTransit }[] = [];
  visits.forEach((visit, i) => {
    if (!isNonDriveBoundary(visit)) return;
    if (visit.phase === 'depart') {
      open.push({ index: i, transit: visit.transit });
      return;
    }
    let k = open.length - 1;
    while (
      k >= 0 &&
      !(
        sameEndpoint(visit.transit.from, open[k].transit.to) &&
        sameEndpoint(visit.transit.to, open[k].transit.from)
      )
    ) {
      k -= 1;
    }
    if (k < 0) return;
    pairs.push([open[k].index, i]);
    open.splice(k);
  });
  return pairs;
}

// The maximal chronological runs that are mutually reachable by driving,
// dropping each excursion's interior. A genuine relocation — a non-drive
// boundary outside any excursion pair, e.g. a one-way flight — starts a new
// run: nothing before it and nothing after it share a road network.
function drivableRuns(visits: DayVisit[]): DayVisit[][] {
  const pairs = excursionPairs(visits);
  const starts = new Set(pairs.map(([start]) => start));
  const ends = new Set(pairs.map(([, end]) => end));
  const runs: DayVisit[][] = [[]];
  visits.forEach((visit, i) => {
    if (pairs.some(([start, end]) => i > start && i < end)) return;
    const relocation = !starts.has(i) && !ends.has(i) ? visitCarriedEnd(visit) : null;
    if (relocation === 'arrive') runs.push([]);
    runs[runs.length - 1].push(visit);
    if (relocation === 'depart') runs.push([]);
  });
  return runs.filter((run) => run.length > 0);
}

// Bookends the FIRST run with the day's check-outs (and the stay it woke up
// in) and the LAST with its check-ins, then collapses immediate repeats and
// drops any run left empty.
function bookendedRuns<T>(
  visits: DayVisits,
  toStops: (visits: DayVisit[]) => T[],
  sameStop: (a: T, b: T) => boolean,
): T[][] {
  const morning = visits.checkIns.filter((v) => v.kind === 'stay' && v.relation === 'Staying');
  const runs = drivableRuns(visits.rest);
  const segments = (runs.length ? runs : [[]]).map(toStops);
  segments[0] = [...toStops(morning), ...toStops(visits.checkOuts), ...segments[0]];
  segments[segments.length - 1] = [...segments[segments.length - 1], ...toStops(visits.checkIns)];
  return segments
    .map((stops) => stops.filter((stop, i) => i === 0 || !sameStop(stop, stops[i - 1])))
    .filter((stops) => stops.length > 0);
}

// ---------- the day list's hops past a scheduled transit ----------

// A Depart or Arrive row, as much of it as scheduledHop reads.
type BoundaryAt = Pick<TransitBoundaryRow, 'phase'> & {
  transit: Pick<Transit, 'mode' | 'from' | 'to'>;
  event: Pick<TimelineEvent, 'at'>;
};

// What the day list shows between a scheduled transit's (isScheduled) Arrive
// and the next row, in place of the drive between them: straight into the
// Depart of another of the same mode, flying on from where it landed (not back
// to where it left: that's an excursion's return), it's a connection — the
// layover between them, not a drive. null otherwise.
export type ScheduledHop = { kind: 'connection'; minutes: number };

export function scheduledHop(
  from: BoundaryAt | undefined,
  to: BoundaryAt | undefined,
): ScheduledHop | null {
  if (!from || from.phase !== 'arrive' || !isScheduled(from.transit)) return null;
  if (
    to?.phase === 'depart' &&
    to.transit.mode === from.transit.mode &&
    sameEndpoint(to.transit.from, from.transit.to) &&
    !sameEndpoint(to.transit.to, from.transit.from)
  ) {
    const minutes = diffMinutesIso(from.event.at, to.event.at);
    // One leaving before the other lands isn't a connection to show.
    if (minutes > 0) return { kind: 'connection', minutes };
  }
  return null;
}

// A day-list row, as much of it as rowHop reads: the place it's entered and
// left at, which end of a carried leg it is (carriedEnd), and — for a transit's
// Depart or Arrive — that row, for a connection.
interface HopRow {
  entryPlace: Place | null;
  exitPlace: Place | null;
  carried?: CarriedEnd | null;
  boundary?: BoundaryAt;
  // Whether the place it's entered or left at is a stop on a ride (isAboardHop).
  entryAboard?: boolean;
  exitAboard?: boolean;
}

// What leads from `rows[i]` to the next stop in the day list: its scheduledHop, else
// travel from its place to `next`'s, the next row with a resolved place. Rows with
// none are walked past so they don't dead-end their real neighbors, but never past
// a carried end (resolved or not), which no drive crosses; drivableRuns splits the
// day there the same way. null when there is nothing to show: a carried Depart (the
// flight, ferry or ship takes the party on), nothing reachable, the same place, or
// the next stop is a carried Arrive (the row is mid-flight or at sea: a route
// stage, an activity aboard), or either end of the way is a stop on a ride.
export function rowHop<R extends HopRow>(
  rows: R[],
  i: number,
):
  | { kind: 'connection'; minutes: number; next: R }
  | { kind: 'travel'; from: Place; to: Place; next: R }
  | null {
  const row = rows[i];
  if (row.carried === 'depart') return null;
  const next = findNextResolvableStop(rows, i, (r) => !!r.entryPlace?.id || !!r.carried);
  const hop = scheduledHop(row.boundary, next?.boundary);
  // a connection is always to the row it was read against
  if (hop) return { ...hop, next: next as R };
  if (next?.carried === 'arrive' || row.exitAboard || next?.entryAboard) return null;
  const from = row.exitPlace;
  const to = next?.entryPlace;
  if (!next || !from?.id || !to?.id || from.id === to.id) return null;
  return { kind: 'travel', from, to, next };
}

// Whether a transit's route stage is a stop on a ride: a bus's or shuttle's, where
// the timetable and not the road says how long the way there takes. A drive's
// stops are the reader's own.
export const isRideStop = (transit: Pick<Transit, 'mode'>): boolean => isScheduled(transit);

// Whether the party is carried between two adjacent map nodes, not driven: it
// leaves from a carried Depart (carriedEnd), arrives at a carried Arrive, or
// leaves or reaches a stop on a ride. The map draws no route line there, as
// rowHop shows no travel line.
export function isAboardHop(from: DayMapRouteNode, to: DayMapRouteNode): boolean {
  const rideStop = ({ ref }: DayMapRouteNode) =>
    ref.kind === 'transit-stage' && isRideStop(ref.entity);
  return (
    refCarriedEnd(from.ref) === 'depart' ||
    refCarriedEnd(to.ref) === 'arrive' ||
    rideStop(from) ||
    rideStop(to)
  );
}

// ---------- queries ----------

// Only a place with a resolved Google place id is ever a map stop, in every
// query below. A bare label goes to Google's text search, which resolves it
// however it likes — "Discovery Princess" (a cruise ship) and "Main Dining
// Room" (an onboard venue) both land in California. Unresolved visits stay in
// DayVisits itself, though: a flight's "Kotzebue (OTZ)" endpoint is still
// what splits the day into separate drivable runs (drivableRuns), so the
// filter applies per run, after that split.
const resolved = (list: DayVisit[]) => list.filter((v) => v.place.id);

// Plain labels, one list per drivable run. Route stages are left out: the
// keyless embed only ever draws start -> end, and mis-plots when fed
// waypoints via daddr's "+to:" chaining.
export function mapStopLabels(visits: DayVisits): string[][] {
  return bookendedRuns(
    visits,
    (list) =>
      resolved(list)
        .filter((v) => v.kind !== 'stage')
        .map((v) => v.place.label),
    (a, b) => a === b,
  );
}

export function mapEmbedUrls(visits: DayVisits): string[] {
  return mapStopLabels(visits).map((stops) => {
    if (stops.length === 1) {
      return `https://maps.google.com/maps?q=${encodeURIComponent(stops[0])}&output=embed`;
    }
    const start = encodeURIComponent(stops[0]);
    const end = encodeURIComponent(stops[stops.length - 1]);
    return `https://maps.google.com/maps?saddr=${start}&daddr=${end}&output=embed`;
  });
}

function routeStops(visits: DayVisits): RouteStop[][] {
  return bookendedRuns(
    visits,
    (list) => resolved(list).flatMap((v) => routeStop(v.place) ?? []),
    (a, b) => a.label === b.label,
  );
}

export function routeUrls(visits: DayVisits): string[] {
  return routeStops(visits).flatMap((stops) => {
    if (stops.length < 2) return [];
    const urls: string[] = [];
    let originIndex = 0;
    while (originIndex < stops.length - 1) {
      const destinationIndex = Math.min(originIndex + MAX_ROUTE_WAYPOINTS + 1, stops.length - 1);
      urls.push(
        buildDirectionsUrl(
          stops[originIndex],
          stops[destinationIndex],
          stops.slice(originIndex + 1, destinationIndex),
        ),
      );
      originIndex = destinationIndex;
    }
    return urls;
  });
}

// What is worked out from a day's visits alone is worked out once per `visits`
// object, which a day keeps until it changes: the map, each card list and the day's
// travel row all ask for the same walk. A result is shared by all of them: never
// change it, or anything it points to.
function oncePerVisits<R extends object>(work: (visits: DayVisits) => R): (visits: DayVisits) => R {
  const done = new WeakMap<DayVisits, R>();
  return (visits) => {
    let result = done.get(visits);
    if (result === undefined) done.set(visits, (result = work(visits)));
    return result;
  };
}

// One node per chronological occurrence of a place that has a real id (never
// deduped — the route line needs a place visited twice drawn twice), each
// with the reference the map sidebar uses to open the matching row's detail.
export const mapRouteNodes = oncePerVisits(walkRouteNodes);

function walkRouteNodes(visits: DayVisits): readonly DayMapRouteNode[] {
  const nodes: DayMapRouteNode[] = [];
  const all: (DayVisit & OffDay)[] = [...visits.checkOuts, ...visits.rest, ...visits.checkIns];
  for (const v of all) {
    if (!v.place.id) continue;
    const shared = {
      place: v.place,
      ...(v.offDay ? { offDay: true } : {}),
    };
    switch (v.kind) {
      case 'stay':
        nodes.push({
          ...shared,
          order: v.order,
          at: v.key,
          ref: { kind: 'stay', entity: v.stay, relation: v.relation, rowKey: v.key },
        });
        break;
      case 'transit':
        nodes.push({
          ...shared,
          order: v.order,
          at: v.key,
          ref: { kind: 'transit', entity: v.transit, phase: v.phase, rowKey: v.key },
        });
        break;
      case 'stage':
        nodes.push({
          ...shared,
          order: v.order,
          at: v.key,
          ref: {
            kind: 'transit-stage',
            entity: v.transit,
            stage: v.stage,
            stageIndex: v.stageIndex,
            rowKey: v.key,
          },
        });
        break;
      case 'port':
        nodes.push({
          ...shared,
          order: v.order,
          at: v.key,
          ref: { kind: 'port', entity: v.stay, call: v.call, phase: v.phase, rowKey: v.key },
        });
        break;
      case 'activity':
        nodes.push({
          ...shared,
          order: v.order,
          at: v.key,
          ref: { kind: 'activity', entity: v.activity },
        });
        break;
    }
  }
  return nodes;
}

// What a row's card and its map pin are called. The row's drag key, except for a
// stay: that key names only the day, so a card also needs the row's own time (a
// day room has both its check-in and check-out), and the morning card of a stay in
// progress its own name.
export const stayRowId = (stayId: string, at: string) => stayNodeKey(stayId, at);
export const stayMorningRowId = (stayId: string) => stayNodeKey(stayId, 'morning');

export function mapRefRowId(ref: DayMapPlaceRef): string {
  if (ref.kind === 'stay') return stayRowId(ref.entity._id, ref.rowKey);
  if (ref.kind === 'transit') return transitBoundaryKey(ref.entity._id, ref.phase);
  if (ref.kind === 'transit-stage') return stageNodeKey(ref.entity._id, ref.stageIndex);
  if (ref.kind === 'port') return portCallNodeKey(ref.entity._id, ref.phase, ref.rowKey);
  return activityNodeKey(ref.entity._id);
}

// A drive passes through a via: it is on the map's route as a small open ring,
// but is no stop, so it has no number.
export const isVia = (ref: DayMapPlaceRef) =>
  ref.kind === 'transit-stage' && ref.stage.kind === 'via';

// The day's numbered rows, in the day list's order: every map node with a row on
// this day, except a via, plus the morning card of each stay in progress, which opens its own
// list — the day's, or its plan's (the map's route only ends there).
const pinSequence = oncePerVisits(numberRows);

function numberRows(visits: DayVisits): readonly { id: string; ref: DayMapPlaceRef }[] {
  const nodes = mapRouteNodes(visits).filter((node) => !node.offDay && !isVia(node.ref));
  // Morning cards not yet placed, by the plan (or null, the day) whose list they open.
  const mornings = new Map<string | null, { id: string; ref: DayMapPlaceRef }[]>();
  for (const { ref } of nodes) {
    if (ref.kind !== 'stay' || ref.relation !== 'Staying') continue;
    const plan = ref.entity.scenarioId;
    mornings.set(plan, [
      ...(mornings.get(plan) ?? []),
      { id: stayMorningRowId(ref.entity._id), ref },
    ]);
  }
  const opening = (plan: string | null) => {
    const cards = mornings.get(plan) ?? [];
    mornings.delete(plan);
    return cards;
  };
  return [
    ...opening(null),
    ...nodes.flatMap(({ ref }) => [
      ...opening(ref.entity.scenarioId),
      { id: mapRefRowId(ref), ref },
    ]),
  ];
}

// The day map's number for each row it shows, by row id: counting up in the list's
// order, never reused. A row the map leaves out (no real place, a routed drive's
// own ends) has none.
export const mapPinNumbers = oncePerVisits(
  (visits): ReadonlyMap<string, number> =>
    new Map(pinSequence(visits).map(({ id }, i): [string, number] => [id, i + 1])),
);

// The day map's pins, one per place, each with the numbers of every row there.
export function numberedMapStops(visits: DayVisits) {
  const numbers = new Map<string, number[]>();
  pinSequence(visits).forEach(({ ref }, i) => {
    const refId = mapRefRowId(ref);
    numbers.set(refId, [...(numbers.get(refId) ?? []), i + 1]);
  });
  return dedupeDayMapPlaceStops(mapRouteNodes(visits)).map((stop) => ({
    stop,
    numbers: [...new Set(stop.refs.map(mapRefRowId))]
      .flatMap((id) => numbers.get(id) ?? [])
      .sort((a, b) => a - b),
  }));
}

// A pin's numbers as it prints them, a run written as a range: "1–2, 7".
export function pinLabel(numbers: number[]): string {
  const runs: [number, number][] = [];
  for (const n of numbers) {
    const run = runs.at(-1);
    if (run && n === run[1] + 1) run[1] = n;
    else runs.push([n, n]);
  }
  return runs.map(([from, to]) => (from === to ? `${from}` : `${from}–${to}`)).join(', ');
}
