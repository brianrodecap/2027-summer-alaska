import Box from '@mui/material/Box';
import { useTheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useMemo } from 'react';

import { useNowOn } from '../../hooks/useNow';
import { dayDriveStrip, type DriveMark, labelledMarks } from '../../model/driveStrip';
import { formatMinutes } from '../../model/formatting';
import { addDaysStr, formatTime } from '../../model/tripModel';
import type { Day } from '../../model/types';
import { useTripData } from '../../state/useTripData';
import { pct } from './stripLayout';
import { Stat, StripBar, StripCard } from './StripParts';

// How much of the road a name needs under the bar on a phone.
const NAME_GAP = 0.22;

// A name sits under its stop, hanging off the bar's end at the two ends.
const NAME_ANCHOR = {
  start: { shift: '0', align: 'left' },
  between: { shift: '-50%', align: 'center' },
  finish: { shift: '-100%', align: 'right' },
} as const;

// Trip mode's drive day strip, under the poster: the route's miles and driving time,
// and a bar along the road in the route variant's color, with its stops on it and a
// marker where the clock says the party is today.
export function DriveStrip({ day }: { day: Day }) {
  const { data } = useTripData();
  const routes = data?.routes;
  const strip = useMemo(
    () => (routes ? dayDriveStrip(day.transits, routes, day.clock) : null),
    [day.transits, routes, day.clock],
  );
  // A drive that runs past midnight is still under way on the next date.
  const nowToday = useNowOn(day.date, day.clock);
  const nowNext = useNowOn(addDaysStr(day.date, 1), day.clock);
  const now = nowToday ?? nowNext;
  const color = useTheme().palette.routeVariants[strip?.colorIndex ?? 0];
  if (!strip) return null;
  const progress = now === null ? null : strip.progressAt(now);
  const names = labelledMarks(strip.marks, NAME_GAP);
  return (
    <StripCard testId={`drive-strip-${day.date}`}>
      <Box sx={{ display: 'flex' }}>
        <Stat value={`${strip.miles} mi`} label="planned route" />
        <Stat value={formatMinutes(strip.drivingMinutes)} label="driving" divided />
        <Stat value={formatTime(strip.arrivesAt)} label="arrive" divided />
      </Box>
      <StripBar progress={progress} color={color} label="Planned progress along the route">
        {strip.marks.map((mark) => (
          <Dot key={`${mark.label}-${mark.at}`} mark={mark} color={color} />
        ))}
      </StripBar>
      <Box sx={{ position: 'relative', height: 58, mx: 0.75 }}>
        {names.map((mark) => {
          const anchor = NAME_ANCHOR[mark.end ?? 'between'];
          return (
            <Typography
              key={`${mark.label}-${mark.at}`}
              variant="caption"
              color="text.secondary"
              sx={{
                position: 'absolute',
                left: pct(mark.fraction),
                transform: `translateX(${anchor.shift})`,
                textAlign: anchor.align,
                lineHeight: 1.25,
                maxWidth: pct(NAME_GAP + 0.04),
                width: 'max-content',
              }}
            >
              <Box
                component="span"
                sx={{
                  display: '-webkit-box',
                  WebkitBoxOrient: 'vertical',
                  WebkitLineClamp: 2,
                  overflow: 'hidden',
                }}
              >
                {mark.label}
              </Box>
              {formatTime(mark.at)}
            </Typography>
          );
        })}
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ fontStyle: 'italic' }}>
        Progress follows the clock against the planned times, not GPS.
      </Typography>
    </StripCard>
  );
}

function Dot({ mark, color }: { mark: DriveMark; color: string }) {
  const size = mark.end ? 12 : 9;
  return (
    <Box
      sx={{
        position: 'absolute',
        left: pct(mark.fraction),
        top: '50%',
        width: size,
        height: size,
        ml: `${-size / 2}px`,
        mt: `${-size / 2}px`,
        borderRadius: '50%',
        bgcolor: 'background.default',
        border: 2,
        borderColor: color,
      }}
    />
  );
}
