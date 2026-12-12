import { useContext } from 'react';

import { useNowOn } from '../../hooks/useNow';
import type { Day } from '../../model/types';
import { TripDayContext } from './tripDayContext';

// The current minute when `day` is today in Trip mode, where its weather alerts sit
// in the list of what can bite (AttentionList) rather than in the banner; else null.
export function useAttentionNow(day: Day): number | null {
  const trip = useContext(TripDayContext);
  const now = useNowOn(day.date, day.clock);
  return trip ? now : null;
}
