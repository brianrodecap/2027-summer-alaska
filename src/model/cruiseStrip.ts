// A cruise day's strip: where the day falls in the voyage, the stop the ship makes
// today (its time ashore, or its scenic window) and the next thing after it. Pure.
import {
  activityHeadline,
  dateOnly,
  diffMinutesIso,
  openRows,
  orderInstant,
  portCallAt,
  portCallsOn,
  portCallWarningFor,
  rowShows,
  type TripClock,
} from './tripModel';
import type { Booking, DayRow, PortCall, Stay, TimeLabel } from './types';

export type CruiseStay = Pick<
  Stay,
  'checkInAt' | 'checkOutAt' | 'portCalls' | 'onboard' | 'clockZone'
>;

// Today's stop, from the ship's arrival to all aboard.
export interface CruiseToday {
  kind: PortCall['kind'];
  label: string;
  arrivesAt: string;
  departsAt: string;
  // How long the stop lasts, on the stop's own clock.
  minutes: number;
  // How far through the stop the clock says it is, 0 to 1.
  progressAt: (now: number) => number;
  // Whole minutes until the stop ends; null before it starts or after it ends.
  minutesLeftAt: (now: number) => number | null;
  endedAt: (now: number) => boolean;
}

// What comes after today: the next stop (either end can be unprinted), else the
// disembarkation.
export interface CruiseNext {
  kind: PortCall['kind'] | 'disembark';
  label: string;
  date: string;
  arrivesAt: string | null;
  departsAt: string | null;
}

// An Activity that isn't a meal and isn't aboard the ship, on a port day: what the
// party does ashore.
export interface CruiseExcursion {
  id: string;
  label: string;
  // The wall-clock times it runs; null when the Activity has no clock time.
  startAt: string | null;
  endAt: string | null;
  // The time of day it is given instead ("Morning") when it has no clock time.
  timeLabel: TimeLabel | null;
  // The booking as the timeline shows it: a shared one only on its first Activity.
  booking: Booking | null;
  // Why it doesn't fit the ship's time in port (portCallWarningFor), else null.
  warning: string | null;
}

export interface CruiseStrip {
  // The voyage counts every date from embarking to disembarking.
  dayNumber: number;
  totalDays: number;
  today: CruiseToday | null;
  // Only on a port day; empty when nothing is planned ashore.
  excursions: CruiseExcursion[];
  next: CruiseNext;
}

const MINUTES_PER_DAY = 24 * 60;
const daysBetween = (a: string, b: string) =>
  Math.round(diffMinutesIso(`${a}T00:00`, `${b}T00:00`) / MINUTES_PER_DAY);

// A stop with both ends printed has a window to measure; one without has none.
type TimedCall = PortCall & { arrivesAt: string; departsAt: string };
const isTimed = (call: PortCall): call is TimedCall => !!call.arrivesAt && !!call.departsAt;

function todaysStop(call: TimedCall, clock: TripClock): CruiseToday {
  const zone = call.place.timeZone ?? null;
  const start = orderInstant({ at: call.arrivesAt, zone }, clock);
  const end = orderInstant({ at: call.departsAt, zone }, clock);
  return {
    kind: call.kind,
    label: call.place.label,
    arrivesAt: call.arrivesAt,
    departsAt: call.departsAt,
    minutes: Math.round((end - start) / 60_000),
    progressAt: (now) =>
      end > start ? Math.min(1, Math.max(0, (now - start) / (end - start))) : 0,
    minutesLeftAt: (now) => (now < start || now >= end ? null : Math.ceil((end - now) / 60_000)),
    endedAt: (now) => now >= end,
  };
}

// The strip for a date, or null when no ship stay is under way: from the day
// embarking through the day before disembarking, so the strip sits on the days
// aboard and not on the day the party leaves the ship. A cruise without stops
// has no voyage to show.
export function cruiseStrip(
  stays: CruiseStay[],
  date: string,
  clock: TripClock,
  rows: DayRow[],
): CruiseStrip | null {
  const stay = stays.find(
    (s) =>
      s.onboard?.kind === 'ship' &&
      !!s.portCalls?.length &&
      dateOnly(s.checkInAt) <= date &&
      date < dateOnly(s.checkOutAt),
  );
  if (!stay?.onboard) return null;
  const first = dateOnly(stay.checkInAt);
  const last = dateOnly(stay.checkOutAt);
  // A port beats a scenic pass (the day is spent ashore), as dayKind does.
  const timed = portCallsOn([stay], date).filter(isTimed);
  const todays = timed.find((c) => c.kind === 'port') ?? timed[0];
  // The next stop starts on a later date, or later today than today's stop does.
  const later = [...(stay.portCalls ?? [])]
    .sort((a, b) => portCallAt(a).localeCompare(portCallAt(b)))
    .find(
      (c) =>
        dateOnly(portCallAt(c)) > date ||
        (!!todays && c !== todays && portCallAt(c) > todays.arrivesAt),
    );
  const next: CruiseNext = later
    ? {
        kind: later.kind,
        label: later.place.label,
        date: dateOnly(portCallAt(later)),
        arrivesAt: later.arrivesAt,
        departsAt: later.departsAt,
      }
    : {
        kind: 'disembark',
        label: stay.onboard.leaveAt.label,
        date: last,
        arrivesAt: stay.checkOutAt,
        departsAt: null,
      };
  const excursions =
    todays?.kind === 'port'
      ? openRows(rows)
          .filter((row) => row.type === 'activity')
          .filter(({ activity }) => !activity.mealType && !activity.place?.onboard)
          .sort((a, b) => a.event.instant - b.event.instant)
          .map((row) => ({
            id: row.activity._id,
            label: activityHeadline(row.activity),
            startAt: row.event.fuzzy ? null : row.event.at,
            endAt: row.event.fuzzy ? null : row.event.endAt,
            timeLabel: row.activity.timeLabel,
            booking: rowShows(row).booking,
            warning: portCallWarningFor(row.activity, [stay]),
          }))
      : [];
  return {
    dayNumber: daysBetween(first, date) + 1,
    totalDays: daysBetween(first, last) + 1,
    today: todays ? todaysStop(todays, clock) : null,
    excursions,
    next,
  };
}
