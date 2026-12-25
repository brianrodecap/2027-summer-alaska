import { useMemo } from 'react';

import { useKeyedAsync } from '../hooks/useKeyedAsync';
import { routeAreaVias, type ViaRouting, viaStops } from '../model/areaVias';
import type { Route } from '../model/types';

const NONE: ViaRouting = new Map();

// How these routes' city vias are routed (routeAreaVias), empty until looked up. Asked
// again only when the routes' stops change.
export function useViaRouting(routes: Route[]): ViaRouting {
  const stops = useMemo(() => routes.map(viaStops).join(';'), [routes]);
  const { value } = useKeyedAsync(stops, routes.length > 0, () => routeAreaVias(routes));
  return value ?? NONE;
}
