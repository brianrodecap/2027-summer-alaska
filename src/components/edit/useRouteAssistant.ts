import { useState } from 'react';

import { resolveRouteProposal } from '../../model/askAIDrafts';
import { recomputeRouteTravel } from '../../model/directions';
import { applyRouteForm, nextRouteId } from '../../model/editForms';
import { draftVariantId, revisedVariantId } from '../../model/routePlanner';
import { routeForDrive } from '../../model/routeReverse';
import { planRouteQuestion, type RouteTask, routeTaskQuestion } from '../../model/routeTasks';
import { DEFAULT_ROUTE_TONE, transitRouteLabel as routeLabel } from '../../model/tripModel';
import type { Route } from '../../model/types';
import { useTripData } from '../../state/useTripData';
import type { DriveScope } from './driveScope';
import { type RouteEditing, STALE } from './useRouteEditing';
import type { RouteSelection } from './useRouteSelection';
import { useRouteTask } from './useRouteTask';

// A route the assistant proposed, awaiting review: `variantId` is the variant to
// preview (none when it can't be told), and `where` the part of the panel the card
// sits in. It was made for the route (and variant) in `base`, and is shown only while
// that is what's open and unchanged; a new route has no base.
export interface ProposedDraft {
  route: Route;
  isNew: boolean;
  summary: string;
}
interface AiDraft extends ProposedDraft {
  base: Route | null;
  variant: number;
  variantId: string | null;
  where: 'stops' | 'top';
}

// The assistant's tasks: each asks one question and gets back a route to review,
// laid beside what it changes and accepted or discarded like Optimize's.
export function useRouteAssistant(
  selection: RouteSelection,
  drive: DriveScope | undefined,
  { saveRoute, setProblem }: RouteEditing,
  proposed?: ProposedDraft,
) {
  const { selected, activeVariant, latest, select } = selection;
  const [aiDraft, setAiDraft] = useState<AiDraft | null>(() =>
    proposed
      ? {
          ...proposed,
          base: selected,
          variant: activeVariant,
          variantId: draftVariantId(
            proposed.route,
            selected,
            selected ? 'scenic' : DEFAULT_ROUTE_TONE,
            revisedVariantId(proposed.route, selected),
          ),
          where: 'top',
        }
      : null,
  );
  const { data } = useTripData();
  const task = useRouteTask(setProblem);
  // Which control asked, so the wait is shown beside it.
  const [asking, setAsking] = useState<'stops' | 'scenic' | 'plan'>('plan');
  const ask = async (
    question: string,
    tone: string,
    where: AiDraft['where'],
    base: Route | null = null,
    revisedId?: string,
  ) => {
    setAsking(where === 'stops' ? 'stops' : base ? 'scenic' : 'plan');
    const opened = latest.current;
    const moved = () =>
      latest.current.key !== opened.key || latest.current.selected !== opened.selected;
    const proposal = await task.run(question);
    if (!proposal || !data) return;
    if (moved()) return setProblem(STALE);
    const resolved = resolveRouteProposal(proposal, data, {
      addOnly: !revisedId && base !== null,
    });
    if ('error' in resolved) return setProblem(resolved.error);
    // A route planned for a drive has to connect that drive's two places.
    if (drive && !routeForDrive([resolved.route], drive)) {
      return setProblem(`That route doesn't connect ${routeLabel(drive)}.`);
    }
    const route = await recomputeRouteTravel(resolved.route);
    if (moved()) return setProblem(STALE);
    setAiDraft({
      base,
      variant: activeVariant,
      route,
      isNew: resolved.isNew,
      summary: proposal.summary,
      variantId: draftVariantId(route, base, tone, revisedId),
      where,
    });
  };
  const suggest = (kind: RouteTask) => {
    const stored = selected?.variants[activeVariant];
    if (selected && stored) {
      const scenic = kind === 'scenic';
      ask(
        routeTaskQuestion(kind, selected, stored),
        scenic ? 'scenic' : stored.tone,
        scenic ? 'top' : 'stops',
        selected,
        scenic ? undefined : stored.id,
      );
    }
  };
  const aiShown =
    aiDraft &&
    (aiDraft.base === null ||
      (aiDraft.base === selected && (aiDraft.where === 'top' || aiDraft.variant === activeVariant)))
      ? aiDraft
      : null;
  const draftProblem = aiShown && applyRouteForm({ ...aiShown.route }, aiShown.route);
  const accept = () => {
    if (!aiShown || draftProblem) return;
    // A new route's id is taken from the routes as they are now, so one made since it was
    // proposed is not overwritten.
    const route = aiShown.isNew
      ? { ...aiShown.route, _id: nextRouteId(latest.current.routes) }
      : aiShown.route;
    if (!saveRoute(route)) return;
    select(
      route._id,
      Math.max(
        0,
        aiShown.route.variants.findIndex((v) => v.id === aiShown.variantId),
      ),
    );
    setAiDraft(null);
  };
  return {
    // The draft to review, or null when it was made for something no longer open.
    draft: aiShown,
    // Why it can't be accepted, or null.
    draftProblem,
    // The route it proposes, wherever the reader is: its places are looked up too.
    draftRoute: aiDraft?.route ?? null,
    busy: task.busy,
    // Which control the wait is shown beside, or null when nothing is asked.
    asking: task.busy ? asking : null,
    // Asks for routes in the reader's own words.
    plan: (request: string) => ask(planRouteQuestion(request), DEFAULT_ROUTE_TONE, 'top'),
    suggest,
    accept,
    discard: () => setAiDraft(null),
  };
}
