import { openingVariantIndex } from '../../model/routePlanner';
import { routeForDrive } from '../../model/routeReverse';
import type { Place, Route, RouteEndpoint } from '../../model/types';

// A Transit's drive the planner is opened for: it shows only the routes between
// the two places (either way round), lands on the one in use, and hands a chosen
// variant back through onUse.
export interface DriveScope {
  from: Place;
  to: Place;
  routeId: string | null;
  variantId: string | null;
  onUse: (route: Route, variantId: string) => void;
}

export const endpoint = (p: Place): RouteEndpoint => ({
  id: p.id,
  label: p.label,
  ...(p.timeZone ? { timeZone: p.timeZone } : {}),
});

// The route and variant a drive already uses if it still connects the two
// places, else whichever route does, on its direct variant.
export function initialSelection(routes: Route[], drive: DriveScope | undefined) {
  const own = routes.find((r) => r._id === drive?.routeId);
  const route = drive && (own && routeForDrive([own], drive) ? own : routeForDrive(routes, drive));
  if (!route) return { id: null, variant: 0 };
  return { id: route._id, variant: openingVariantIndex(route, drive?.variantId ?? null) };
}
