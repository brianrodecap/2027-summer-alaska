import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { useMemo } from 'react';

import { daySelectionRows } from '../../model/daySelection';
import { selectionToMove, wholeDayMove } from '../../model/moveToDay';
import type { Day } from '../../model/types';
import { useMoveToDay } from '../../state/useMoveToDay';
import { useFilterSelection } from '../../state/useTripSelections';
import { materialIcon } from '../shared/materialIcon';
import { useAnchorMenu } from '../shared/useAnchorMenu';
import { TOUCH_TARGET_SX } from './dayLayout';

const MoreVertIcon = materialIcon('more_vert');
const EventIcon = materialIcon('event');

// A day's action menu, the same “⋮” as a row's: move everything movable on the
// day to another day.
export function DayMenu({ day }: { day: Day }) {
  const { activeFilterTokens } = useFilterSelection();
  const { requestMove } = useMoveToDay();
  const { anchorEl, openAt, close, pick } = useAnchorMenu();
  const rows = useMemo(() => daySelectionRows(day, activeFilterTokens), [day, activeFilterTokens]);
  const total = useMemo(() => daySelectionRows(day, new Set()).length, [day]);
  if (!rows.length) return null;
  // With some rows filtered out, only the ones shown move, and the item says so.
  const whole = rows.length === total;
  return (
    <>
      <IconButton
        color="inherit"
        aria-label={`Actions for ${day.dateLabel}`}
        data-testid={`day-menu-${day.date}`}
        sx={TOUCH_TARGET_SX}
        onClick={openAt}
      >
        <MoreVertIcon fontSize="small" />
      </IconButton>
      <Menu anchorEl={anchorEl} open={!!anchorEl} onClose={close}>
        <MenuItem
          onClick={pick(() =>
            requestMove(whole ? wholeDayMove(rows, day.date) : selectionToMove(rows)),
          )}
        >
          <ListItemIcon>
            <EventIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText
            secondary={
              whole
                ? 'Activities, drives and plans, not stays'
                : 'The filters hide the rest, which stays on this day'
            }
          >
            {whole ? 'Move this day…' : 'Move what’s shown…'}
          </ListItemText>
        </MenuItem>
      </Menu>
    </>
  );
}
