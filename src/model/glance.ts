// What Trip mode's top card says right now, on today's day: when to leave, the next
// stop, tonight's room, or tomorrow's start. Pure: the caller passes the time, the
// day (and the one after), and what the drive lookups have answered so far.
import { primaryStayOf } from './dayHeader';
import type { DriveInfo } from './directions';
import { dayLegs, overnightLeg, partOfLeg, placedStages, type TravelLeg } from './listHops';
import { spanOf } from './nowLine';
import { planChoices } from './planChoices';
import { dragIdOf } from './reorder';
import {
  deadlineOf,
  itemOf,
  leaves,
  listed,
  type PlainRow,
  type RowItem,
  timeText,
} from './rowItem';
import { addDaysStr, departure, orderInstant, stayRowBoundary, wallClockAt } from './tripModel';
import type { Day, EnrichedStay, TransitBoundaryRow } from './types';

// From this time of day (where the trip is), with nothing left to do, the card
// turns from tonight's room to tomorrow.
export const TOMORROW_FROM = '22:00';

// How many items are listed under the card's headline.
const LISTED = 3;

export type Glance =
  | {
      kind: 'leave';
      leaveBy: string;
      item: RowItem;
      minutes: number;
      miles: number;
      // The way to the item, stops passed through included.
      legs: TravelLeg[];
      next: RowItem[];
    }
  | {
      kind: 'next';
      item: RowItem;
      // The item's time is when the party gets there, not when something starts.
      arriving: boolean;
      // The drive to it, where it is looked up.
      miles: number | null;
      from: string | null;
      // As a 'leave' card's; none where there is nowhere to go.
      legs: TravelLeg[];
      next: RowItem[];
    }
  | { kind: 'tonight'; stay: EnrichedStay; next: RowItem[] }
  | {
      kind: 'tomorrow';
      title: string;
      item: RowItem | null;
      // The labels of each plan still to be chosen between.
      choices: string[][];
      next: RowItem[];
    };

// Whether a row is something to do. Not a lodging's check-out, check-in or night,
// which are where the day starts and ends, nor a point a drive only passes through.
function isPlan(row: PlainRow): boolean {
  if (row.type === 'stay') return stayRowBoundary(row) === null;
  return !(row.type === 'transit' && row.phase === 'stage' && row.stage.kind === 'via');
}

// Whether a row is still ahead: one with a deadline until then, a part of the day
// ('Afternoon') until that part ends, any other until it starts. Null for one with no
// time of its own.
function isAhead(row: PlainRow, day: Day, now: number): boolean | null {
  const deadline = deadlineOf(row);
  if (deadline) return orderInstant(deadline, day.clock) > now;
  const span = spanOf(row, day.date, day.clock);
  return span && (row.event?.fuzzy ? span.end : span.start) > now;
}

// Whether a row is a part of the day, under way before the card turns to tomorrow
// and lasting until then (Evening): it doesn't hold off tonight's room. Past that
// time one still under way (Night) is the plan.
function fillsTheEvening(row: PlainRow, day: Day, now: number, turnsAt: number): boolean {
  if (!row.event?.fuzzy || row.event.instant > now || now >= turnsAt) return false;
  const span = spanOf(row, day.date, day.clock);
  return span !== null && span.end >= turnsAt;
}

// The drive from where the party is to `target`: every leg since the last row that
// has started, so a point passed through on the way is counted.
function legsTo(
  rows: PlainRow[],
  target: PlainRow,
  into: ReadonlyMap<string, TravelLeg>,
  day: Day,
  now: number,
): TravelLeg[] {
  let legs: TravelLeg[] = [];
  for (const row of rows) {
    const leg = into.get(dragIdOf(row, day.date));
    if (leg) legs.push(leg);
    if (row === target) break;
    if (isAhead(row, day, now) === false) legs = [];
  }
  return legs;
}

function totalOf(legs: TravelLeg[], travel: ReadonlyMap<string, DriveInfo>): DriveInfo | null {
  if (!legs.length) return null;
  let minutes = 0;
  let miles = 0;
  for (const leg of legs) {
    const info = travel.get(leg.segmentKey);
    if (!info) return null;
    minutes += info.minutes;
    miles += info.miles;
  }
  return { minutes, miles: Math.round(miles * 10) / 10 };
}

// The card while something on today's list is still ahead.
function aheadGlance(
  rows: PlainRow[],
  ahead: PlainRow[],
  day: Day,
  now: number,
  travel: ReadonlyMap<string, DriveInfo>,
): Glance {
  const into = new Map(dayLegs(day.rows, day.date).map((leg) => [leg.arrivalKey, leg]));
  const legsInto = (row: PlainRow) => legsTo(rows, row, into, day, now);
  const itemsFrom = (first: number) =>
    ahead.slice(first, first + LISTED).map((row) => itemOf(row, day));
  // The first place there is to travel to, looking no further than a departure.
  const at = ahead.findIndex((row) => leaves(row) || legsInto(row).length > 0);
  const legs = at < 0 ? [] : legsInto(ahead[at]);
  const drive = totalOf(legs, travel);
  const deadline = at < 0 ? null : deadlineOf(ahead[at]);
  let head = 0;
  if (drive && deadline) {
    const leaveBy = orderInstant(deadline, day.clock) - drive.minutes * 60_000;
    if (now < leaveBy) {
      // On the clock of where the party is leaving from.
      const zone = legs[0].from.timeZone ?? deadline.zone;
      const wall = { at: wallClockAt(leaveBy, zone, day.clock), zone };
      return {
        kind: 'leave',
        leaveBy: timeText(day, wall),
        item: itemOf(ahead[at], day),
        ...drive,
        legs,
        next: itemsFrom(0),
      };
    }
    // Past the time to leave: the party is on the way to it.
    head = at;
  }
  const row = ahead[head];
  // The first row ahead has no drive of its own unless it is the one at `at`.
  // An overnight drive about to be left on is the way from its departure.
  const whole = row.type === 'transit' && row.phase === 'depart' ? overnightLeg(row.transit) : null;
  const onward =
    whole && row.type === 'transit'
      ? wayLegs(whole, row.transit, passedStops(row.transit, day, now))
      : [];
  const way = head === at ? legs : [];
  const reached = way.length ? drive : null;
  return {
    kind: 'next',
    item: itemOf(row, day),
    arriving: (row.type === 'transit' || row.type === 'port') && row.phase !== 'depart',
    miles: reached?.miles ?? null,
    from: reached ? legs[0].from.label : null,
    legs: way.length ? way : onward,
    next: itemsFrom(head + 1),
  };
}

const asTomorrow = (item: RowItem): RowItem => ({ ...item, time: `Tomorrow ${item.time}` });

// An overnight drive's way stop to stop, through the route's stops at `ahead` of the
// party: from the last one passed, else its start. With no stops, the whole leg.
function wayLegs(
  whole: TravelLeg,
  transit: TransitBoundaryRow['transit'],
  passed: number,
): TravelLeg[] {
  const points = [whole.from, ...placedStages(transit).map((s) => s.place), whole.to].slice(passed);
  return points.slice(1).map((to, i) => partOfLeg(whole, points[i], to));
}

// How many of a drive's stops the party is past.
const passedStops = (transit: TransitBoundaryRow['transit'], day: Day, now: number) =>
  placedStages(transit).filter((s) => orderInstant({ at: s.key, zone: s.zone }, day.clock) <= now)
    .length;

// The arrival of an overnight drive on either day's list, with the drive's whole way.
function overnightArrivals(day: Day, tomorrow: Day | null) {
  return [day, tomorrow].flatMap((on) =>
    on
      ? listed(on.rows).flatMap((row) => {
          if (row.type !== 'transit' || row.phase !== 'arrive') return [];
          const leg = overnightLeg(row.transit);
          return leg ? [{ row, leg, on }] : [];
        })
      : [],
  );
}

// Every drive the card can ask about, so their times are looked up.
export function glanceLegs(day: Day, tomorrow: Day | null): TravelLeg[] {
  const legs = [
    ...dayLegs(day.rows, day.date),
    ...overnightArrivals(day, tomorrow).flatMap((a) => wayLegs(a.leg, a.row.transit, 0)),
  ];
  return [...new Map(legs.map((leg) => [leg.segmentKey, leg])).values()];
}

// The card while the party is on an overnight drive, with nothing else left today to
// reach first. Null otherwise.
function underWayGlance(
  day: Day,
  tomorrow: Day | null,
  ahead: PlainRow[],
  now: number,
  travel: ReadonlyMap<string, DriveInfo>,
): Glance | null {
  const arrival = overnightArrivals(day, tomorrow).find(
    ({ row }) => orderInstant(departure(row.transit), day.clock) <= now && row.event.instant > now,
  );
  if (!arrival || (ahead[0] && ahead[0].key !== arrival.row.key)) return null;
  const { row, leg, on } = arrival;
  // With a night's lodging on the way, the party isn't driving from start to end.
  const lodged = [day, tomorrow]
    .flatMap((d) => (d ? listed(d.rows) : []))
    .some(
      (r) =>
        r.type === 'stay' &&
        r.event !== null &&
        r.event.instant > orderInstant(departure(row.transit), day.clock) &&
        r.event.instant < row.event.instant,
    );
  if (lodged) return null;
  const item = itemOf(row, on);
  const legs = wayLegs(leg, row.transit, passedStops(row.transit, day, now));
  const onItsDay = on === day ? (i: RowItem) => i : asTomorrow;
  const plans = listed(on.rows).filter(isPlan);
  const after = plans.slice(plans.findIndex((p) => p.key === row.key) + 1).slice(0, LISTED);
  return {
    kind: 'next',
    item: onItsDay(item),
    arriving: true,
    miles: totalOf(legs, travel)?.miles ?? null,
    from: legs[0].from.label,
    legs,
    next: after.map((p) => onItsDay(itemOf(p, on))),
  };
}

// `day` is today's, `tomorrow` the day after it if the trip has one, `now` epoch
// milliseconds, `travel` the drive times looked up so far, by a leg's segment key.
// Null when there is nothing to say.
export function glanceFor(
  day: Day,
  tomorrow: Day | null,
  now: number,
  travel: ReadonlyMap<string, DriveInfo>,
): Glance | null {
  const rows = listed(day.rows);
  const ahead = rows.filter((row) => isPlan(row) && isAhead(row, day, now));
  const next = tomorrow && tomorrow.date === addDaysStr(day.date, 1) ? tomorrow : null;
  const underWay = underWayGlance(day, next, ahead, now, travel);
  if (underWay) return underWay;
  const planned = next
    ? listed(next.rows)
        .filter(isPlan)
        .slice(0, LISTED + 1)
        .map((row) => itemOf(row, next))
    : [];
  // The same stay the day's header names.
  const shown = new Set(rows.flatMap((row) => (row.type === 'stay' ? [row.stay._id] : [])));
  const stay = primaryStayOf(
    day.date,
    day.stays.filter((s) => shown.has(s._id)),
  );
  const turnsAt = orderInstant({ at: `${day.date}T${TOMORROW_FROM}`, zone: null }, day.clock);
  const toTomorrow = now >= turnsAt && next !== null;
  const holding = ahead.some((row) => !fillsTheEvening(row, day, now, turnsAt));
  if (holding || (ahead.length && !stay && !toTomorrow)) {
    return aheadGlance(rows, ahead, day, now, travel);
  }
  if (stay && !toTomorrow) {
    const tonight = ahead.map((row) => itemOf(row, day));
    const after = planned.map(asTomorrow);
    return { kind: 'tonight', stay, next: [...tonight, ...after].slice(0, LISTED) };
  }
  if (!next) return null;
  const [item = null, ...rest] = planned;
  return {
    kind: 'tomorrow',
    title: next.title,
    item,
    choices: planChoices(next.rows).map((group) => group.map((track) => track.scenario.label)),
    next: rest.slice(0, LISTED),
  };
}
