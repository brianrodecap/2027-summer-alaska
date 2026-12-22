import { useMemo, useState } from 'react';

import { useKeptEntries } from '../../hooks/useKeptEntries';
import { usePlaceCoordinates } from '../../hooks/usePlaceCoordinates';
import type { Coordinates } from '../../model/placeCoordinates';
import {
  DEFAULT_EXAMPLE_DEPARTURE,
  exampleClock,
  optimizeOrder,
  orderedPoints,
  pathMiles,
  routePlaceIds,
  variantPoints,
} from '../../model/routePlanner';
import { toggled } from '../../model/toggled';
import type { Route, RouteVariant } from '../../model/types';
import type { DriveScope } from './driveScope';
import { type ProposedDraft, useRouteAssistant } from './useRouteAssistant';
import { useRouteEditing } from './useRouteEditing';
import { useRouteFilter } from './useRouteFilter';
import { useRoutePreview } from './useRoutePreview';
import { useRouteSelection } from './useRouteSelection';

// Everything the planner's panes share: what is open, the changes to it, the preview,
// the assistant and the list's search.
export function useRoutePlanner({
  routes,
  onSave,
  drive,
  proposed,
  listFollowsMap,
}: {
  routes: Route[];
  onSave: (route: Route) => void;
  drive?: DriveScope;
  proposed?: ProposedDraft;
  // Whether the list keeps to the routes in the map's view, as it does beside it.
  listFollowsMap: boolean;
}) {
  const selection = useRouteSelection(routes, drive, proposed?.route._id);
  const { shown, selectedId, view, current, key } = selection;
  const editing = useRouteEditing(selection, onSave);
  const assistant = useRouteAssistant(selection, drive, editing, proposed);
  const { draftRoute } = assistant;
  const placeIds = useMemo(
    () => [...new Set([...shown, ...(draftRoute ? [draftRoute] : [])].flatMap(routePlaceIds))],
    [shown, draftRoute],
  );
  // Coordinates already known stay known while a changed set of places loads.
  const coords = useKeptEntries(usePlaceCoordinates(placeIds));
  const filter = useRouteFilter(selection, coords, listFollowsMap);
  const points = view && current ? variantPoints(view, current, coords) : [];
  const resolved = points.length > 0 && points.every((p) => p !== null);
  const preview = useRoutePreview(selection, resolved);
  // Picking another route or variant ends the preview and clears the last problem, in
  // the same render.
  const [seenKey, setSeenKey] = useState(key);
  if (seenKey !== key) {
    setSeenKey(key);
    editing.setProblem(null);
    preview.close();
  }

  // Optimize proposes the shortest order, previewed on the map until it is
  // accepted or discarded, and good only for the variant it was made for.
  const [proposal, setProposal] = useState<{
    variant: RouteVariant;
    order: number[];
    path: Coordinates[];
    savedMiles: number;
  } | null>(null);
  const optimized = proposal?.variant === current ? proposal : null;
  const optimize = () => {
    if (!current || !resolved) return;
    const now = points as Coordinates[];
    const order = optimizeOrder(now[0], now[now.length - 1], now.slice(1, -1));
    const path = orderedPoints(now, order);
    const savedMiles = Math.round(pathMiles(now) - pathMiles(path));
    setProposal({ variant: current, order, path, savedMiles });
  };

  // The example departure every clock time is worked from, and the variants switched
  // off the map. Neither is saved.
  const [departure, setDeparture] = useState(DEFAULT_EXAMPLE_DEPARTURE);
  // Kept by route as well as variant id: variant ids repeat from route to route.
  const [hiddenKeys, setHiddenKeys] = useState<ReadonlySet<string>>(new Set());

  return {
    selection,
    editing,
    assistant,
    filter,
    preview,
    coords,
    points,
    resolved,
    optimized,
    optimize,
    dropOptimized: () => setProposal(null),
    departure,
    setDeparture,
    clock: (minutes: number) => exampleClock(minutes, departure).toLowerCase(),
    isHidden: (variantId: string) => hiddenKeys.has(`${selectedId}:${variantId}`),
    toggleHidden: (variantId: string) =>
      setHiddenKeys((now) => toggled(now, `${selectedId}:${variantId}`)),
  };
}

export type RoutePlanner = ReturnType<typeof useRoutePlanner>;
