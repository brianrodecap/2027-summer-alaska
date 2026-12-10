import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

import type { Day } from '../../model/types';
import { DayBlock } from '../day/DayBlock';
import type { PosterOptions } from '../day/DayPoster';
import { DayListDnd } from './DayListDnd';

// One block per visible day, inside the drag-and-drop context —
// or a note when the active filters leave no day to show.
export function DayList({
  days,
  onOpenMap,
  onAddEvent,
  poster,
  openDate,
}: {
  days: Day[];
  onOpenMap: (day: Day) => void;
  onAddEvent: (day: Day) => void;
  poster?: PosterOptions;
  // The URL's day.
  openDate?: string;
}) {
  if (days.length === 0) {
    return (
      <Typography variant="body1" color="text.secondary" sx={{ px: 3, py: 4, textAlign: 'center' }}>
        No days match the selected filters.
      </Typography>
    );
  }
  return (
    <DayListDnd>
      <Stack divider={<Box sx={{ borderBottom: 1, borderColor: 'divider' }} />}>
        {days.map((day) => (
          <DayBlock
            key={day.date}
            day={day}
            onOpenMap={onOpenMap}
            onAddEvent={onAddEvent}
            poster={poster}
            named={day.date === openDate}
          />
        ))}
      </Stack>
    </DayListDnd>
  );
}
