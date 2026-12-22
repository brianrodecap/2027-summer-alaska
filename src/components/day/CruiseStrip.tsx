import Box from '@mui/material/Box';
import { useTheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useMemo } from 'react';

import { useHasPassed, useNowOn } from '../../hooks/useNow';
import {
  type CruiseExcursion,
  type CruiseNext,
  type CruiseStrip as Strip,
  cruiseStrip,
} from '../../model/cruiseStrip';
import { shortDate } from '../../model/dayPoster';
import { formatMinutes } from '../../model/formatting';
import { formatTime } from '../../model/tripModel';
import type { Day } from '../../model/types';
import { BookingChip } from '../shared/BookingChip';
import { pct } from './stripLayout';
import { Stat, StripBar, StripCard } from './StripParts';

const NEXT_WORD = { port: 'Port', scenic: 'Scenic cruising', disembark: 'Disembark' } as const;

// Which of the theme's routeVariants colors each kind of stop draws in.
const STOP_COLOR = { port: 0, scenic: 2 } as const;

const sectionSx = { borderTop: 1, borderColor: 'divider', mt: 1, pt: 1 } as const;

// What today's three stats and bar call themselves, by kind of stop.
const TODAY_WORDS = {
  port: {
    start: 'ashore',
    span: 'in port',
    over: 'was in port',
    left: 'until all aboard',
    end: 'all aboard',
    bar: 'Time ashore',
  },
  scenic: {
    start: 'scenic cruising',
    span: 'duration',
    over: 'lasted',
    left: 'left',
    end: 'ends',
    bar: 'Scenic cruising',
  },
} as const;

const nextTimes = ({ arrivesAt, departsAt }: CruiseNext) =>
  [arrivesAt, departsAt].flatMap((at) => (at ? [formatTime(at)] : [])).join('–');

// Trip mode's cruise day strip, under the poster: where the day falls in the voyage,
// today's stop (a port's time ashore up to all aboard, or a scenic window) with a
// marker where the clock says the ship is, and the next stop.
export function CruiseStrip({ day }: { day: Day }) {
  const strip = useMemo(
    () => cruiseStrip(day.stays, day.date, day.clock, day.rows),
    [day.stays, day.date, day.clock, day.rows],
  );
  const now = useNowOn(day.date, day.clock);
  const color = useTheme().palette.primary.main;
  if (!strip) return null;
  return (
    <StripCard testId={`cruise-strip-${day.date}`}>
      <Voyage strip={strip} color={color} />
      {strip.today && <Today today={strip.today} now={now} />}
      {strip.today?.kind === 'port' && <Excursions excursions={strip.excursions} />}
      <Box sx={{ ...sectionSx, pb: 0.5 }}>
        <Typography variant="caption" color="text.secondary" component="div">
          Coming up · {NEXT_WORD[strip.next.kind]}
        </Typography>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
          <Typography sx={{ fontWeight: 700 }}>{strip.next.label}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'right' }}>
            {[shortDate(strip.next.date), nextTimes(strip.next)].filter(Boolean).join(' · ')}
          </Typography>
        </Box>
      </Box>
    </StripCard>
  );
}

function Excursions({ excursions }: { excursions: CruiseExcursion[] }) {
  if (!excursions.length) {
    return (
      <Typography variant="body2" color="text.secondary" sx={sectionSx}>
        Nothing planned ashore
      </Typography>
    );
  }
  return (
    <Box sx={sectionSx}>
      {excursions.map((e) => (
        <Box key={e.id} sx={{ py: 0.75 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Typography variant="caption" color="text.secondary" sx={{ width: 92, flex: 'none' }}>
              {e.startAt
                ? [e.startAt, e.endAt].flatMap((at) => (at ? [formatTime(at)] : [])).join('–')
                : e.timeLabel}
            </Typography>
            <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }}>
              {e.label}
            </Typography>
            <BookingChip booking={e.booking} />
          </Box>
          {e.warning && (
            <Typography variant="caption" color="warning.main" component="div" sx={{ pl: 13 }}>
              {e.warning}
            </Typography>
          )}
        </Box>
      ))}
    </Box>
  );
}

function Voyage({ strip, color }: { strip: Strip; color: string }) {
  const left = strip.totalDays - strip.dayNumber;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
      <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
        <b>Day {strip.dayNumber}</b> of {strip.totalDays}
      </Typography>
      <Box
        aria-hidden
        sx={{ flex: 1, height: 4, borderRadius: 2, bgcolor: 'divider', position: 'relative' }}
      >
        <Box
          sx={{
            position: 'absolute',
            inset: 0,
            width: pct(strip.dayNumber / strip.totalDays),
            borderRadius: 2,
            bgcolor: color,
          }}
        />
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
        {left === 1 ? '1 day to go' : `${left} days to go`}
      </Typography>
    </Box>
  );
}

function Today({ today, now }: { today: NonNullable<Strip['today']>; now: number | null }) {
  const port = today.kind === 'port';
  const words = TODAY_WORDS[today.kind];
  const left = now === null ? null : today.minutesLeftAt(now);
  const ended = useHasPassed(today.endedAt);
  const stopColor = useTheme().palette.routeVariants[STOP_COLOR[today.kind]];
  return (
    <>
      <Box sx={{ display: 'flex' }}>
        <Stat value={formatTime(today.arrivesAt)} label={words.start} />
        <Stat
          value={formatMinutes(left ?? today.minutes)}
          label={left !== null ? words.left : ended ? words.over : words.span}
          divided
        />
        <Stat value={formatTime(today.departsAt)} label={words.end} divided />
      </Box>
      <StripBar
        progress={now === null ? null : today.progressAt(now)}
        color={stopColor}
        label={words.bar}
      />
      <Typography variant="caption" color="text.secondary">
        {port ? today.label : `${today.label} · nobody goes ashore`}
      </Typography>
    </>
  );
}
