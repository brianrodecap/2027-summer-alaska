import { bookingById } from './bookings';
import { openRows } from './tripModel';
import type { Booking, DayRow } from './types';

// Whether a day's bookings are all made: 'booked' when every booking its entries point
// at is booked, 'todo' when any is still to book or only requested, null when nothing
// on the day takes a booking. Counts the plan the reader has selected, once per
// booking document, and a stay only on the day it checks in.
export type DayBookingState = 'booked' | 'todo' | null;

function bookingIdsIn(rows: DayRow[]): Set<string> {
  const ids = new Set<string>();
  for (const row of openRows(rows)) {
    // A stay's booking is the day's to make only on the day it begins: on the days
    // after it is the one already made, and on its last day it is the one slept in.
    if (row.type === 'stay' && row.relation !== 'Check in' && row.relation !== 'Overnight')
      continue;
    if (row.type === 'port') continue; // its stay's Check in row holds the booking
    const entity =
      row.type === 'activity' ? row.activity : row.type === 'stay' ? row.stay : row.transit;
    if (entity.bookingId) ids.add(entity.bookingId);
  }
  return ids;
}

export function dayBookingState(day: { rows: DayRow[] }, bookings: Booking[]): DayBookingState {
  const ids = bookingIdsIn(day.rows);
  // A cancelled booking is not one still to make.
  const statuses = [...ids]
    .flatMap((id) => bookingById(bookings, id)?.status ?? [])
    .filter((status) => status !== 'cancelled');
  if (!statuses.length) return null;
  return statuses.every((status) => status === 'booked') ? 'booked' : 'todo';
}
