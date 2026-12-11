import ButtonBase from '@mui/material/ButtonBase';
import Typography, { type TypographyProps } from '@mui/material/Typography';
import { useContext } from 'react';

import { PickDayContext } from './pickDayContext';

// A day's date or number, which is how the reader jumps to another day: tapping it
// opens the date strip.
export function PickDayButton({
  date,
  children,
  sx,
  ...typography
}: { date: string; children: string | number } & Omit<TypographyProps, 'onClick'>) {
  const onPickDay = useContext(PickDayContext);
  return (
    <Typography
      component={onPickDay ? ButtonBase : 'span'}
      onClick={onPickDay && (() => onPickDay(date))}
      aria-label={onPickDay ? `${children}, pick a day` : undefined}
      sx={[
        { '&.Mui-focusVisible': { outline: '2px solid currentColor', outlineOffset: 4 } },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
      {...typography}
    >
      {children}
    </Typography>
  );
}
