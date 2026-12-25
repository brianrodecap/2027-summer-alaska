import { useTheme } from '@mui/material/styles';
import { Map as GoogleMap, Polyline, useMap } from '@vis.gl/react-google-maps';
import { type ReactNode, useEffect, useMemo, useState } from 'react';

import { GOOGLE_MAPS_MAP_ID, GOOGLE_MAPS_RENDERING } from '../../config/places';
import { useFrameKey } from '../../hooks/useFrameKey';
import { useKeptEntries } from '../../hooks/useKeptEntries';
import { useSegmentLookup } from '../../hooks/useSegmentLookup';
import { type LatLngPoint, lookupRoutePath } from '../../model/directions';
import type { Coordinates } from '../../model/placeCoordinates';
import {
  type Bounds,
  offsetPath,
  pointOnPath,
  routePlaceName,
  routePoints,
  variantColor,
  variantPlaceIds,
} from '../../model/routePlanner';
import { DEFAULT_ROUTE_TONE } from '../../model/tripModel';
import type { Route, RouteVariant } from '../../model/types';
import { FitBoundsToPoints } from '../shared/FitBoundsToPoints';
import { MapButtons, PreviewMarker, RingMarker } from '../shared/PlannerMapParts';

const LINE_GAP_PX = 8;
const DEFAULT_ZOOM = 6;

interface Stop {
  id: string;
  point: Coordinates;
}

// A variant's ends and places in driving order, minus any that have no id or
// no coordinates yet.
function variantStops(
  route: Route,
  variant: RouteVariant,
  coords: ReadonlyMap<string, Coordinates>,
): Stop[] {
  return variantPlaceIds(route, variant).flatMap((id) => {
    const point = id ? coords.get(id) : undefined;
    return id && point ? [{ id, point }] : [];
  });
}

const legKey = (a: Stop, b: Stop) => `${a.id}>${b.id}`;

// The loaded road of every leg between the stops, leg after leg; a leg still loading adds nothing.
const roadOf = (stops: Stop[], paths: Map<string, LatLngPoint[]>) =>
  stops.slice(1).flatMap((to, k) => paths.get(legKey(stops[k], to)) ?? []);

function useZoom(): number {
  const map = useMap();
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  useEffect(() => {
    if (!map) return;
    // idle fires once the map is ready, so the first real zoom arrives without setting state here.
    const update = () => setZoom(map.getZoom() ?? DEFAULT_ZOOM);
    const listeners = [map.addListener('zoom_changed', update), map.addListener('idle', update)];
    return () => listeners.forEach((l) => l.remove());
  }, [map]);
  return zoom;
}

function ReportBounds({ onBounds }: { onBounds: (bounds: Bounds) => void }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const listener = map.addListener('idle', () => {
      const bounds = map.getBounds()?.toJSON();
      if (bounds) onBounds(bounds);
    });
    return () => listener.remove();
  }, [map, onBounds]);
  return null;
}

interface PlannerMapProps {
  routes: Route[];
  coords: ReadonlyMap<string, Coordinates>;
  selectedId: string | null;
  activeVariant: number;
  // Variants (by id) of the selected route the reader has switched off with the eye.
  isHidden: (variantId: string) => boolean;
  // The other routes whose roads are drawn behind it: the ones in the list.
  backdrop: ReadonlySet<string>;
  // The place of the active variant a preview is stopped at.
  activeStop: number | null;
  onBounds: (bounds: Bounds) => void;
  onSelectRoute: (routeId: string) => void;
  onSelectVariant: (index: number) => void;
  // A proposed order, previewed as a dashed line until it's accepted or discarded.
  ghost?: Coordinates[] | null;
  // A preview in progress on the active variant: the leg being driven (counted in
  // the direction it is driven) and how far along it, or null when there is none.
  preview?: { leg: number; fraction: number; reversed: boolean } | null;
  // A place clicked on the map, by its Google place id and where the click landed.
  onPlaceClick?: (placeId: string, at: Coordinates) => void;
}

// Every route as a faint real road, and the selected one in full: each variant a
// road path in its own color, nudged sideways so variants sharing a road sit side
// by side, with its stops labeled.
export function RoutePlannerMap({
  children,
  ...props
}: PlannerMapProps & { children?: ReactNode }) {
  const { palette } = useTheme();
  return (
    <GoogleMap
      // a narrow screen unmounts it between routes, and each new map is billed
      reuseMaps
      mapId={GOOGLE_MAPS_MAP_ID}
      colorScheme={palette.mode === 'dark' ? 'DARK' : 'LIGHT'}
      style={{ width: '100%', height: '100%' }}
      defaultCenter={{ lat: 62, lng: -149 }}
      defaultZoom={DEFAULT_ZOOM}
      disableDefaultUI
      renderingType={GOOGLE_MAPS_RENDERING}
      gestureHandling="greedy"
      onClick={(e) => {
        const { placeId, latLng } = e.detail;
        if (!props.onPlaceClick || !placeId || !latLng) return;
        e.stop(); // not Google's own place card
        props.onPlaceClick(placeId, latLng);
      }}
    >
      <Layers {...props} />
      {children}
    </GoogleMap>
  );
}

function Layers({
  routes,
  coords,
  selectedId,
  activeVariant,
  isHidden,
  backdrop,
  activeStop,
  onBounds,
  onSelectRoute,
  onSelectVariant,
  ghost,
  preview,
}: PlannerMapProps) {
  const { palette } = useTheme();
  const zoom = useZoom();
  const selected = routes.find((r) => r._id === selectedId) ?? null;
  const variants = useMemo(
    () => selected?.variants.map((v) => variantStops(selected, v, coords)) ?? [],
    [selected, coords],
  );
  // Every route's direct variant. Its road is looked up whatever the viewport, so a
  // zoom or pan that changes the list never reloads the roads the map is framed on.
  const directs = useMemo(
    () =>
      routes.map((route) => {
        const direct = route.variants.find((v) => v.tone === DEFAULT_ROUTE_TONE);
        return { id: route._id, stops: direct ? variantStops(route, direct, coords) : [] };
      }),
    [routes, coords],
  );
  const legs = useMemo(() => {
    const byKey = new Map<string, [Stop, Stop]>();
    for (const stops of [...variants, ...directs.map((d) => d.stops)])
      stops.slice(1).forEach((to, i) => {
        if (stops[i].id !== to.id) byKey.set(legKey(stops[i], to), [stops[i], to]);
      });
    return [...byKey.entries()];
  }, [variants, directs]);
  const { value: lookedUp, loading: roadsLoading } = useSegmentLookup(
    legs,
    ([key]) => key,
    ([key]) => key,
    ([, [a, b]]) => lookupRoutePath(a.id, b.id, 'DRIVE'),
  );
  // Roads already drawn stay drawn while a changed set of legs loads.
  const paths = useKeptEntries(lookedUp);
  // A route's road, or nothing until every leg of it has loaded: a straight line
  // across the country while the roads arrive is worse than a moment of nothing.
  const directRoads = useMemo(
    () =>
      directs.map(({ id, stops }) => {
        const roads = roadOf(stops, paths);
        const loaded =
          stops.length > 1 && stops.slice(1).every((to, k) => paths.has(legKey(stops[k], to)));
        return { id, path: loaded ? roads : ([] as LatLngPoint[]) };
      }),
    [directs, paths],
  );
  // The other routes in the list, drawn faintly behind the selected one.
  const otherRoads = directRoads.filter(({ id }) => id !== selectedId && backdrop.has(id));
  // Each variant's road, nudged sideways; rebuilt when they or the zoom change, not
  // on every preview frame.
  const variantLines = useMemo(
    () =>
      variants.map((stops, i) =>
        offsetPath(
          stops
            .slice(1)
            .flatMap((to, k) => paths.get(legKey(stops[k], to)) ?? [stops[k].point, to.point]),
          (i - (variants.length - 1) / 2) * LINE_GAP_PX,
          zoom,
        ),
      ),
    [variants, paths, zoom],
  );
  // The active variant's road, leg by leg, in the direction a preview runs: worked out
  // when the roads or the direction change, not on every frame. One leg per pair of
  // places, as the preview counts them; a leg with an end not yet placed is empty.
  const reversed = preview?.reversed ?? false;
  const previewing = !!preview;
  const shownVariant = selected?.variants[activeVariant];
  const previewLegs = useMemo(() => {
    if (!previewing || !selected || !shownVariant) return [];
    const stops = variantPlaceIds(selected, shownVariant).map((id) => {
      const point = id ? coords.get(id) : undefined;
      return id && point ? { id, point } : null;
    });
    const legs = stops.slice(1).map((to, k) => {
      const from = stops[k];
      if (!from || !to) return [];
      return paths.get(legKey(from, to)) ?? [from.point, to.point];
    });
    return reversed ? legs.reverse().map((leg) => [...leg].reverse()) : legs;
  }, [previewing, reversed, selected, shownVariant, coords, paths]);
  const previewLeg = preview ? previewLegs[preview.leg] : undefined;
  const previewAt =
    preview && previewLeg?.length ? pointOnPath(previewLeg, preview.fraction) : null;
  // Frame the drawn roads as well as the places: a road can bend far outside the box
  // its places make.
  const fitPoints = useMemo(
    () =>
      selected
        ? [...routePoints(selected, coords), ...variants.flatMap((stops) => roadOf(stops, paths))]
        : [
            ...routes.flatMap((r) => routePoints(r, coords)),
            ...directRoads.flatMap(({ path }) => path),
          ],
    [selected, variants, paths, routes, coords, directRoads],
  );
  // A route (or the overview) is framed once every road it is framed on has loaded,
  // then left to the reader. A road that failed (offline, say) keeps it refitting.
  const roadsIn = (selected ? variants : directs.map((d) => d.stops)).every((stops) =>
    stops.slice(1).every((to, k) => stops[k].id === to.id || paths.has(legKey(stops[k], to))),
  );
  const fitKey = useFrameKey(selectedId ?? 'all', !roadsLoading && roadsIn, fitPoints.length);

  return (
    <>
      <FitBoundsToPoints points={fitPoints} pointsKey={fitKey} />
      <ReportBounds onBounds={onBounds} />
      {otherRoads.map(({ id, path }) =>
        path.length ? (
          <Polyline
            key={id}
            path={path}
            strokeColor={palette.text.secondary}
            strokeOpacity={0.45}
            strokeWeight={3}
            onClick={() => onSelectRoute(id)}
          />
        ) : null,
      )}
      {selected &&
        variantLines.map((path, i) => {
          if (isHidden(selected.variants[i].id)) return null;
          const active = i === activeVariant;
          return (
            <Polyline
              key={i}
              path={path}
              strokeColor={variantColor(palette.routeVariants, selected.variants, i)}
              strokeOpacity={active ? 1 : 0.85}
              strokeWeight={active ? 6 : 5}
              zIndex={active ? 2 : 1}
              onClick={() => onSelectVariant(i)}
            />
          );
        })}
      {ghost && (
        <Polyline
          path={ghost}
          strokeOpacity={0}
          zIndex={3}
          icons={[
            {
              icon: {
                path: 'M 0,-1 0,1',
                strokeOpacity: 1,
                strokeColor: palette.conditions.moon,
                scale: 3,
              },
              offset: '0',
              repeat: '14px',
            },
          ]}
        />
      )}
      {selected && (
        <StopMarkers
          route={selected}
          variant={activeVariant}
          coords={coords}
          activeStop={activeStop}
        />
      )}
      {previewAt && <PreviewMarker point={previewAt} />}
      <MapButtons fitPoints={fitPoints} />
    </>
  );
}

// A and B for the ends, numbers for the active variant's waypoints and a small
// open ring for a via; a name shows on hover or tap.
function StopMarkers({
  route,
  variant,
  coords,
  activeStop,
}: {
  route: Route;
  variant: number;
  coords: ReadonlyMap<string, Coordinates>;
  activeStop: number | null;
}) {
  const { palette } = useTheme();
  const places = route.variants[variant]?.places ?? [];
  const color = variantColor(palette.routeVariants, route.variants, variant);
  let number = 0;
  const pins = [
    {
      key: 'from',
      id: route.from.id,
      glyph: 'A',
      name: route.from.label,
      via: false,
      active: false,
    },
    ...places.map((p, i) => ({
      key: `p${i}`,
      id: p.routeBy ?? p.place?.id ?? null,
      glyph: p.kind === 'waypoint' ? String(++number) : '',
      name: routePlaceName(p),
      via: p.kind === 'via',
      active: i === activeStop,
    })),
    { key: 'to', id: route.to.id, glyph: 'B', name: route.to.label, via: false, active: false },
  ];
  return (
    <>
      {pins.map(({ key, id, glyph, name, via, active }) => {
        const position = id ? coords.get(id) : undefined;
        if (!position) return null;
        return (
          <RingMarker
            key={key}
            position={position}
            color={color}
            glyph={glyph}
            name={name}
            via={via}
            filled={key === 'from' || key === 'to'}
            active={active}
          />
        );
      })}
    </>
  );
}
