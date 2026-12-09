import useMediaQuery from '@mui/material/useMediaQuery';
import { type ComponentProps, useMemo, useState } from 'react';

import { tripDateAt } from '../../model/nowLine';
import type { TripClock } from '../../model/tripModel';
import type { DateStrip } from './DateStrip';

// The date strip a phone's Trip mode opens from the day number: what opens it, and
// what it shows. Both are undefined where there is no strip.
export function useDateStrip({
  enabled,
  dates,
  shownDate,
  clock,
  openDay,
}: {
  enabled: boolean;
  dates: string[];
  shownDate: string | null;
  clock: TripClock | undefined;
  openDay: (date: string) => void;
}) {
  const phone = useMediaQuery((theme) => theme.breakpoints.down('sm'), { noSsr: true });
  // The day it is open for, and today as of that opening, kept while it closes.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [today, setToday] = useState('');
  const available = enabled && phone && clock !== undefined && shownDate !== null;
  // It is open for one day: moving to another by any route closes it, and so does
  // leaving the width that has a strip.
  if (openFor && (!available || openFor !== shownDate)) setOpenFor(null);

  const onPickDay = useMemo(
    () =>
      available
        ? () => {
            setToday(tripDateAt(Date.now(), clock));
            setOpenFor(shownDate);
          }
        : undefined,
    [available, shownDate, clock],
  );
  const stripProps: ComponentProps<typeof DateStrip> | undefined = available
    ? {
        open: openFor !== null,
        dates,
        shownDate,
        today,
        onSelect: (date) => {
          setOpenFor(null);
          openDay(date);
        },
        onClose: () => setOpenFor(null),
      }
    : undefined;

  return { onPickDay, stripProps };
}
