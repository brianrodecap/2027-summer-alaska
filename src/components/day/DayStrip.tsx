import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

import { shortDate } from '../../model/dayPoster';
import type { Day } from '../../model/types';
import { usePhone } from '../../state/usePhone';
import { DayControls } from './DayControls';
import { DAY_SCROLL_GAP } from './dayLayout';
import type { PosterOptions } from './DayPoster';
import { DayTravel } from './DayTravel';
import { MiniPoster } from './MiniPoster';
import { PickDayButton } from './PickDayButton';
import { useAppBarHeight } from './useAppBarHeight';
import { useScrolledAbove } from './useScrolledAbove';

// What stays at the top (under the app bar, where there is one) once a day's header has scrolled away: the date and
// title, the day's controls, and its travel total. It lies over the whole day
// block, so it sticks there and the next day pushes it out, without taking room
// in the page. It watches the scroll itself, so a change redraws only the strip.
export function DayStrip({
  day,
  block,
  header,
  onCollapse,
  onOpenMap,
  poster,
}: {
  day: Day;
  // The whole day's element, and its header's.
  block: Element | null;
  header: Element | null;
  onCollapse?: () => void;
  onOpenMap: (day: Day) => void;
  // Set where the day has a poster, which a phone keeps in miniature.
  poster?: PosterOptions;
}) {
  const phone = usePhone();
  const appBar = useAppBarHeight();
  const headerGone = useScrolledAbove(header);
  // A day left only in the gap over the next one, where a jump lands, is gone too.
  const dayGone = useScrolledAbove(block, DAY_SCROLL_GAP);
  if (!headerGone || dayGone) return null;
  return (
    <Box sx={{ position: 'absolute', inset: 0, zIndex: 2, pointerEvents: 'none' }}>
      <Box
        data-testid={`day-strip-${day.date}`}
        sx={{ position: 'sticky', top: appBar, pointerEvents: 'auto' }}
      >
        {phone && poster ? (
          <MiniPoster day={day} tripStart={poster.tripStart} onOpenMap={onOpenMap} />
        ) : (
          <Box
            sx={{
              bgcolor: 'background.default',
              borderBottom: 1,
              borderColor: 'divider',
              px: 2,
              pb: 0.5,
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <PickDayButton date={day.date} variant="subtitle1" sx={{ minHeight: 40 }}>
                {shortDate(day.date)}
              </PickDayButton>
              <Typography variant="subtitle1" noWrap sx={{ flex: 1, minWidth: 0 }}>
                · {day.title}
              </Typography>
              <DayControls day={day} expanded onToggle={onCollapse} />
            </Box>
            <DayTravel day={day} onOpenMap={onOpenMap} active />
          </Box>
        )}
      </Box>
    </Box>
  );
}
