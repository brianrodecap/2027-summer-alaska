// What Trip mode's cards say about one row of today's list: its title and time, and the
// time it can't be late for (leaves, deadlineOf). Shared by the top card (glance.ts) and
// the list of what can bite (attention.ts).
import { clockSuffix } from './dayClocks';
import { isScheduled } from './dayMap';
import { portCallRowLabel } from './entityDetails';
import { dragIdOf } from './reorder';
import { stayName } from './stayPlaces';
import {
  activityHeadline,
  flattenStayBoundaries,
  formatTime,
  stayZone,
  type ZonedTime,
} from './tripModel';
import type { Day, DayRow } from './types';

export type PlainRow = Exclude<DayRow, { type: 'box' }>;

// A day's rows in the order the list shows them, boxes opened into their open tabs.
// A box with a tab open for each of two plan groups is read in time order across them.
export function listed(rows: DayRow[]): PlainRow[] {
  return flattenStayBoundaries(rows).flatMap((row): PlainRow[] => {
    if (row.type !== 'box') return [row];
    const open = row.tracks.filter((track) => track.active).map((track) => listed(track.rows));
    if (open.length < 2) return open.flat();
    return open.flat().sort((a, b) => (a.event?.instant ?? 0) - (b.event?.instant ?? 0));
  });
}

export interface RowItem {
  key: string;
  title: string;
  // "6:30am", with the clock's name on a day the clock moves, or "Afternoon".
  time: string;
}

// Whether a row is a flight, ferry, bus or ship leaving.
export function leaves(row: PlainRow): boolean {
  if (row.type === 'port') return row.phase === 'depart';
  return row.type === 'transit' && row.phase === 'depart' && isScheduled(row.transit);
}

// The time a row can't be late for, on its own clock; null for one that can slip.
export function deadlineOf(row: PlainRow): ZonedTime | null {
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

export function timeText(day: Day, time: ZonedTime): string {
  // The card shows a time apart from its row, so it names the clock whenever the day moves it.
  return `${formatTime(time.at)}${clockSuffix(day, time, true)}`;
}

export function itemOf(row: PlainRow, day: Day): RowItem {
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
