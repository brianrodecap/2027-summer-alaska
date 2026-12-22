import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { isReverseDrive, reverseRoute, routeForDrive } from '../../model/routeReverse';
import type { Route } from '../../model/types';
import { type DriveScope, initialSelection } from './driveScope';

// Which route and variant the planner has open, among the routes it shows.
export function useRouteSelection(
  routes: Route[],
  drive: DriveScope | undefined,
  // A route to open on, when there is one by that id.
  openId?: string,
) {
  const [initial] = useState(() =>
    routes.some((r) => r._id === openId)
      ? { id: openId!, variant: 0 }
      : initialSelection(routes, drive),
  );
  const [selectedId, setSelectedId] = useState<string | null>(initial.id);
  const [variant, setVariant] = useState(initial.variant);

  const scoped = drive !== undefined;
  const fromId = drive?.from.id ?? null;
  const toId = drive?.to.id ?? null;
  const shown = useMemo(
    () =>
      scoped
        ? routes.filter((r) => routeForDrive([r], { from: { id: fromId }, to: { id: toId } }))
        : routes,
    [routes, scoped, fromId, toId],
  );
  const selected = shown.find((r) => r._id === selectedId) ?? null;
  const activeVariant = selected ? Math.max(0, Math.min(variant, selected.variants.length - 1)) : 0;
  const select = useCallback((id: string, index = 0) => {
    setSelectedId(id);
    setVariant(index);
  }, []);
  // A drive running the route backwards sees it backwards: stops, caption and
  // map pins in the order the drive meets them. Edits made from this view are
  // turned back before saving, so the stored route keeps its own direction.
  const flip = !!selected && drive !== undefined && isReverseDrive(selected, drive);
  const view = useMemo(
    () => (flip && selected ? reverseRoute(selected) : selected),
    [flip, selected],
  );
  const current = view?.variants[activeVariant] ?? null;
  // Names the open route and variant: state made for one is dropped when it changes.
  const key = `${selectedId}:${activeVariant}`;
  // What the handlers that await a lookup compare against when it returns: the
  // route and variant open now, and the routes as saved now.
  const latest = useRef({ key, selected, view, routes });
  useEffect(() => {
    latest.current = { key, selected, view, routes };
  }, [key, selected, view, routes]);

  return {
    shown,
    selectedId,
    selected,
    activeVariant,
    view,
    current,
    flip,
    key,
    latest,
    select,
    setVariant,
    clear: () => setSelectedId(null),
  };
}

export type RouteSelection = ReturnType<typeof useRouteSelection>;
