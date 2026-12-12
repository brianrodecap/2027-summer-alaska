import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { type ReactNode, useMemo } from 'react';

import { useToday } from '../../hooks/useToday';
import { bookingPanel, confirmationOf, priceLineLabel } from '../../model/bookingDetails';
import { travelerName } from '../../model/cardTravelers';
import { bookingCoverageLabels } from '../../model/editForms';
import { formatMoney } from '../../model/tripModel';
import type { Booking, FixedCharge, Money, Payable } from '../../model/types';
import { useTravelerNames } from '../../state/useTravelerNames';
import { useTripData } from '../../state/useTripData';
import { ConfirmationNumber } from './ConfirmationNumber';
import { renderMaterialIcon } from './materialIcon';

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2">{children}</Typography>
    </>
  );
}

// An amount with its payment state beside it. Each wraps whole, so a narrow phone
// drops the state to the next line instead of breaking "due Apr 18, 2027".
function Amount({
  amount,
  state,
  end = false,
}: {
  amount: Money | null;
  state?: string | null;
  end?: boolean;
}) {
  return (
    <Box
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        columnGap: 0.75,
        justifyContent: end ? 'flex-end' : 'flex-start',
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>
        {formatMoney(amount)}
      </Typography>
      {state && (
        <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
          {`· ${state}`}
        </Typography>
      )}
    </Box>
  );
}

function PriceRow({
  label,
  detail,
  amount,
  state,
}: {
  label: string;
  detail?: string;
  amount: Money | null;
  state?: string | null;
}) {
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 1.5 }}>
      <Typography variant="body2">{label}</Typography>
      <Box sx={{ ml: 'auto' }}>
        <Amount amount={amount} state={state} end />
      </Box>
      {detail && (
        <Typography variant="caption" color="text.secondary" sx={{ flexBasis: '100%' }}>
          {detail}
        </Typography>
      )}
    </Box>
  );
}

// Everything a booking records past its chip: the paid/due summary, the
// seller, each traveler's fare lines (with ticket numbers) and each fixed
// charge, in a panel that opens on its own while money is still due; then,
// always in view, what else the same booking pays for. `date` is the day the
// booked entity starts; `entityId` is the entity that owns the booking on
// this view, left out of "also covers". The confirmation number comes first, on
// its own line; `room` is the first line of the panel.
export function BookingDetails({
  booking,
  date,
  entityId,
  room = null,
  fees = [],
}: {
  booking: Booking;
  date: string | null;
  entityId: string;
  room?: string | null;
  // Charges its holder adds, paid apart from the booking (a stay's resort fee).
  fees?: FixedCharge[];
}) {
  const { data } = useTripData();
  const today = useToday();
  const alsoCovers = useMemo(
    () => (data ? bookingCoverageLabels(data, booking._id, entityId) : []),
    [data, booking._id, entityId],
  );
  const names = useTravelerNames();

  const panel = bookingPanel(booking, date, today, fees);
  const { summary, seller, travelers, fixed, total } = panel;
  const number = confirmationOf(booking);
  const state = (payable: Payable | undefined) => priceLineLabel(payable, booking, date, today);

  return (
    <>
      {number && <ConfirmationNumber key={number} number={number} />}
      {(panel.show || room) && (
        <Accordion
          defaultExpanded={panel.startOpen}
          disableGutters
          elevation={0}
          sx={{ mt: 0.5, bgcolor: 'transparent', '&::before': { display: 'none' } }}
        >
          <AccordionSummary
            sx={{ px: 0, minHeight: 40 }}
            expandIcon={renderMaterialIcon('expand_more')}
          >
            <Typography variant="subtitle2">Booking details</Typography>
          </AccordionSummary>
          <AccordionDetails sx={{ px: 0, pt: 0 }}>
            <Stack spacing={0.75}>
              {room && (
                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(5.5rem, auto) 1fr',
                    columnGap: 2,
                  }}
                >
                  <DetailRow label="Room">{room}</DetailRow>
                </Box>
              )}
              {travelers.map((t) => {
                const name = travelerName(names, t.travelerId);
                const ticket = t.ticketNumber ? `Ticket ${t.ticketNumber}` : undefined;
                if (t.lines.length === 1) {
                  const [line] = t.lines;
                  return (
                    <PriceRow
                      key={t.travelerId}
                      label={name}
                      detail={ticket}
                      amount={line.amount}
                      state={state(line.payable)}
                    />
                  );
                }
                return (
                  <Stack key={t.travelerId} spacing={0.5}>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                      {name}
                      {ticket && (
                        <Typography component="span" variant="caption" color="text.secondary">
                          {` · ${ticket}`}
                        </Typography>
                      )}
                    </Typography>
                    {t.lines.map((line, i) => (
                      <Amount key={i} amount={line.amount} state={state(line.payable)} />
                    ))}
                  </Stack>
                );
              })}
              {fixed.map((c, i) => (
                <PriceRow
                  key={`${c.label}-${i}`}
                  label={c.label}
                  amount={c.amount}
                  state={state(c.payable)}
                />
              ))}
              {total && (
                <Box
                  sx={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontWeight: 700,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  <Typography variant="body2" sx={{ fontWeight: 'inherit' }}>
                    Total
                  </Typography>
                  <Typography variant="body2" sx={{ fontWeight: 'inherit' }}>
                    {formatMoney(total)}
                  </Typography>
                </Box>
              )}
              {summary && (
                <Typography variant="body2" color="text.secondary">
                  {summary}
                </Typography>
              )}
              {seller && (
                <Typography variant="body2" color="text.secondary">
                  Booked through {seller}
                </Typography>
              )}
            </Stack>
          </AccordionDetails>
        </Accordion>
      )}
      {alsoCovers.length > 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Same booking also covers {alsoCovers.join(', ')}.
        </Typography>
      )}
    </>
  );
}
