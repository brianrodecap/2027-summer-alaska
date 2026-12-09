import type { DayKind } from './dayKind';
import { wholeDays } from './moveToDay';

// The words on a day's poster, from the day alone.

export interface PosterCaption {
  number: string; // the day of the month: "29"
  dayLine: string; // "Tue · June · Day 4"
}

const utcParts = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });

const dayOfMonth = (date: string) => String(Number(date.slice(8, 10)));

// `tripStart` is the trip's first date, which makes `date` its Day 1, 2, ...; a date
// before the start has no day number.
export function posterCaption(date: string, tripStart: string | null): PosterCaption {
  const weekday = utcParts(date, { weekday: 'short' });
  const month = utcParts(date, { month: 'long' });
  const dayOfTrip = tripStart === null ? 0 : wholeDays(tripStart, date) + 1;
  return {
    number: dayOfMonth(date),
    dayLine: [weekday, month, ...(dayOfTrip >= 1 ? [`Day ${dayOfTrip}`] : [])].join(' · '),
  };
}

// "Tue 29": the date as a day's pinned strip has room for it.
export function shortDate(date: string): string {
  return `${utcParts(date, { weekday: 'short' })} ${dayOfMonth(date)}`;
}

const COUNT_WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];

// The stamp naming the kind of day; none for a day spent staying put.
export function kindStamp(kind: DayKind, plans: number): string | null {
  switch (kind) {
    case 'drive':
      return 'Drive day';
    case 'flight':
      return 'Flight day';
    case 'port':
      return 'In port';
    case 'sea':
      return 'At sea';
    case 'scenario':
      return `${COUNT_WORDS[plans] ?? plans} plans`;
    case 'stay':
      return null;
  }
}

export interface StripCell {
  date: string;
  weekday: string; // "Tue"
  number: string; // "29"
  month: string | null; // "Jul", on the first date shown of each month
  today: boolean;
  name: string; // "Tuesday, June 29", for a screen reader
}

// The cells of the date strip, for `dates` in order.
export function stripCells(dates: string[], today: string): StripCell[] {
  return dates.map((date, i) => ({
    date,
    weekday: utcParts(date, { weekday: 'short' }),
    number: dayOfMonth(date),
    month:
      date.slice(0, 7) === dates[i - 1]?.slice(0, 7) ? null : utcParts(date, { month: 'short' }),
    today: date === today,
    name: utcParts(date, { weekday: 'long', month: 'long', day: 'numeric' }),
  }));
}
