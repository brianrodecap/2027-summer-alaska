// What Trip mode's top card says right now, on today's day: when to leave, the next
// stop, tonight's room, or tomorrow's start. Pure: the caller passes the time, the
// day (and the one after), and what the drive lookups have answered so far.
import { clockSuffix } from './dayClocks';
import { primaryStayOf } from './dayHeader';
import { isScheduled } from './dayMap';
import type { DriveInfo } from './directions';
import { portCallRowLabel } from './entityDetails';
import { dayLegs, type TravelLeg } from './listHops';
import { spanOf } from './nowLine';
import { planChoices } from './planChoices';
import { dragIdOf } from './reorder';
import { stayName } from './stayPlaces';
import {
  activityHeadline,
  addDaysStr,
  flattenStayBoundaries,
  formatTime,
  orderInstant,
  stayRowBoundary,
  stayZone,
  wallClockAt,
  type ZonedTime,
} from './tripModel';
import type { Day, DayRow, EnrichedStay } from './types';

// From this time of day (where the trip is), with nothing left to do, the card
// turns from tonight's room to tomorrow.
export const TOMORROW_FROM = '22:00';

// How many items are listed under the card's headline.
const LISTED = 3;

type PlainRow = Exclude<DayRow, { type: 'box' }>;

export interface GlanceItem {
  key: string;
  title: string;
  // "6:30am", with the clock's name on a day the clock moves, or "Afternoon".
  time: string;
}

export type Glance =
  | {
      kind: 'leave';
      leaveBy: string;
      item: GlanceItem;
      minutes: number;
      miles: number;
      next: GlanceItem[];
    }
  | {
      kind: 'next';
      item: GlanceItem;
      // The item's time is when the party gets there, not when something starts.
      arriving: boolean;
      // The drive to it, where it is looked up.
      miles: number | null;
      from: string | null;
      next: GlanceItem[];
    }
  | { kind: 'tonight'; stay: EnrichedStay; next: GlanceItem[] }
  | {
      kind: 'tomorrow';
      title: string;
      item: GlanceItem | null;
      // The labels of each plan still to be chosen between.
      choices: string[][];
      next: GlanceItem[];
    };

// A day's rows in the order the list shows them, boxes opened into their open tabs.
// A box with a tab open for each of two plan groups is read in time order across them.
function listed(rows: DayRow[]): PlainRow[] {
  return flattenStayBoundaries(rows).flatMap((row): PlainRow[] => {
    if (row.type !== 'box') return [row];
    const open = row.tracks.filter((track) => track.active).map((track) => listed(track.rows));
    if (open.length < 2) return open.flat();
    return open.flat().sort((a, b) => (a.event?.instant ?? 0) - (b.event?.instant ?? 0));
  });
}

// Whether a row is something to do. Not a lodging's check-out, check-in or night,
// which are where the day starts and ends, nor a point a drive only passes through.
function isPlan(row: PlainRow): boolean {
  if (row.type === 'stay') return stayRowBoundary(row) === null;
  return !(row.type === 'transit' && row.phase === 'stage' && row.stage.kind === 'via');
}

// Whether a row is a flight, ferry, bus or ship leaving.
function leaves(row: PlainRow): boolean {
  if (row.type === 'port') return row.phase === 'depart';
  return row.type === 'transit' && row.phase === 'depart' && isScheduled(row.transit);
}

// The time a row can't be late for, on its own clock; null for one that can slip.
function deadlineOf(row: PlainRow): ZonedTime | null {
  if (row.type === 'activity') return row.event.fuzzy ? null : row.event;
  if (row.type !== 'stay') return leaves(row) ? row.event : null;
  // A ship or train is boarded until it says so.
  const { stay, relation, event } = row;
  if (!stay.onboard || relation !== 'Check in' || !event) return null;
  const closes = stay.onboard.boardingEndsAt;
  return closes ? { at: closes, zone: stayZone(stay) } : event;
}

function titleOf(row: PlainRow, day: Day): string {
  switch (row.type) {
    case 'activity': {
      const picked = day.selectedMeals.get(row.activity._id);
      return picked?.place?.label ?? activityHeadline(row.activity);
    }
    case 'transit':
      if (row.phase === 'stage') return row.stage.place.label;
      return row.phase === 'depart'
        ? `Depart ${row.transit.from.label}`
        : `Arrive ${row.transit.to.label}`;
    case 'port':
      return `${portCallRowLabel(row.call, row.phase)} · ${row.call.place.label}`;
    case 'stay':
      return `${row.relation} · ${stayName(row.stay) ?? 'Lodging still open'}`;
  }
}

function timeText(day: Day, time: ZonedTime): string {
  // The card shows a time apart from its row, so it names the clock whenever the day moves it.
  return `${formatTime(time.at)}${clockSuffix(day, time, true)}`;
}

function itemOf(row: PlainRow, day: Day): GlanceItem {
  const { event } = row;
  const label = row.type === 'activity' && event?.fuzzy ? row.activity.timeLabel : null;
  // Boarding is timed by when it closes.
  const time = deadlineOf(row) ?? event;
  return {
    key: dragIdOf(row, day.date),
    title: titleOf(row, day),
    time: label ?? (time ? timeText(day, time) : ''),
  };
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
        next: itemsFrom(0),
      };
    }
    // Past the time to leave: the party is on the way to it.
    head = at;
  }
  const row = ahead[head];
  // The first row ahead has no drive of its own unless it is the one at `at`.
  const reached = head === at ? drive : null;
  return {
    kind: 'next',
    item: itemOf(row, day),
    arriving: (row.type === 'transit' || row.type === 'port') && row.phase !== 'depart',
    miles: reached?.miles ?? null,
    from: reached ? legs[0].from.label : null,
    next: itemsFrom(head + 1),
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
    const after = planned.map((item) => ({ ...item, time: `Tomorrow ${item.time}` }));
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
