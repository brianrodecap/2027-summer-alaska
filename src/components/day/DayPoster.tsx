import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

import { planCount } from '../../model/dayKind';
import { kindStamp, posterCaption } from '../../model/dayPoster';
import type { Day } from '../../model/types';
import { usePhone } from '../../state/usePhone';
import { Wordmark } from '../shared/Wordmark';
import { POSTER_CREAM, POSTER_GOLD } from './art/posterColors';
import { PosterScene } from './art/PosterScene';
import { SCENE_FOR_KIND } from './art/sceneFor';
import { DayTitleField } from './DayTitleField';

// How the single-day panel's posters are set up.
export interface PosterOptions {
  // The trip's first date, for the poster's day number.
  tripStart: string | null;
  // Makes the day number a button that offers the other days.
  onPickDay?: () => void;
}

// A day's poster: the scene for its kind of day, the day of the month in large gold,
// "Tue · June · Day 4", the title, a stamp naming the kind of day, and the day's
// controls.
export function DayPoster({
  day,
  tripStart,
  controls,
  onPickDay,
}: {
  day: Day;
  tripStart: string | null;
  controls: ReactNode;
  // Makes the day number a button that offers the other days.
  onPickDay?: () => void;
}) {
  const phone = usePhone();
  const { kind } = day;
  const caption = posterCaption(day.date, tripStart);
  const stamp = kindStamp(kind, planCount(day.scenarioTracks));
  return (
    <Box
      data-testid={`day-poster-${day.date}`}
      sx={{ position: 'relative', height: 150, overflow: 'hidden', color: POSTER_CREAM }}
    >
      <Box sx={{ position: 'absolute', inset: 0 }}>
        <PosterScene scene={SCENE_FOR_KIND[kind]} />
      </Box>
      <Box
        sx={{
          position: 'absolute',
          top: 8,
          right: 8,
          zIndex: 1,
          borderRadius: 6,
          bgcolor: 'rgba(20,14,6,0.35)',
        }}
      >
        {controls}
      </Box>
      {/* A phone has no page header, so the poster carries the wordmark. */}
      {phone && (
        <Box
          sx={{
            position: 'absolute',
            top: 10,
            right: 12,
            display: 'flex',
            filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.85)) drop-shadow(0 0 6px rgba(0,0,0,0.55))',
          }}
        >
          <Wordmark />
        </Box>
      )}
      {stamp && (
        <Typography
          component="span"
          sx={{
            position: 'absolute',
            top: 12,
            left: 12,
            px: 1,
            py: 0.5,
            border: '1.5px solid currentColor',
            borderRadius: 0.5,
            bgcolor: 'rgba(20,14,6,0.35)',
            fontSize: 11,
            fontWeight: 900,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            transform: 'rotate(-3deg)',
          }}
        >
          {stamp}
        </Typography>
      )}
      <Box
        sx={{
          position: 'absolute',
          inset: 'auto 0 0',
          display: 'flex',
          alignItems: 'flex-end',
          gap: 1.5,
          px: 2,
          pb: 1.5,
          pt: 4,
          background: 'linear-gradient(transparent, rgba(16,12,6,0.78))',
        }}
      >
        <Typography
          component={onPickDay ? ButtonBase : 'span'}
          onClick={onPickDay}
          aria-label={onPickDay ? `${caption.number}, pick a day` : undefined}
          sx={{
            fontSize: 62,
            fontWeight: 900,
            lineHeight: 0.82,
            color: POSTER_GOLD,
            '&.Mui-focusVisible': { outline: '2px solid currentColor', outlineOffset: 4 },
          }}
        >
          {caption.number}
        </Typography>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography
            component="div"
            sx={{
              fontSize: 11,
              fontWeight: 900,
              letterSpacing: '0.18em',
              textTransform: 'uppercase',
            }}
          >
            {caption.dayLine}
          </Typography>
          <DayTitleField day={day} onPoster />
        </Box>
      </Box>
    </Box>
  );
}
