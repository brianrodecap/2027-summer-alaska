import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { alpha } from '@mui/material/styles';
import SwipeableDrawer from '@mui/material/SwipeableDrawer';
import Typography from '@mui/material/Typography';
import { useCallback, useMemo } from 'react';

import { stripCells } from '../../model/dayPoster';
import { BRAND_CREAM, BRAND_NAVY } from '../../theme';
import { POSTER_GOLD } from '../day/art/posterColors';
import { BOTTOM_NAV_CLEARANCE } from '../day/dayLayout';

// The sheet stops above the phone's bottom bar, which stays in view.
const ABOVE_NAV = { bottom: BOTTOM_NAV_CLEARANCE };

// How far from the strip's left end the shown day sits when it opens, in px.
const LEAD_PX = 150;

// The phone's way to a far-off day: a row of the trip's dates that rises from the
// bottom. The shown day is filled and today is outlined.
export function DateStrip({
  open,
  dates,
  shownDate,
  today,
  onSelect,
  onClose,
}: {
  open: boolean;
  dates: string[];
  shownDate: string | null;
  today: string;
  onSelect: (date: string) => void;
  onClose: () => void;
}) {
  const cells = useMemo(() => stripCells(dates, today), [dates, today]);
  // The row mounts afresh on each opening, and stays put while the sheet closes.
  const bringIntoView = useCallback((row: HTMLDivElement | null) => {
    const cell = row?.querySelector<HTMLElement>('[aria-current]');
    if (row && cell) row.scrollLeft = cell.offsetLeft - LEAD_PX;
  }, []);

  return (
    <SwipeableDrawer
      anchor="bottom"
      open={open}
      onOpen={() => {}}
      onClose={onClose}
      disableSwipeToOpen
      ModalProps={{ keepMounted: false }}
      // Under the bottom bar, so the sheet slides out from behind it.
      sx={{ ...ABOVE_NAV, zIndex: (theme) => theme.zIndex.appBar - 1 }}
      slotProps={{
        backdrop: { sx: ABOVE_NAV },
        paper: {
          'aria-label': 'Pick a day',
          role: 'dialog',
          sx: {
            ...ABOVE_NAV,
            bgcolor: BRAND_NAVY,
            backgroundImage: 'none',
            color: BRAND_CREAM,
            borderTopLeftRadius: (theme) => theme.shape.borderRadius,
            borderTopRightRadius: (theme) => theme.shape.borderRadius,
            pt: 1.25,
            pb: 1.5,
          },
        },
      }}
    >
      <Box
        aria-hidden
        sx={{
          width: 36,
          height: 4,
          borderRadius: 2,
          bgcolor: alpha(BRAND_CREAM, 0.4),
          mx: 'auto',
          mb: 1.5,
        }}
      />
      <Box
        ref={bringIntoView}
        sx={{
          position: 'relative',
          display: 'flex',
          gap: 0.75,
          overflowX: 'auto',
          px: 1.5,
          py: 0.5,
          scrollbarWidth: 'none',
        }}
      >
        {cells.map((cell) => {
          const shown = cell.date === shownDate;
          return [
            cell.month && (
              <Typography
                key={`${cell.date}-month`}
                component="span"
                aria-hidden
                sx={{
                  flexShrink: 0,
                  writingMode: 'vertical-rl',
                  transform: 'rotate(180deg)',
                  textAlign: 'center',
                  fontSize: 11,
                  fontWeight: 900,
                  letterSpacing: '0.14em',
                  textTransform: 'uppercase',
                  color: POSTER_GOLD,
                }}
              >
                {cell.month}
              </Typography>
            ),
            <ButtonBase
              key={cell.date}
              onClick={() => onSelect(cell.date)}
              aria-label={cell.today ? `${cell.name}, today` : cell.name}
              aria-current={shown ? 'date' : undefined}
              sx={{
                flexShrink: 0,
                flexDirection: 'column',
                width: 48,
                height: 64,
                borderRadius: 1,
                bgcolor: shown ? POSTER_GOLD : alpha(BRAND_CREAM, 0.08),
                color: shown ? BRAND_NAVY : 'inherit',
                // On the filled cell the outline stands off it, to stay visible.
                boxShadow: cell.today
                  ? shown
                    ? `0 0 0 2px ${BRAND_NAVY}, 0 0 0 4px ${POSTER_GOLD}`
                    : `0 0 0 2px ${POSTER_GOLD}`
                  : 'none',
              }}
            >
              <Typography
                component="span"
                sx={{
                  fontSize: 10,
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                }}
              >
                {cell.weekday}
              </Typography>
              <Typography component="span" sx={{ fontSize: 22, fontWeight: 900, lineHeight: 1.2 }}>
                {cell.number}
              </Typography>
            </ButtonBase>,
          ];
        })}
      </Box>
    </SwipeableDrawer>
  );
}
