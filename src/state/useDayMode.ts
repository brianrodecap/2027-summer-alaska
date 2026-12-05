import useMediaQuery from '@mui/material/useMediaQuery';
import { useCallback, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';

import { getStoredDayMode, setStoredDayMode } from '../config/dayModePreference';
import { type DayMode, dayModePath } from '../model/dayMode';
import { useTripSlug } from './useTripSlug';

// One stored pick shared by every reader, so a pick in the bottom bar re-links the
// hero chip that stays mounted across routes. A pick in another tab arrives as a
// storage event.
const listeners = new Set<() => void>();

function onStorage() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  if (!listeners.size) window.addEventListener('storage', onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener('storage', onStorage);
  };
}

function chooseDayMode(mode: DayMode) {
  setStoredDayMode(mode);
  onStorage();
}

// The mode a link to "the days" opens: the reader's last pick on this device,
// else Trip on a phone and Plan on anything wider.
export function useDayMode() {
  const phone = useMediaQuery((theme) => theme.breakpoints.down('sm'), { noSsr: true });
  const pick = useSyncExternalStore(subscribe, () => getStoredDayMode());
  return pick ?? (phone ? 'trip' : 'plan');
}

// Moves to a mode on `date` and remembers it as the reader's pick. With no date the
// mode opens its own day (Trip: today).
export function useOpenDayMode() {
  const slug = useTripSlug();
  const navigate = useNavigate();
  return useCallback(
    (mode: DayMode, date?: string | null) => {
      chooseDayMode(mode);
      navigate(dayModePath(slug, mode, date ?? undefined));
    },
    [slug, navigate],
  );
}
