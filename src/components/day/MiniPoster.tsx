import Box from '@mui/material/Box';
import { alpha } from '@mui/material/styles';
import Typography from '@mui/material/Typography';

import { MARK_SRC } from '../../config/brand';
import { posterCaption } from '../../model/dayPoster';
import type { Day } from '../../model/types';
import { BRAND_CREAM, BRAND_NAVY } from '../../theme';
import { POSTER_GOLD } from './art/posterColors';
import { TOUCH_TARGET_SX } from './dayLayout';
import { DayTravel } from './DayTravel';
import { PickDayButton } from './PickDayButton';

// A phone's day poster once it has scrolled away: the day, its title, the trip
// mark, and the travel total with its ways to Google Maps and the day's map.
export function MiniPoster({
  day,
  tripStart,
  onOpenMap,
}: {
  day: Day;
  tripStart: string | null;
  onOpenMap: (day: Day) => void;
}) {
  const caption = posterCaption(day.date, tripStart);
  return (
    <Box sx={{ bgcolor: BRAND_NAVY, color: BRAND_CREAM, px: 2, py: 1, boxShadow: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <PickDayButton
          date={day.date}
          sx={{
            fontSize: 34,
            fontWeight: 900,
            lineHeight: 1,
            minWidth: TOUCH_TARGET_SX.width,
            color: POSTER_GOLD,
          }}
        >
          {caption.number}
        </PickDayButton>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography
            component="div"
            noWrap
            sx={{
              fontSize: 11,
              fontWeight: 900,
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
            }}
          >
            {caption.dayLine}
          </Typography>
          <Typography component="div" noWrap sx={{ fontSize: 17, fontWeight: 700 }}>
            {day.title}
          </Typography>
        </Box>
        <Box component="img" src={MARK_SRC} alt="Trippin'" sx={{ height: 40 }} />
      </Box>
      <Box
        sx={{
          mt: 0.75,
          borderTop: '1px solid',
          borderColor: alpha(BRAND_CREAM, 0.2),
          // No line over a day with no travel.
          '&:empty': { display: 'none' },
          '& > div': { alignItems: 'center' },
          '& button': { minHeight: 44, minWidth: 44, fontSize: 16 },
          '& a': { display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 16 },
          '& a, & button': { color: 'inherit' },
          '& svg': { color: POSTER_GOLD },
        }}
      >
        <DayTravel day={day} onOpenMap={onOpenMap} active />
      </Box>
    </Box>
  );
}
