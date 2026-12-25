import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';

import { hasGoogleApiKey } from '../../config/apiKeys';
import { markRoute } from '../../model/areaVias';
import type { Coordinates } from '../../model/placeCoordinates';
import { pickedPlace } from '../../model/placePhotos';
import { fetchPlaceFields } from '../../model/places';
import { parseRoadPoint } from '../../model/roadPoint';
import { insertIndexFor, variantPoints } from '../../model/routePlanner';
import { DEFAULT_ROUTE_TONE } from '../../model/tripModel';
import type { Place, RoutePlaceEntry } from '../../model/types';
import { useViaRouting } from '../../state/useViaRouting';
import { GoogleMapProvider } from '../shared/GoogleMapProvider';
import { MapCallout } from '../shared/PlannerMapParts';
import { PreviewBar } from '../shared/PreviewBar';
import { PreviewStartButton } from '../shared/PreviewStartButton';
import { PREVIEW_NEEDS_PLACES } from '../shared/previewText';
import { RoutePlannerMap } from './RoutePlannerMap';
import type { RoutePlanner } from './useRoutePlanner';

const ignoreBounds = () => {};

// The map, with the open route's preview on it and a place clicked on it offered as a stop.
export function RouteMapPane({
  planner: { selection, editing, assistant, filter, preview, coords, points, resolved, ...planner },
}: {
  planner: RoutePlanner;
}) {
  const { shown, selected, selectedId, view, current, activeVariant, key } = selection;
  const { pending } = editing;
  const { playback } = preview;
  // The open route's city vias are drawn where the road reaches them, not at their
  // centers.
  const opened = useMemo(() => (view ? [view] : []), [view]);
  const routing = useViaRouting(opened);
  const mapRoutes = useMemo(
    () => shown.map((r) => (r === selected && view ? markRoute(view, routing, 'map') : r)),
    [shown, selected, view, routing],
  );
  const mapCoords = useMemo(() => {
    const all = new Map(coords);
    for (const { point } of routing.values()) {
      const at = point && parseRoadPoint(point);
      if (at) all.set(point, { lat: at.lat, lng: at.lng });
    }
    return all;
  }, [coords, routing]);
  // The routes whose roads are drawn faintly behind the selected one: those in the list.
  const backdrop = useMemo(() => new Set(filter.listed.map((r) => r._id)), [filter.listed]);

  // A place clicked on the map: with a route open it offers to add it as a stop in the
  // best spot, until another route or variant is picked.
  const [picked, setPicked] = useState<{ key: string; place: Place; at: Coordinates } | null>(null);
  const placeClicked = async (id: string, at: Coordinates) => {
    if (!current) return;
    let place: Place;
    try {
      const found = await fetchPlaceFields<{
        displayName?: { text?: string };
        timeZone?: { id?: string };
      }>(id, 'displayName,timeZone');
      place = pickedPlace({
        id,
        label: found.displayName?.text ?? 'Place',
        timeZone: found.timeZone?.id ?? null,
      });
    } catch {
      return editing.setProblem("Couldn't look up that place.");
    }
    setPicked({ key, place, at });
  };
  const addPicked = (kind: RoutePlaceEntry['kind']) => {
    if (!picked) return;
    editing.addStop(picked.place, kind, insertIndexFor(points, picked.at));
    setPicked(null);
  };

  // A proposed route or order, previewed as a dashed line.
  const { draft } = assistant;
  const draftVariant = draft?.route.variants.find((v) => v.id === draft.variantId);
  const draftPath =
    draft && draftVariant
      ? variantPoints(draft.route, draftVariant, coords).filter((p) => p !== null)
      : [];
  const { optimized } = planner;
  const ghost =
    draftPath.length > 1
      ? draftPath
      : optimized && optimized.savedMiles > 0
        ? optimized.path
        : null;

  return (
    <Box sx={{ height: '100%', minHeight: 0, position: 'relative' }}>
      <GoogleMapProvider>
        <RoutePlannerMap
          routes={mapRoutes}
          coords={mapCoords}
          selectedId={selectedId}
          activeVariant={activeVariant}
          // the list holds still while a preview moves the camera
          onBounds={preview.running ? ignoreBounds : filter.setBounds}
          onSelectRoute={selection.select}
          onSelectVariant={selection.setVariant}
          ghost={ghost}
          preview={
            preview.at && {
              leg: preview.at.leg,
              fraction: preview.at.fraction,
              reversed: preview.reversed,
            }
          }
          onPlaceClick={placeClicked}
          isHidden={planner.isHidden}
          backdrop={backdrop}
          activeStop={pending ? null : preview.stop}
        >
          {picked?.key === key && current && (
            <MapCallout position={picked.at} onClose={() => setPicked(null)}>
              <Typography variant="body2" noWrap sx={{ maxWidth: 220, mr: 1 }}>
                {picked.place.label}
              </Typography>
              <Button
                size="small"
                disabled={pending !== null}
                onClick={() => addPicked('waypoint')}
              >
                Add waypoint
              </Button>
              <Button
                size="small"
                disabled={pending !== null || current.tone === DEFAULT_ROUTE_TONE}
                onClick={() => addPicked('via')}
              >
                Add via
              </Button>
            </MapCallout>
          )}
        </RoutePlannerMap>
      </GoogleMapProvider>
      {hasGoogleApiKey() && current && !preview.running && (
        <Box sx={{ position: 'absolute', left: 12, bottom: 32, zIndex: 2 }}>
          <PreviewStartButton
            label="Preview"
            reason={resolved ? undefined : PREVIEW_NEEDS_PLACES}
            onClick={() => preview.start(false)}
          />
        </Box>
      )}
      {preview.running && (
        <Box sx={{ position: 'absolute', left: 12, right: 72, bottom: 32, zIndex: 2 }}>
          <PreviewBar
            caption={preview.caption}
            playing={playback.playing}
            progress={playback.progress}
            clock={planner.clock(preview.minute)}
            reversed={preview.reversed}
            onPlay={playback.play}
            onPause={playback.pause}
            onSeek={playback.seek}
            onReverse={() => preview.start(!preview.reversed)}
            onClose={preview.close}
          />
        </Box>
      )}
    </Box>
  );
}
