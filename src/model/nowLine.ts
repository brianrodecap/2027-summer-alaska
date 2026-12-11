// Where the Trip now-line sits in a day: directly above the first row that has
// not ended yet. A row ends at its own end (an Activity's start plus its
// duration), a part-of-day row ('Afternoon') when its window ends (see
// timeLabelWindowEnd), and any other row at the instant it happens. Rows with
// no time of their own, an all-day Activity and the stay in progress, are
// skipped. A check-out, listed first whatever its time, is skipped too once a row
// below it has ended. A scenario box counts as its open tab's rows.
import { dragIdOf } from './reorder';
import {
  clockZoneOf,
  flattenStayBoundaries,
  formatTime,
  orderInstant,
  stayRowBoundary,
  timeLabelWindowEnd,
  todayDateStr,
  type TripClock,
  wallClockAt,
} from './tripModel';
import type { DayRow } from './types';

export interface NowLine {
  // The drag id of the row the line sits above; null when every row has ended
  // and nothing follows them.
  beforeId: string | null;
  label: string;
  // The drag ids of the rows above the line: the finished ones.
  finished: ReadonlySet<string>;
}

interface Span {
  id: string;
  start: number;
  end: number;
  // What the label says once the row has started.
  until: string | null;
  checkOut: boolean;
}

// A row's own span, or null for one the line ignores.
export function spanOf(row: DayRow, date: string, clock: TripClock): Span | null {
  if (row.type === 'box' || !row.event) return null;
  const { event } = row;
  const id = dragIdOf(row, date);
  const at = (wall: string) => orderInstant({ at: wall, zone: event.zone }, clock);
  const base = {
    id,
    start: event.instant,
    checkOut: row.type === 'stay' && stayRowBoundary(row) === 'checkout',
  };
  if (row.type === 'activity' && event.fuzzy && row.activity.timeLabel) {
    const label = row.activity.timeLabel;
    if (label === 'All day') return null;
    const day = event.at.slice(0, 10);
    const windowEnd = timeLabelWindowEnd(label);
    const end = windowEnd ? at(`${day}T${windowEnd}`) : at(`${day}T23:59`) + 60_000;
    return { ...base, end, until: label.toLowerCase() };
  }
  if (event.endAt) {
    return { ...base, end: at(event.endAt), until: `until ${formatTime(event.endAt)}` };
  }
  return { ...base, end: event.instant, until: null };
}

type Entry = { span: Span } | { skipped: string };

// The day's rows in the order the list shows them, boxes opened into their open tab.
function entriesOf(rows: DayRow[], date: string, clock: TripClock): Entry[] {
  return flattenStayBoundaries(rows).flatMap((row): Entry[] => {
    if (row.type === 'box') {
      const open = row.tracks.find((track) => track.active);
      return open ? entriesOf(open.rows, date, clock) : [];
    }
    const span = spanOf(row, date, clock);
    return [span ? { span } : { skipped: dragIdOf(row, date) }];
  });
}

const idOf = (entry: Entry) => ('span' in entry ? entry.span.id : entry.skipped);

// The date where the trip is at `now`, on the trip's clock, whatever zone the reader's
// device is on. A trip with no zones at all reads the device's date.
export function tripDateAt(now: number, clock: TripClock): string {
  const device = todayDateStr(new Date(now));
  if (!clockZoneOf({ at: `${device}T00:00`, zone: null }, clock)) return device;
  return wallClockAt(now, null, clock).slice(0, 10);
}

export const isTodayOn = (date: string, now: number, clock: TripClock) =>
  tripDateAt(now, clock) === date;

// `now` is epoch milliseconds. Null when the day has no row the line can measure.
export function nowLine(
  rows: DayRow[],
  date: string,
  now: number,
  clock: TripClock,
): NowLine | null {
  const entries = entriesOf(rows, date, clock);
  const ended = (entry: Entry) => 'span' in entry && entry.span.end <= now;
  const next = entries.findIndex(
    (entry, i) =>
      'span' in entry &&
      entry.span.end > now &&
      !(entry.span.checkOut && entries.slice(i + 1).some(ended)),
  );
  if (next >= 0) {
    const { span } = entries[next] as { span: Span };
    const started = span.start <= now && span.until;
    return {
      beforeId: span.id,
      label: started ? `Now · ${span.until}` : 'Now',
      finished: new Set(entries.slice(0, next).map(idOf)),
    };
  }
  // Everything has ended: after the last measured row, above whatever follows it.
  let last = entries.length - 1;
  while (last >= 0 && !('span' in entries[last])) last--;
  if (last < 0) return null;
  const after = entries[last + 1];
  return {
    beforeId: after ? idOf(after) : null,
    label: 'Now',
    finished: new Set(entries.slice(0, last + 1).map(idOf)),
  };
}
