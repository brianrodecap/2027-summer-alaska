import { type ComponentProps, useMemo, useRef, useState } from 'react';

import { tripDateAt } from '../../model/nowLine';
import type { TripClock } from '../../model/tripModel';
import { useOpenFor } from '../../state/useOpenFor';
import type { DateStrip } from './DateStrip';

// The date strip a day's date opens: what opens it, and what it shows. Both are
// undefined where there are no days to jump to.
export function useDateStrip({
  dates,
  shownDate,
  clock,
  openDay,
  covered,
}: {
  // Another sheet is up, which closes the strip.
  covered: boolean;
  dates: string[];
  shownDate: string | null;
  clock: TripClock | undefined;
  openDay: (date: string) => void;
}) {
  const available = clock !== undefined && shownDate !== null;
  const { open, show, close } = useOpenFor(available && !covered ? shownDate : null);
  // The day it was opened from, and today as of then, kept while it closes.
  const [{ from, today }, setOpened] = useState({ from: '', today: '' });
  // The day picked, opened once the sheet is gone: closing hands focus back to the
  // date that was tapped, which would scroll back to it.
  const picked = useRef<string | null>(null);

  const onPickDay = useMemo(
    () =>
      available
        ? (date: string) => {
            setOpened({ from: date, today: tripDateAt(Date.now(), clock) });
            show();
          }
        : undefined,
    [available, clock, show],
  );
  const stripProps: ComponentProps<typeof DateStrip> | undefined = available
    ? {
        open,
        dates,
        from,
        today,
        onSelect: (date) => {
          picked.current = date;
          close();
        },
        onExited: () => {
          if (picked.current) openDay(picked.current);
          picked.current = null;
        },
        onClose: close,
      }
    : undefined;

  return { onPickDay, stripProps };
}
