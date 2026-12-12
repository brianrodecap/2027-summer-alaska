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

// How much of the road a name needs under the bar on a phone.
const NAME_GAP = 0.22;

// A name sits under its stop, hanging off the bar's end at the two ends.
const NAME_ANCHOR = {
  start: { shift: '0', align: 'left' },
  between: { shift: '-50%', align: 'center' },
  finish: { shift: '-100%', align: 'right' },
} as const;

const pct = (fraction: number) => `${fraction * 100}%`;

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
    <Box sx={{ px: 2, pt: 1.5 }} data-testid={`drive-strip-${day.date}`}>
      <Box
        sx={{
          bgcolor: 'background.paper',
          borderRadius: 3,
          border: 1,
          borderColor: 'divider',
          px: 1.5,
          pt: 1.5,
          pb: 1,
        }}
      >
        <Box sx={{ display: 'flex' }}>
          <Stat value={`${strip.miles} mi`} label="planned route" />
          <Stat value={formatMinutes(strip.drivingMinutes)} label="driving" divided />
          <Stat value={formatTime(strip.arrivesAt)} label="arrive" divided />
        </Box>
        <Box
          role={progress === null ? 'img' : 'progressbar'}
          aria-label="Planned progress along the route"
          {...(progress !== null && {
            'aria-valuemin': 0,
            'aria-valuemax': 100,
            'aria-valuenow': Math.round(progress * 100),
          })}
          sx={{
            position: 'relative',
            height: 8,
            mx: 0.75,
            mt: 2,
            mb: 1.25,
            borderRadius: 4,
            bgcolor: 'divider',
          }}
        >
          <Box
            sx={{
              position: 'absolute',
              inset: 0,
              width: pct(progress ?? 0),
              borderRadius: 4,
              bgcolor: color,
            }}
          />
          {strip.marks.map((mark) => (
            <Dot key={`${mark.label}-${mark.at}`} mark={mark} color={color} />
          ))}
          {progress !== null && progress > 0 && progress < 1 && (
            <Box
              sx={{
                position: 'absolute',
                left: pct(progress),
                top: '50%',
                width: 16,
                height: 16,
                ml: -1,
                mt: -1,
                borderRadius: '50%',
                bgcolor: 'primary.main',
                border: 3,
                borderColor: 'background.paper',
              }}
            />
          )}
        </Box>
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
      </Box>
    </Box>
  );
}

function Stat({ value, label, divided }: { value: string; label: string; divided?: boolean }) {
  return (
    <Box
      sx={{
        flex: 1,
        textAlign: 'center',
        ...(divided && { borderLeft: 1, borderColor: 'divider' }),
      }}
    >
      <Typography variant="h6" component="div" sx={{ fontWeight: 700 }}>
        {value}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
    </Box>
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
