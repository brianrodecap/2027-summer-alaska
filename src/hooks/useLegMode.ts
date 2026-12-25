import { useCallback } from 'react';

import { resolveTravelMode } from '../model/editForms';
import type { TravelLeg } from '../model/listHops';
import type { TravelMode } from '../model/types';
import { useTripData } from '../state/useTripData';

// The mode a leg is travelled by: the reader's pick, else a drive. One rule for the
// drive times and the Maps links, so they agree.
export function useLegMode(): (leg: Pick<TravelLeg, 'segmentKey'>) => TravelMode {
  const overrides = useTripData().data?.travelModeOverrides;
  return useCallback((leg) => resolveTravelMode(overrides ?? [], leg.segmentKey), [overrides]);
}
