import { arrayMove } from '@dnd-kit/sortable';
import { useState } from 'react';

import { recomputeRouteTravel, recomputeVariant, reorderRouteStages } from '../../model/directions';
import { applyRouteForm, blankRouteVariant, nextRouteId } from '../../model/editForms';
import { reverseRoute } from '../../model/routeReverse';
import type { Place, Route, RoutePlaceEntry, RouteVariant } from '../../model/types';
import { endpoint } from './driveScope';
import type { RouteSelection } from './useRouteSelection';

export const STALE =
  'The route changed while its drive times or the assistant were being looked up, so that change was not saved.';

// Changes to the open route, each saved as it is made.
export function useRouteEditing(selection: RouteSelection, onSave: (route: Route) => void) {
  const { selected, view, current, flip, activeVariant, latest, select, setVariant } = selection;
  // Why the last thing asked for was refused or failed, shown by PlannerNotices.
  const [problem, setProblem] = useState<string | null>(null);
  // Every route the planner saves, edited, new or proposed, goes through these checks.
  const saveRoute = (next: Route): boolean => {
    const clone = structuredClone(next);
    const message = applyRouteForm(clone, next);
    setProblem(message);
    if (!message) onSave(clone);
    return !message;
  };
  // Edits are made on the route as this drive sees it, and turned back before saving,
  // so the stored route keeps its direction.
  const saveEdited = (next: Route) => saveRoute(flip ? reverseRoute(next) : next);
  const editVariant = (patch: Partial<RouteVariant>): boolean =>
    !!view &&
    saveEdited({
      ...view,
      variants: view.variants.map((v, i) => (i === activeVariant ? { ...v, ...patch } : v)),
    });
  const editStop = (index: number, entry: RoutePlaceEntry): boolean =>
    !!current && editVariant({ places: current.places.map((p, i) => (i === index ? entry : p)) });
  // The new variant's index, or null when it was not added.
  const addVariant = async (): Promise<number | null> => {
    if (!view || pending) return null;
    setPending(current?.places ?? []);
    try {
      const blank = { ...blankRouteVariant(view.variants), label: 'New variant' };
      // Its one leg, from start to end, is looked up like any other.
      const variant = await recomputeVariant(blank, view.from.id, view.to.id);
      if (latest.current.view !== view) {
        setProblem(STALE);
        return null;
      }
      if (saveEdited({ ...view, variants: [...view.variants, variant] })) {
        setVariant(view.variants.length);
        return view.variants.length;
      }
      return null;
    } finally {
      setPending(null);
    }
  };
  const removeVariant = () => {
    if (
      view &&
      saveEdited({ ...view, variants: view.variants.filter((_, i) => i !== activeVariant) })
    ) {
      setVariant(0);
    }
  };

  // A change to a variant's places (a new order, a removed stop, an added one) has
  // its drive times looked up and is then saved. While that runs the list already
  // shows it, and editing waits. A lookup that fails keeps that leg's old numbers.
  // If the route changed meanwhile, the change is dropped
  // rather than overwriting it.
  const [pending, setPending] = useState<RoutePlaceEntry[] | null>(null);
  const commit = async (
    places: RoutePlaceEntry[],
    compute: (v: RouteVariant) => Promise<RouteVariant>,
  ) => {
    if (!view || !current || pending) return;
    setPending(places);
    try {
      const next = await compute(current);
      // Laid on the route as it is now, so edits made during the lookups survive.
      const base = latest.current.view;
      if (!base || base.variants[activeVariant] !== current) return setProblem(STALE);
      saveEdited({
        ...base,
        variants: base.variants.map((v, i) => (i === activeVariant ? next : v)),
      });
    } finally {
      setPending(null);
    }
  };
  const ends = [view?.from.id ?? null, view?.to.id ?? null] as const;
  const commitOrder = (order: number[]) => {
    if (!current) return;
    commit(
      order.map((i) => current.places[i]),
      (v) => reorderRouteStages(v, order, ...ends),
    );
  };
  const move = (from: number, to: number) =>
    commitOrder(arrayMove(current?.places.map((_, i) => i) ?? [], from, to));
  const removeStop = (index: number) => {
    if (!current) return;
    const places = current.places.filter((_, i) => i !== index);
    commit(places, (v) => recomputeVariant({ ...v, places }, ...ends, index));
  };
  // A new stop at `index` (the end by default), its drive times looked up from there.
  const addStop = (
    place: Place,
    kind: RoutePlaceEntry['kind'] = 'waypoint',
    index = current?.places.length ?? 0,
  ) => {
    if (!current) return;
    const places = [...current.places];
    places.splice(index, 0, { kind, place, travel: { minutes: 0 } });
    commit(places, (v) => recomputeVariant({ ...v, places }, ...ends, index));
  };
  // A new route has one direct variant, from start to end, with its real drive time.
  const [creating, setCreating] = useState(false);
  const createRoute = async (from: Place, to: Place) => {
    setCreating(true);
    const made = await recomputeRouteTravel({
      _id: '',
      from: endpoint(from),
      to: endpoint(to),
      variants: [{ ...blankRouteVariant(), label: 'Direct' }],
      images: [],
    });
    setCreating(false);
    // The id is taken from the routes as they are after the lookups, so a route saved
    // meanwhile is not overwritten.
    const route = { ...made, _id: nextRouteId(latest.current.routes) };
    if (saveRoute(route)) select(route._id);
  };
  // The saved route's own start and end. A new place at either has every variant's
  // drive times looked up again; a new name alone doesn't.
  const setEnds = async (from: Place, to: Place) => {
    if (!selected || pending) return;
    const next = { ...selected, from: endpoint(from), to: endpoint(to) };
    if (from.id === selected.from.id && to.id === selected.to.id) return void saveRoute(next);
    setPending(current?.places ?? []);
    try {
      const timed = await recomputeRouteTravel(next);
      if (latest.current.selected !== selected) return setProblem(STALE);
      saveRoute(timed);
    } finally {
      setPending(null);
    }
  };
  // Swaps the saved route's own direction.
  const reverse = () => selected && saveRoute(reverseRoute(selected));

  return {
    problem,
    setProblem,
    saveRoute,
    pending,
    editVariant,
    editStop,
    addVariant,
    removeVariant,
    commitOrder,
    move,
    removeStop,
    addStop,
    creating,
    createRoute,
    setEnds,
    reverse,
  };
}

export type RouteEditing = ReturnType<typeof useRouteEditing>;
