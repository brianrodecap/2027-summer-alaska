import ButtonBase from '@mui/material/ButtonBase';
import Skeleton from '@mui/material/Skeleton';
import Tooltip from '@mui/material/Tooltip';
import { useMemo } from 'react';

import { useSegmentLookup } from '../../hooks/useSegmentLookup';
import { mapRouteNodes } from '../../model/dayMap';
import { lookupTravelInfo } from '../../model/directions';
import { resolveTravelMode } from '../../model/editForms';
import { formatMinutes } from '../../model/formatting';
import { dayLegs, type TravelLeg } from '../../model/listHops';
import type { Day, TravelModeOverride } from '../../model/types';
import { useTripData } from '../../state/useTripData';
import { HeaderFact } from './HeaderFact';

// The legs the day list draws (dayLegs), each looked up live by the mode picked
// for it (a drive unless the reader chose otherwise) and summed. A leg with no
// route between its places (no road to a ferry-only island) is left out of the
// sum rather than blanking the whole total.
function useDayTravelTotal(legs: TravelLeg[], overrides: TravelModeOverride[], active: boolean) {
  // Each leg's result is kept by its place in the day, so a drive made twice in a
  // day counts twice.
  const numbered = useMemo(() => legs.map((leg, n) => ({ ...leg, n })), [legs]);
  const modeOf = (leg: TravelLeg) => resolveTravelMode(overrides, leg.segmentKey);
  const { value: travelByHop, loading } = useSegmentLookup(
    active ? numbered : [],
    // The mode is part of the refetch key, so picking another looks the leg up again.
    (leg) => `${leg.originId}:${leg.destinationId}:${modeOf(leg)}`,
    (leg) => String(leg.n),
    (leg) => lookupTravelInfo(leg.originId, leg.destinationId, modeOf(leg)),
  );
  let totalMinutes = 0;
  let totalMiles = 0;
  let hopCount = 0;
  for (const hop of travelByHop.values()) {
    totalMinutes += hop.minutes;
    totalMiles += hop.miles;
    hopCount++;
  }
  const value =
    hopCount === 0
      ? null
      : { durationMinutes: Math.round(totalMinutes), distanceMiles: Math.round(totalMiles) };
  return { value, loading };
}

// The day's travel total, which opens the map, with its own live fetch behind
// `active`. `alwaysShown`, in the full header, it holds its place while looking
// up and offers "Show map" with no total. Otherwise, in the pinned strip and a
// collapsed day, it is the total or nothing, and nothing too where there's no
// place to map.
export function DayTravel({
  day,
  onOpenMap,
  active,
  alwaysShown = false,
}: {
  day: Day;
  onOpenMap: (day: Day) => void;
  active: boolean;
  alwaysShown?: boolean;
}) {
  const legs = useMemo(() => dayLegs(day.rows, day.date), [day.rows, day.date]);
  // With the trip's data still loading, every leg is a drive.
  const { data } = useTripData();
  const overrides = data?.travelModeOverrides ?? [];
  const { value: travel, loading } = useDayTravelTotal(legs, overrides, active);
  // A day with no place to put on a map has none to open.
  const mappable = useMemo(
    () => alwaysShown && mapRouteNodes(day.visits).length > 0,
    [alwaysShown, day.visits],
  );
  if (!travel && !mappable) return null;

  // The way to the map below lg, so the full header keeps it with no total too.
  return (
    <HeaderFact label="Travel" icon="directions">
      {!travel && (!active || loading) ? (
        <Skeleton variant="text" width={100} />
      ) : (
        <Tooltip title="Show map">
          <ButtonBase
            onClick={() => onOpenMap(day)}
            sx={{ font: 'inherit', borderRadius: 0.5, '&:hover': { bgcolor: 'action.hover' } }}
          >
            {travel
              ? `${formatMinutes(travel.durationMinutes)} · ${travel.distanceMiles} mi`
              : 'Show map'}
          </ButtonBase>
        </Tooltip>
      )}
    </HeaderFact>
  );
}
