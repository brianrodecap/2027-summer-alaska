import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';

import { getStoredTripPicks, setStoredTripPicks } from '../config/tripPicks';
import {
  FilterSelectionContext,
  type FilterSelectionValue,
  MealOptionSelectionContext,
  type MealOptionSelectionValue,
  RouteVariantSelectionContext,
  type RouteVariantSelectionValue,
  type RowSelection,
  RowSelectionContext,
  type RowSelectionValue,
  ScenarioSelectionContext,
  type ScenarioSelectionValue,
} from './TripSelectionsContextObject';
import { usePhone } from './usePhone';

// Replaces the old vanilla-JS app's "read live tab state off the DOM" pattern
// (readDaySelections/recomputeRoutedTransits) with real React state. Every
// place trip-model.ts accepts a `live`/`selections` argument
// (resolveTransitRoute, buildLiveDays) derives it from these
// contexts via a small selector, instead of querying rendered DOM nodes.

function toggleInSet<T>(set: Set<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

// The scenario/route-tone/meal-option selections below all keep the same
// shape of state — a Map from some entity id to the tab currently picked for
// it — differing only in the key/value types, so they share this one hook
// rather than each hand-rolling its own useState + immutable-set updater.
// They are the reader's own view of the trip, kept per device (see tripPicks.ts),
// not trip content: a travel-mode pick, by contrast, is stored in
// TripData.travelModeOverrides (TravelInfoControl in DayTimeline.tsx).
function useMapSlot<K, V>(initial: () => Map<K, V>): [Map<K, V>, (key: K, value: V) => void] {
  const [map, setMap] = useState<Map<K, V>>(initial);
  const set = useCallback((key: K, value: V) => {
    setMap((prev) => new Map(prev).set(key, value));
  }, []);
  return [map, set];
}

const NO_FILTERS = new Set<string>();

export function TripSelectionsProvider({ slug, children }: { slug: string; children: ReactNode }) {
  // Read once per mount; TripLayout keys this provider by trip.
  const [stored] = useState(() => getStoredTripPicks(slug));
  const [scenarioPicks, setScenarioPicks] = useMapSlot(() => stored.scenarios);
  const [routeVariantIds, setRouteVariantIds] = useMapSlot(() => stored.routeVariants);
  const [mealOptionPicks, setMealOptionPicks] = useMapSlot(() => stored.mealOptions);
  useEffect(() => {
    // Nothing picked since loading: nothing new to save.
    const unchanged =
      scenarioPicks === stored.scenarios &&
      routeVariantIds === stored.routeVariants &&
      mealOptionPicks === stored.mealOptions;
    if (unchanged) return;
    setStoredTripPicks(slug, {
      scenarios: scenarioPicks,
      routeVariants: routeVariantIds,
      mealOptions: mealOptionPicks,
    });
  }, [slug, stored, scenarioPicks, routeVariantIds, mealOptionPicks]);
  const [pickedFilterTokens, setActiveFilterTokens] = useState<Set<string>>(new Set());
  // A phone has no filter button, so nothing is filtered there.
  const activeFilterTokens = usePhone() ? NO_FILTERS : pickedFilterTokens;
  const [rowSelection, setRowSelection] = useState<RowSelection | null>(null);

  const scenarioValue = useMemo<ScenarioSelectionValue>(
    () => ({ scenarioPicks, selectScenario: setScenarioPicks }),
    [scenarioPicks, setScenarioPicks],
  );

  const routeVariantValue = useMemo<RouteVariantSelectionValue>(
    () => ({ routeVariantIds, selectRouteVariant: setRouteVariantIds }),
    [routeVariantIds, setRouteVariantIds],
  );

  const mealOptionValue = useMemo<MealOptionSelectionValue>(
    () => ({ mealOptionPicks, selectMealOption: setMealOptionPicks }),
    [mealOptionPicks, setMealOptionPicks],
  );

  const filterValue = useMemo<FilterSelectionValue>(
    () => ({
      activeFilterTokens,
      toggleFilterToken: (token) => setActiveFilterTokens((prev) => toggleInSet(prev, token)),
      clearFilterTokens: () => setActiveFilterTokens(new Set()),
    }),
    [activeFilterTokens],
  );

  // A click on a handle in a different container adds that row to the
  // existing selection (recording this container as its own origin) rather
  // than resetting it — see RowSelection's own note in
  // TripSelectionsContextObject.ts on why a selection can span several
  // containers.
  const rowSelectionValue = useMemo<RowSelectionValue>(
    () => ({
      selection: rowSelection,
      toggleRowSelection: (dragId, containerId, members, isScenarioGroup) =>
        setRowSelection((prev) => {
          const rows = new Map(prev?.rows ?? []);
          if (rows.has(dragId)) rows.delete(dragId);
          else rows.set(dragId, { containerId, members, isScenarioGroup });
          return rows.size ? { rows } : null;
        }),
      clearRowSelection: () => setRowSelection(null),
    }),
    [rowSelection],
  );

  return (
    <ScenarioSelectionContext.Provider value={scenarioValue}>
      <RouteVariantSelectionContext.Provider value={routeVariantValue}>
        <MealOptionSelectionContext.Provider value={mealOptionValue}>
          <FilterSelectionContext.Provider value={filterValue}>
            <RowSelectionContext.Provider value={rowSelectionValue}>
              {children}
            </RowSelectionContext.Provider>
          </FilterSelectionContext.Provider>
        </MealOptionSelectionContext.Provider>
      </RouteVariantSelectionContext.Provider>
    </ScenarioSelectionContext.Provider>
  );
}
