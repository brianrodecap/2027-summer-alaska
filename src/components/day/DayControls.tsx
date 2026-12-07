import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import { useContext } from 'react';

import type { Day } from '../../model/types';
import { materialIcon } from '../shared/materialIcon';
import { TOUCH_TARGET_SX } from './dayLayout';
import { DayMenu } from './DayMenu';
import { TripDayContext } from './tripDayContext';

const ExpandMoreIcon = materialIcon('expand_more');

// A day's “⋮” menu and, where days can be collapsed, the arrow that does it,
// wherever the day shows its title. They take the surrounding text color.
export function DayControls({
  day,
  expanded,
  onToggle,
}: {
  day: Day;
  expanded: boolean;
  // None where the day can't be collapsed.
  onToggle?: () => void;
}) {
  const trip = useContext(TripDayContext);
  return (
    <Box sx={{ display: 'flex', flexShrink: 0 }}>
      {!trip && <DayMenu day={day} />}
      {onToggle && (
        <IconButton
          color="inherit"
          aria-expanded={expanded}
          aria-label={`${expanded ? 'Collapse' : 'Expand'} ${day.dateLabel}`}
          // What a map pin clicks to unfold a collapsed day.
          data-day-toggle
          onClick={onToggle}
          sx={TOUCH_TARGET_SX}
        >
          <ExpandMoreIcon sx={{ transform: expanded ? 'rotate(180deg)' : 'none' }} />
        </IconButton>
      )}
    </Box>
  );
}
