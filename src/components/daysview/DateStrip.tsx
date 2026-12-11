import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { alpha } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useCallback, useMemo } from 'react';

import { stripCells } from '../../model/dayPoster';
import { BRAND_CREAM, BRAND_NAVY } from '../../theme';
import { POSTER_GOLD } from '../day/art/posterColors';
import { BottomSheet } from '../shared/BottomSheet';

// How far from the strip's left end the filled day sits when it opens, in px.
const LEAD_PX = 150;

// The way to a far-off day: the trip's dates, rising from the bottom. A phone slides
// through them in one row; a wider screen shows them all. The day it was opened from
// is filled and today is outlined.
export function DateStrip({
  open,
  dates,
  from,
  today,
  onSelect,
  onClose,
  onExited,
}: {
  open: boolean;
  dates: string[];
  // The day it was opened from.
  from: string;
  today: string;
  onSelect: (date: string) => void;
  onClose: () => void;
  onExited: () => void;
}) {
  const cells = useMemo(() => stripCells(dates, today), [dates, today]);
  // The row mounts afresh on each opening, and stays put while the sheet closes.
  const bringIntoView = useCallback((row: HTMLDivElement | null) => {
    const cell = row?.querySelector<HTMLElement>('[aria-current]');
    if (row && cell) row.scrollLeft = cell.offsetLeft - LEAD_PX;
  }, []);

  return (
    <BottomSheet open={open} label="Pick a day" onClose={onClose} onExited={onExited}>
      <Box
        ref={bringIntoView}
        sx={{
          position: 'relative',
          display: 'flex',
          gap: 0.75,
          overflowX: 'auto',
          flexWrap: { sm: 'wrap' },
          justifyContent: { sm: 'center' },
          rowGap: 1,
          px: 1.5,
          py: 0.5,
          scrollbarWidth: 'none',
        }}
      >
        {cells.map((cell) => {
          const shown = cell.date === from;
          const day = (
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
            </ButtonBase>
          );
          // A month's name stays on its first day's row.
          return cell.month ? (
            <Box key={cell.date} sx={{ display: 'flex', flexShrink: 0, gap: 0.75 }}>
              <Typography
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
              {day}
            </Box>
          ) : (
            day
          );
        })}
      </Box>
    </BottomSheet>
  );
}
