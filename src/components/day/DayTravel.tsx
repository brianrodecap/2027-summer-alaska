import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import Skeleton from '@mui/material/Skeleton';
import Tooltip from '@mui/material/Tooltip';
import { useContext, useMemo } from 'react';

import { useLegTravel } from '../../hooks/useLegTravel';
import { useNowOn } from '../../hooks/useNow';
import { mapRouteNodes } from '../../model/dayMap';
import { resolveTravelMode } from '../../model/editForms';
import { formatMinutes } from '../../model/formatting';
import { dayLegs, type TravelLeg } from '../../model/listHops';
import { nextMapsUrl } from '../../model/mapsChain';
import { nowLine } from '../../model/nowLine';
import type { Day } from '../../model/types';
import { useTripData } from '../../state/useTripData';
import { InfoLink } from '../shared/InfoLink';
import { MapsPin } from '../shared/MapsPin';
import { materialIcon } from '../shared/materialIcon';
import { HeaderFact } from './HeaderFact';
import { TripDayContext } from './tripDayContext';

const MapIcon = materialIcon('map');

// The legs the day list draws (dayLegs), summed. A leg with no route between its
// places is left out of the sum rather than blanking the whole total.
function useDayTravelTotal(legs: TravelLeg[], active: boolean) {
  const { value: travelByLeg, loading } = useLegTravel(active ? legs : []);
  let totalMinutes = 0;
  let totalMiles = 0;
  let hopCount = 0;
  for (const leg of legs) {
    const hop = travelByLeg.get(leg.segmentKey);
    if (!hop) continue;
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

// The day's travel total, which opens Google Maps for the stops ahead, with its own live fetch behind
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
  const { data } = useTripData();
  const { value: travel, loading } = useDayTravelTotal(legs, active);
  // On the day itself, the link starts after what the now-line has finished.
  const now = useNowOn(day.date, day.clock);
  // Trip is on the road; Plan may be anywhere, so its link starts where the leg does.
  const trip = useContext(TripDayContext);
  const href = useMemo(
    () =>
      nextMapsUrl(
        legs,
        now === null ? null : (nowLine(day.rows, day.date, now, day.clock)?.finished ?? null),
        (leg) => resolveTravelMode(data?.travelModeOverrides ?? [], leg.segmentKey),
        trip ? 'reader' : 'leg',
      ),
    [legs, now, day.rows, day.date, day.clock, data?.travelModeOverrides, trip],
  );
  // A day with no place to put on a map has none to open.
  const mappable = useMemo(
    () => alwaysShown && mapRouteNodes(day.visits).length > 0,
    [alwaysShown, day.visits],
  );
  if (!travel && !mappable) return null;

  const total = travel
    ? `${formatMinutes(travel.durationMinutes)} · ${travel.distanceMiles} mi`
    : 'Show map';
  const looking = !travel && (!active || loading);
  // The total goes to Google Maps where there is somewhere left to go, with the day's
  // own map beside it; otherwise it opens that map, the way to it below lg.
  const toMaps = travel ? href : null;
  return (
    <HeaderFact label="Travel" icon={toMaps ? <MapsPin size={22} /> : 'directions'}>
      {looking ? (
        <Skeleton variant="text" width={100} />
      ) : toMaps ? (
        // One row, so the map button centers on the total beside it.
        <Box sx={{ display: 'flex', alignItems: 'center' }}>
          <InfoLink href={toMaps} label={`${total}, directions in Google Maps`}>
            {total}
          </InfoLink>
          <Tooltip title="Show map">
            <IconButton
              size="small"
              aria-label="Show map"
              onClick={() => onOpenMap(day)}
              sx={{ ml: 1, my: -0.75, color: 'inherit' }}
            >
              <MapIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      ) : (
        <Tooltip title="Show map">
          <ButtonBase
            onClick={() => onOpenMap(day)}
            sx={{ font: 'inherit', borderRadius: 0.5, '&:hover': { bgcolor: 'action.hover' } }}
          >
            {total}
          </ButtonBase>
        </Tooltip>
      )}
    </HeaderFact>
  );
}
