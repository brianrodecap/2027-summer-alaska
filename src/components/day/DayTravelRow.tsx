import ButtonBase from '@mui/material/ButtonBase';
import Skeleton from '@mui/material/Skeleton';
import { useMemo } from 'react';

import { useSegmentLookup } from '../../hooks/useSegmentLookup';
import { travelSegments } from '../../model/dayMap';
import { lookupTravelInfo } from '../../model/directions';
import { resolveTravelMode } from '../../model/editForms';
import { formatMinutes } from '../../model/formatting';
import type { DayTravelSegment } from '../../model/tripModel';
import type { Day, TravelModeOverride } from '../../model/types';
import { useTripData } from '../../state/useTripData';
import { HeaderRow } from './HeaderRow';

function hopResultKey(segment: DayTravelSegment): string {
  return `${segment.originId}:${segment.destinationId}`;
}

// The reader's own override for this exact hop (set via DayTimeline's
// TravelInfoControl and read back the same way DayMapSidebar's own
// segmentTravelMode does), or DRIVE by default — including for a hop whose
// segmentKey came back null (see DayTravelSegment's own note on when that
// happens), since there's no override to look up for one anyway.
function resolveHopMode(segment: DayTravelSegment, overrides: TravelModeOverride[]) {
  return segment.segmentKey ? resolveTravelMode(overrides, segment.segmentKey) : 'DRIVE';
}

// Every drivable hop the day's own real places lay out (travelSegments,
// tripModel.ts) gets looked up live and summed via the same shared
// useSegmentLookup batching DayMapSidebar's own route-path/travel-info
// lookups use — the same per-pair lookupTravelInfo call DayTimeline's own
// row-level travel lines use, just totaled instead of shown
// individually. A hop with literally no drivable route between its two
// points (fetchRoute's own "no route" case, e.g. no road to a ferry-only
// island) is dropped from the sum rather than blanking the whole total — an
// occasional non-drivable hop inside an otherwise-drivable day shouldn't
// hide every other hop's real total.
function useDayTravelTotal(
  segments: DayTravelSegment[],
  overrides: TravelModeOverride[],
  active: boolean,
) {
  const { value: travelByHop, loading } = useSegmentLookup(
    active ? segments : [],
    // Mode is folded into the cache key (not just the result key) so
    // switching a hop's override actually refetches it, matching
    // DayMapSidebar's own segmentCacheKey/segmentResultKey split.
    (seg) => `${hopResultKey(seg)}:${resolveHopMode(seg, overrides)}`,
    hopResultKey,
    (seg) => lookupTravelInfo(seg.originId, seg.destinationId, resolveHopMode(seg, overrides)),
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

// The day header's Travel row, with its own live fetch behind the header's
// viewport gate.
export function DayTravelRow({
  day,
  onOpenMap,
  inView,
}: {
  day: Day;
  onOpenMap: (day: Day) => void;
  inView: boolean;
}) {
  const segments = useMemo(() => travelSegments(day.visits), [day.visits]);
  // travelModeOverrides may be undefined while the trip's own data is still
  // loading — resolveHopMode's own default (DRIVE) applies to every hop in
  // that case, same as once it's loaded but simply has no override for a
  // given one (see DayMapSidebar's identical note on its own overrides read).
  const { data } = useTripData();
  const overrides = data?.travelModeOverrides ?? [];
  const { value: travel, loading } = useDayTravelTotal(segments, overrides, inView);

  // Opening the map must never disappear, even with no total (a flight-only
  // day, or too few resolvable places): it is the only way to the map below lg.
  return (
    <HeaderRow label="Travel">
      {!travel && (!inView || loading) ? (
        <Skeleton variant="text" width={120} />
      ) : (
        <ButtonBase
          // Not a <button>: the accordion summary around it is one.
          component="span"
          onClick={(event) => {
            event.stopPropagation();
            onOpenMap(day);
          }}
          // Underlined rather than blue: primary.main is too faint as small text on dark.
          sx={{ font: 'inherit', textDecoration: 'underline' }}
        >
          {travel
            ? `${formatMinutes(travel.durationMinutes)} · ${travel.distanceMiles} mi`
            : 'Show map'}
        </ButtonBase>
      )}
    </HeaderRow>
  );
}
