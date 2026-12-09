import { type ComponentProps, useMemo, useState } from 'react';

import { tripDateAt } from '../../model/nowLine';
import type { TripClock } from '../../model/tripModel';
import { useOpenFor } from '../../state/useOpenFor';
import { usePhone } from '../../state/usePhone';
import type { DateStrip } from './DateStrip';

// The date strip a phone's Trip mode opens from the day number: what opens it, and
// what it shows. Both are undefined where there is no strip.
export function useDateStrip({
  enabled,
  dates,
  shownDate,
  clock,
  openDay,
  covered,
}: {
  // Another sheet is up, which closes the strip.
  covered: boolean;
  enabled: boolean;
  dates: string[];
  shownDate: string | null;
  clock: TripClock | undefined;
  openDay: (date: string) => void;
}) {
  const phone = usePhone();
  const available = enabled && phone && clock !== undefined && shownDate !== null;
  const { open, show, close } = useOpenFor(available && !covered ? shownDate : null);
  // Today as of the opening, kept while the strip closes.
  const [today, setToday] = useState('');

  const onPickDay = useMemo(
    () =>
      available
        ? () => {
            setToday(tripDateAt(Date.now(), clock));
            show();
          }
        : undefined,
    [available, clock, show],
  );
  const stripProps: ComponentProps<typeof DateStrip> | undefined = available
    ? {
        open,
        dates,
        shownDate,
        today,
        onSelect: (date) => {
          close();
          openDay(date);
        },
        onClose: close,
      }
    : undefined;

  return { onPickDay, stripProps };
}
