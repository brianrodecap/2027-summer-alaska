import { type DriveInfo, lookupTravelInfo } from '../model/directions';
import type { TravelLeg } from '../model/listHops';
import { useLegMode } from './useLegMode';
import { type SegmentLookupResult, useSegmentLookup } from './useSegmentLookup';

// Each of the day's legs looked up live by the mode picked for it (a drive unless
// the reader chose otherwise), keyed by segmentKey. With the trip's data still
// loading, every leg is a drive. A leg with no route between its places (no road to
// a ferry-only island) has no entry.
export function useLegTravel(legs: TravelLeg[]): SegmentLookupResult<DriveInfo> {
  const modeOf = useLegMode();
  return useSegmentLookup(
    legs,
    // The mode is part of the refetch key, so picking another looks the leg up again.
    (leg) => `${leg.segmentKey}:${leg.originId}:${leg.destinationId}:${modeOf(leg)}`,
    (leg) => leg.segmentKey,
    (leg) => lookupTravelInfo(leg.originId, leg.destinationId, modeOf(leg)),
  );
}
