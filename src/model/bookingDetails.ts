// What an open card spells out about one booking beyond its chip: what was
// paid and what is still due, each line's own payment state, and who sold it.
// Pure — BookingDetails renders these. Payment states come from
// the budget's lineBucket, so a card and the budget always agree.
import {
  bookedThroughName,
  bookedThroughNumber,
  bookingFixedCharges,
  sumMoney,
  travelerPrices,
} from './bookings';
import { dotted } from './formatting';
import {
  type BookingPaymentSummary,
  bookingPaymentSummary,
  formatLongDate,
  formatMoney,
  lineBucket,
  packageTotal,
  packageUnits,
} from './tripModel';
import type { Booking, BookingStatus, FixedCharge, Package, Payable } from './types';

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

// A booking's confirmation number; null when it is blank (empty or spaces).
export const confirmationOf = (booking: Booking): string | null =>
  booking.confirmationNumber?.trim() || null;

// A fee paid at the property (a resort fee, parking) is a line of its holder's
// charges, not a package: a package is what the booking includes or adds, with
// benefits or named travelers, and a status and confirmation number of its own.
// A fee with benefits, travelers, its own confirmation number or a status other than
// its holder's stays a package. Returns the fees as charges (a nightly rate times the
// nights) and the packages that remain.
export function splitAtPropertyFees(
  packages: Package[] | null | undefined,
  nights: number | null,
  holderStatus: BookingStatus,
): { fees: FixedCharge[]; rest: Package[] } {
  const fees: FixedCharge[] = [];
  const rest: Package[] = [];
  for (const pkg of packages ?? []) {
    const units = packageUnits(pkg, nights);
    const isFee =
      pkg.payable === 'atProperty' &&
      !pkg.benefits?.length &&
      !pkg.travelers?.length &&
      !pkg.confirmationNumber?.trim() &&
      pkg.status === holderStatus;
    const amount = isFee ? packageTotal(pkg, units) : null;
    if (!amount || !pkg.cost) {
      rest.push(pkg);
      continue;
    }
    fees.push({
      label: units > 1 ? `${pkg.name} (${units} nights × ${formatMoney(pkg.cost)})` : pkg.name,
      amount,
      payable: 'atProperty',
    });
  }
  return { fees, rest };
}

// What the booking details panel lists — each traveler's fare lines and each fixed
// charge (with any `fees` of its holder), their total, the payment summary and the
// seller — and whether it shows at all (when it has any of those) and opens on its
// own (while money is still due). The total shows only when it adds lines up.
export function bookingPanel(
  booking: Booking,
  date: string | null,
  today: string,
  fees: FixedCharge[] = [],
) {
  const payments = bookingPaymentSummary(booking, date, today);
  const summary = paymentSummaryLine(booking, payments);
  const seller = bookedThroughLabel(booking.bookedThrough);
  const travelers = travelerPrices(booking);
  const fixed = [...(bookingFixedCharges(booking) ?? []), ...fees];
  const amounts = [
    ...travelers.flatMap((t) => t.lines.map((l) => l.amount)),
    ...fixed.map((c) => c.amount),
  ];
  // A total across currencies would add unlike amounts.
  const oneCurrency = amounts.every((m) => m.currency === amounts[0].currency);
  const total = amounts.length > 1 && oneCurrency ? sumMoney(amounts) : null;
  return {
    summary,
    seller,
    travelers,
    fixed,
    total,
    show: Boolean(summary || seller || amounts.length > 0),
    startOpen: payments.due.length > 0,
  };
}
