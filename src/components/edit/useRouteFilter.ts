import { useMemo, useState } from 'react';

import type { Coordinates } from '../../model/placeCoordinates';
import { type Bounds, listedRoutes, type RouteFilter } from '../../model/routePlanner';
import { toggled } from '../../model/toggled';
import type { RouteSelection } from './useRouteSelection';

// The list's search and filters, and the routes they leave.
export function useRouteFilter(
  { shown, selectedId }: RouteSelection,
  coords: ReadonlyMap<string, Coordinates>,
  followsMap: boolean,
) {
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<ReadonlySet<RouteFilter>>(new Set());
  const [mapBounds, setBounds] = useState<Bounds | null>(null);
  const listed = useMemo(
    () =>
      listedRoutes(shown, coords, {
        query,
        filters,
        bounds: followsMap ? mapBounds : null,
        openId: selectedId,
      }),
    [shown, coords, query, filters, followsMap, mapBounds, selectedId],
  );
  return {
    query,
    setQuery,
    filters,
    toggleFilter: (id: RouteFilter) => setFilters((now) => toggled(now, id)),
    setBounds,
    listed,
  };
}
