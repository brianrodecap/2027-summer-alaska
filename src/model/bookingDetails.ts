// What an open card spells out about one booking beyond its chip: what was
// paid and what is still due, each line's own payment state, and who sold it.
// Pure — BookingDetails renders these. Payment states come from
// the budget's lineBucket, so a card and the budget always agree.
import {
  bookedThroughName,
  bookedThroughNumber,
  bookingCost,
  bookingFixedCharges,
  travelerPrices,
} from './bookings';
import { dotted } from './formatting';
import {
  type BookingPaymentSummary,
  bookingPaymentSummary,
  formatLongDate,
  formatMoney,
  lineBucket,
} from './tripModel';
import type { Booking, BookingStatus, Payable } from './types';

// "Booked", "Requested".
export function statusLabel(status: BookingStatus): string {
  return `${status[0].toUpperCase()}${status.slice(1)}`;
}

// "Paid $198.00 · Due $9,138.00 by Apr 18, 2027", one "Due" per due date.
export function paymentSummaryLine(
  booking: Booking,
  { spent, estimated, due }: BookingPaymentSummary,
): string | null {
  if (booking.status === 'cancelled') return 'Cancelled — not counted in the budget';
  return dotted([
    spent && `Paid ${formatMoney(spent)}`,
    ...due.map(({ when, amount }) => {
      const owed = `Due ${formatMoney(amount)}`;
      if (when === 'atProperty') return `${owed} at the property`;
      return when ? `${owed} by ${formatLongDate(when.dueBy)}` : owed;
    }),
    estimated && `Estimated ${formatMoney(estimated)}`,
  ]);
}

// One price line's payment state, in the same bucket the budget puts it:
// "paid Aug 6, 2026", "due Apr 18, 2027", "due at the property", "paid".
// null when there's nothing to say (an unscheduled estimate, or a cancelled
// booking's line that was never paid). A Package passes itself: its status
// and payable read the same way a booking line's do.
export function priceLineLabel(
  payable: Payable | undefined,
  booking: Pick<Booking, 'status'>,
  date: string | null,
  today: string,
): string | null {
  const paidAt = typeof payable === 'object' && 'paidAt' in payable ? payable.paidAt : null;
  const dueBy = typeof payable === 'object' && 'dueBy' in payable ? payable.dueBy : null;
  if (paidAt) return `paid ${formatLongDate(paidAt)}`;
  if (booking.status === 'cancelled') return null;
  const atProperty = payable === 'atProperty';
  switch (lineBucket(payable, booking, date, today)) {
    case 'spent':
      return atProperty ? 'paid at the property' : 'paid';
    case 'pending':
      if (dueBy) return `due ${formatLongDate(dueBy)}`;
      return atProperty ? 'due at the property' : 'due';
    case 'estimated':
      if (dueBy) return `due ${formatLongDate(dueBy)}`;
      return atProperty ? 'at the property' : null;
  }
}

// "Capital One Travel", or "Expedia · Conf# 7261" when the seller has its
// own confirmation number.
export function bookedThroughLabel(bookedThrough: Booking['bookedThrough']): string | null {
  const name = bookedThroughName(bookedThrough);
  if (!name) return null;
  const conf = bookedThroughNumber(bookedThrough).trim();
  return conf ? `${name} · Conf# ${conf}` : name;
}

// The chip's facts after the status: the cost, then the confirmation number.
// A blank number (empty or spaces) is left out.
export function bookingChipDetails(booking: Booking): string[] {
  const bits: string[] = [];
  const cost = formatMoney(bookingCost(booking));
  if (cost) bits.push(cost);
  const conf = booking.confirmationNumber?.trim();
  if (conf) bits.push(`Conf# ${conf}`);
  return bits;
}

// What the booking details panel lists — the payment summary, the seller, each
// traveler's fare lines and each fixed charge — and whether it shows at all (when
// it has any of those) and opens on its own (while money is still due). It has no
// total line: the booking chip above it states the total.
export function bookingPanel(booking: Booking, date: string | null, today: string) {
  const payments = bookingPaymentSummary(booking, date, today);
  const summary = paymentSummaryLine(booking, payments);
  const seller = bookedThroughLabel(booking.bookedThrough);
  const travelers = travelerPrices(booking);
  const fixed = bookingFixedCharges(booking) ?? [];
  const lineCount = travelers.reduce((n, t) => n + t.lines.length, 0) + fixed.length;
  return {
    summary,
    seller,
    travelers,
    fixed,
    show: Boolean(summary || seller || lineCount > 0),
    startOpen: payments.due.length > 0,
  };
}
