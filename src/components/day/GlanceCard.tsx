import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Skeleton from '@mui/material/Skeleton';
import { alpha } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { type ReactNode, useMemo } from 'react';

import { useLegMode } from '../../hooks/useLegMode';
import { useLegTravel } from '../../hooks/useLegTravel';
import { useNowOn } from '../../hooks/useNow';
import { bookingPanel, statusLabel } from '../../model/bookingDetails';
import { isOpenBooking } from '../../model/bookings';
import { dotted, formatMinutes, lodgingBits } from '../../model/formatting';
import { type Glance, glanceFor, glanceLegs } from '../../model/glance';
import { type TravelLeg } from '../../model/listHops';
import { mapsUrlTo } from '../../model/mapsChain';
import { placePhone } from '../../model/places';
import type { RowItem } from '../../model/rowItem';
import { stayName, stayRoom } from '../../model/stayPlaces';
import { addDaysStr, buildDirectionsUrl, dateOnly, routeStop } from '../../model/tripModel';
import type { Day, EnrichedStay } from '../../model/types';
import { useLiveDays } from '../../state/useLiveDays';
import { BRAND_CREAM, BRAND_NAVY } from '../../theme';
import { usePlaceDetails } from '../detail/usePlaceDetails';
import { materialIcon } from '../shared/materialIcon';
import { OUTSIDE_LINK_PROPS } from '../shared/outsideLink';
import { POSTER_GOLD } from './art/posterColors';

const CallIcon = materialIcon('call');
const DirectionsIcon = materialIcon('directions');

// Trip mode's top card, which follows the clock (glanceFor). Only today's day has
// one.
export function GlanceCard({ day }: { day: Day }) {
  const now = useNowOn(day.date, day.clock);
  return now === null ? null : <TodayCard day={day} now={now} />;
}

function TodayCard({ day, now }: { day: Day; now: number }) {
  const { byDate } = useLiveDays();
  const tomorrow = byDate.get(addDaysStr(day.date, 1)) ?? null;
  const legs = useMemo(() => glanceLegs(day, tomorrow), [day, tomorrow]);
  const { value: travel, loading } = useLegTravel(legs);
  // Which card it is can turn on a drive time, so none is picked until they're in.
  if (loading) {
    return <Skeleton variant="rounded" height={150} sx={{ mx: 2, mt: 1.5 }} />;
  }
  const glance = glanceFor(day, tomorrow, now, travel);
  if (!glance) return null;
  if (glance.kind === 'tonight') {
    return <TonightCard stay={glance.stay} today={day.date} next={glance.next} />;
  }
  // Tomorrow's card has nowhere to go yet.
  const way = glance.kind === 'tomorrow' ? null : <DirectionsButton legs={glance.legs} />;
  return <Card {...contentOf(glance)} action={way} />;
}

// Google Maps directions from where the reader is to the card's stop.
function DirectionsButton({ legs }: { legs: TravelLeg[] }) {
  const href = mapsUrlTo(legs, useLegMode());
  return href ? <DirectionsLink href={href} /> : null;
}

function DirectionsLink({ href }: { href: string }) {
  return (
    <Button
      variant="contained"
      size="large"
      fullWidth
      startIcon={<DirectionsIcon />}
      href={href}
      {...OUTSIDE_LINK_PROPS}
      sx={{
        mt: 1.5,
        bgcolor: POSTER_GOLD,
        color: BRAND_NAVY,
        '&:hover': { bgcolor: alpha(POSTER_GOLD, 0.85) },
      }}
    >
      Directions
    </Button>
  );
}

// Where you sleep: the room, what's paid, and a call to the front desk.
function TonightCard({
  stay,
  today,
  next,
}: {
  stay: EnrichedStay;
  today: string;
  next: RowItem[];
}) {
  const place = stay.lodging?.place;
  const stop = place ? routeStop(place) : null;
  const { details } = usePlaceDetails(place?.id ?? null);
  const phone = placePhone(details, place);
  const { booking } = stay;
  // An unconfirmed room says so ahead of what is owed on it.
  const payment =
    booking &&
    (dotted([
      isOpenBooking(booking.status) && statusLabel(booking.status),
      bookingPanel(booking, dateOnly(stay.checkInAt), today).summary,
    ]) ??
      statusLabel(booking.status));
  return (
    <Card
      label="Tonight"
      headline={stayName(stay) ?? 'Lodging still open'}
      detail={dotted([...lodgingBits(stayRoom(stay)), payment])}
      action={
        <>
          {stop && <DirectionsLink href={buildDirectionsUrl(null, stop, [])} />}
          {phone && (
            <Button
              variant="outlined"
              size="small"
              color="inherit"
              startIcon={<CallIcon />}
              href={`tel:${phone}`}
              sx={{ mt: 1 }}
            >
              Call
            </Button>
          )}
        </>
      }
      next={next}
    />
  );
}

interface Content {
  label: string;
  headline: string;
  detail: string | null;
  next: RowItem[];
  action?: ReactNode;
}

function contentOf(glance: Exclude<Glance, { kind: 'tonight' }>): Content {
  switch (glance.kind) {
    case 'leave':
      return {
        label: 'Leave by',
        headline: glance.leaveBy,
        detail: dotted([
          `${glance.item.title} by ${glance.item.time}`,
          formatMinutes(glance.minutes),
          `${glance.miles} mi`,
        ]),
        next: glance.next,
      };
    case 'next': {
      const { item, arriving, miles, from } = glance;
      return {
        label: 'Next stop',
        headline: item.title,
        detail: dotted([
          item.time && (arriving ? `Arrive ${item.time}` : item.time),
          miles !== null && `${miles} mi from ${from}`,
        ]),
        next: glance.next,
      };
    }
    case 'tomorrow': {
      const { item, title } = glance;
      const choices = glance.choices.map((group) => group.join(' or '));
      return {
        label: 'Tomorrow',
        headline: (item && dotted([item.time, item.title])) || title,
        detail: dotted([item && title, ...choices]),
        next: glance.next,
      };
    }
  }
}

function Card({ label, headline, detail, next, action }: Content) {
  return (
    <Box
      component="section"
      aria-label={label}
      data-testid="glance-card"
      sx={{ mx: 2, mt: 1.5, p: 2, borderRadius: 1, bgcolor: BRAND_NAVY, color: BRAND_CREAM }}
    >
      <Typography
        variant="overline"
        component="div"
        sx={{ color: POSTER_GOLD, lineHeight: 1.4, letterSpacing: '0.14em' }}
      >
        {label}
      </Typography>
      <Typography variant="h5" component="div" sx={{ fontWeight: 700 }}>
        {headline}
      </Typography>
      {detail && (
        <Typography variant="body2" sx={{ opacity: 0.85 }}>
          {detail}
        </Typography>
      )}
      {action}
      {next.length > 0 && (
        <Box
          component="ul"
          sx={{
            m: 0,
            mt: 1.5,
            pt: 1,
            pl: 0,
            listStyle: 'none',
            borderTop: 1,
            borderColor: alpha(BRAND_CREAM, 0.2),
          }}
        >
          {next.map((item) => (
            <Typography key={item.key} component="li" variant="body2" noWrap sx={{ py: 0.25 }}>
              {dotted([item.time, item.title])}
            </Typography>
          ))}
        </Box>
      )}
    </Box>
  );
}
