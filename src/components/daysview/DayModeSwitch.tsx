import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';

import type { DayMode } from '../../model/dayMode';
import { useOpenDayMode } from '../../state/useDayMode';

// Plan | Trip in the day toolbar, from `sm` up (a phone has the bottom bar). Switching
// stays on `activeDate`, the day on screen, and is remembered as the reader's pick.
export function DayModeSwitch({ mode, activeDate }: { mode: DayMode; activeDate: string | null }) {
  const openDayMode = useOpenDayMode();
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      color="primary"
      aria-label="Day view"
      value={mode}
      onChange={(_, next: DayMode | null) => next && openDayMode(next, activeDate)}
      sx={{ '& .MuiToggleButton-root': { px: 2, textTransform: 'none', fontWeight: 700 } }}
    >
      <ToggleButton value="plan">Plan</ToggleButton>
      <ToggleButton value="trip">Trip</ToggleButton>
    </ToggleButtonGroup>
  );
}
