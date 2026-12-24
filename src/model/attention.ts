// What on today's day can bite, for Trip mode's list under the top card: live weather
// alerts, warning notes on what is still to come, a plan to choose, and a booking
// still to make. Pure: the caller passes the time, the plans the reader has chosen
// and the alerts the day has loaded.
import { isOpenBooking } from './bookings';
import { rowOrder } from './dayLayout';
import { dotted } from './formatting';
import { spanOf } from './nowLine';
import { alertEndLabel, type NwsAlert, type NwsSeverity } from './nwsAlerts';
import { tracksByGroup } from './planChoices';
import { itemOf, type PlainRow } from './rowItem';
import {
  activeTrackOf,
  flattenStayBoundaries,
  optionShows,
  orderInstant,
  rowShows,
} from './tripModel';
import type { Day, DayRow, Note, ScenarioTrack } from './types';

export type AttentionKind = 'alert' | 'warning' | 'decision' | 'todo';

export interface AttentionItem {
  // Stable while the item is the same one.
  key: string;
  kind: AttentionKind;
  title: string;
  detail: string | null;
  // "6:30am" of what it is about; null for a day's own, or a weather alert.
  time: string | null;
  // A weather alert's own, for its colour and for what it says in full.
  severity?: NwsSeverity;
  more?: string;
}

interface Found {
  // Sorts the list: when the item is about, or -Infinity for the whole day.
  at: number;
  item: AttentionItem;
}

// Whether a row is behind the party. A lodging never is: where the night is spent
// stays the day's to settle. A transit is under way until it arrives, and any other
// row until it ends: a warning about an item with a length matters while it is going
// on, where glance.ts's isAhead asks only whether it has started. An item with no
// length is over when it starts, the same as there.
function isOver(row: PlainRow, day: Day, now: number): boolean {
  if (row.type === 'stay') return false;
  if (row.type === 'transit' && row.phase === 'depart' && row.transit.arrivesAt) {
    const arrives = { at: row.transit.arrivesAt, zone: row.transit.arrivesZone };
    return orderInstant(arrives, day.clock) <= now;
  }
  const span = spanOf(row, day.date, day.clock);
  return span !== null && span.end <= now;
}

const warningsOf = (notes: Note[]) => notes.filter((note) => note.kind === 'warning');

const warningFound = (
  at: number,
  key: string,
  note: Note,
  detail: string | null,
  time: string | null,
): Found => ({ at, item: { key, kind: 'warning', title: note.text, detail, time } });

function rowFindings(row: PlainRow, day: Day, now: number): Found[] {
  // A port call's warnings and booking are on its stay's Check in row.
  if (row.type === 'port' || isOver(row, day, now)) return [];
  const meal = row.type === 'activity' ? row.activity : null;
  const picked = meal && day.selectedMeals.get(meal._id);
  const candidate = picked ? meal.options?.find((o) => o._id === picked._id) : undefined;
  const shown = [rowShows(row), ...(candidate ? [optionShows(candidate)] : [])];
  const seen = new Set<string>();
  const warnings = shown.flatMap(({ notes }) =>
    warningsOf(notes).filter((note) => !seen.has(note._id) && seen.add(note._id)),
  );
  const booking = shown.find((s) => s.booking && isOpenBooking(s.booking.status))?.booking;
  if (!warnings.length && !booking) return [];
  const { key, title, time } = itemOf(row, day);
  const at = rowOrder(row);
  const found = warnings.map((note) => warningFound(at, `${key}:${note._id}`, note, title, time));
  if (booking) {
    const detail = booking.status === 'planning' ? 'Still to book' : 'Requested, not confirmed';
    found.push({ at, item: { key: `${key}:todo`, kind: 'todo', title, detail, time } });
  }
  return found;
}

// Everything under `rows`, the plans the reader has open included.
function collect(rows: DayRow[], day: Day, now: number, picked: ReadonlySet<string>): Found[] {
  return flattenStayBoundaries(rows).flatMap((row): Found[] => {
    if (row.type !== 'box') return rowFindings(row, day, now);
    return tracksByGroup(row.tracks).flatMap((group): Found[] => {
      const active = activeTrackOf(group);
      if (!active) return [];
      const inside = collect(active.rows, day, now, picked);
      const notes = warningsOf(active.notes).map((note) =>
        warningFound(
          row.order,
          `${active.scenario._id}:${note._id}`,
          note,
          active.scenario.label,
          null,
        ),
      );
      const decision = group.length > 1 && !picked.has(active.groupKey);
      return [
        ...(decision ? decisionOf(group, active, row.order, day, now) : []),
        ...notes,
        ...inside,
      ];
    });
  });
}

// The earliest thing to do in a plan's rows, the plans open inside it included; a
// lodging's morning card isn't one.
function firstOf(rows: DayRow[]): PlainRow | null {
  let first: PlainRow | null = null;
  for (const row of rows) {
    const found = row.type === 'box' ? firstOf(activeTrackOf(row.tracks)?.rows ?? []) : row;
    if (found && found.type !== 'stay' && (!first || rowOrder(found) < rowOrder(first))) {
      first = found;
    }
  }
  return first;
}

// A choice between plans the reader hasn't made, until the plan showing begins: at
// its first row, else where the box sits.
function decisionOf(
  group: ScenarioTrack[],
  active: ScenarioTrack,
  anchor: number,
  day: Day,
  now: number,
): Found[] {
  const first = firstOf(active.rows);
  const at = first ? rowOrder(first) : anchor;
  if (at <= now) return [];
  return [
    {
      at,
      item: {
        key: `plan:${active.groupKey}`,
        kind: 'decision',
        title: 'Choose a plan',
        detail: group.map((track) => track.scenario.label).join(' or '),
        time: first ? itemOf(first, day).time || null : null,
      },
    },
  ];
}

const endOf = (alert: NwsAlert) => Date.parse(alert.ends);

const until = (alert: NwsAlert, date: string) =>
  endOf(alert) ? `until ${alertEndLabel(alert, date)}` : null;

function alertItem(alert: NwsAlert, date: string): AttentionItem {
  return {
    key: `alert:${alert.id}`,
    kind: 'alert',
    title: alert.event,
    // A headline says when it ends; the description doesn't.
    detail: alert.headline ?? dotted([alert.description, until(alert, date)]),
    time: null,
    severity: alert.severity,
    more: [alert.description, alert.instruction, alert.areaDesc].filter(Boolean).join('\n\n'),
  };
}

// `day` is today's, `now` epoch milliseconds, `picked` the keys of the plan groups
// the reader has chosen a plan in, `alerts` the weather alerts loaded for the day.
// Weather first, then the day's own warnings, then the rest in time order.
export function attentionFor(
  day: Day,
  now: number,
  picked: ReadonlySet<string>,
  alerts: readonly NwsAlert[],
): AttentionItem[] {
  const own = warningsOf(day.notes).map((note) =>
    warningFound(-Infinity, `day:${note._id}`, note, null, null),
  );
  const found = [...own, ...collect(day.rows, day, now, picked)].sort((a, b) => a.at - b.at);
  return [
    ...alerts.filter((alert) => !(endOf(alert) <= now)).map((alert) => alertItem(alert, day.date)),
    ...found.map(({ item }) => item),
  ];
}
