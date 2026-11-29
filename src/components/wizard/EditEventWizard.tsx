import { useState } from 'react';

import { useToday } from '../../hooks/useToday';
import {
  activityFormFrom,
  type ActivityFormState,
  applyEntityForm,
  blankActivity,
  blankStay,
  blankTransit,
  type BookingSource,
  categoryForActivity,
  type EditKind,
  type Entity,
  entityDateOnly,
  mealDecisionForActivity,
  mealMergeTarget,
  mergeMealOptionIntoActivity,
  stayFormFrom,
  type StayFormState,
  transitFormFrom,
  type TransitFormState,
  type WizardCategory,
  wizardStepCanProceed,
  wizardStepsForCategory,
} from '../../model/editForms';
import type { Activity, Booking, Route, Stay, Transit, Traveler } from '../../model/types';
import { ConfirmableDeleteButton } from '../shared/ConfirmableDeleteButton';
import { renderWizardStep, type WizardStepContext } from './renderWizardStep';
import { useMealDecision, useMealDuplicateMerge } from './useMealDecision';
import { WizardShell, type WizardStep } from './WizardShell';

interface EditEventWizardProps {
  kind: EditKind;
  entity: Entity;
  stays: Stay[];
  activities: Activity[];
  transits: Transit[];
  tripTravelers: Traveler[];
  routes: Route[];
  bookingSource: BookingSource;
  onClose: () => void;
  onSave: (updated: Entity, bookings: Booking[]) => void;
  onDelete: (kind: EditKind, id: string) => void;
}

// Keyed by the entity's own id so switching to a different entity (e.g. one
// row's pencil tapped right after another's) resets the wizard's local
// state instead of carrying over stale field values.
export function EditEventWizard(props: EditEventWizardProps) {
  return <EditEventWizardBody {...props} key={props.entity._id} />;
}

function EditEventWizardBody({
  kind,
  entity,
  stays,
  activities,
  transits,
  tripTravelers,
  routes,
  bookingSource,
  onClose,
  onSave,
  onDelete,
}: EditEventWizardProps) {
  const [error, setError] = useState<string | null>(null);

  // All three form states are always kept around (rather than just the one
  // matching `kind`) so WizardStepContext never has to special-case a
  // missing form — only the one matching `kind`/`category` is ever actually
  // read back out at Save time. The other two are seeded from the entity
  // being edited's own real date (entityDateOnly), not '' — blankStay's
  // checkOutAt does real Date math via addDaysStr, which throws on ''.
  // Computed via a lazy useState initializer (like the three form states
  // below it) so entityDateOnly only runs once per mount, not on every
  // re-render of this body.
  const today = useToday();
  const [blankDate] = useState(() => entityDateOnly(kind, entity, today));
  // Only an Activity being edited actually is one — narrowed once here so
  // both the form-init below and the scenario-scoped duplicate search
  // further down share the same cast instead of each re-checking `kind`.
  const activityEntity = kind === 'activity' ? (entity as Activity) : null;
  const [activityForm, setActivityForm] = useState<ActivityFormState>(() =>
    activityFormFrom(activityEntity ?? blankActivity(entity.legId, blankDate), bookingSource),
  );
  const [stayForm, setStayForm] = useState<StayFormState>(() =>
    stayFormFrom(
      kind === 'stay' ? (entity as Stay) : blankStay(entity.legId, blankDate),
      bookingSource,
    ),
  );
  const [transitForm, setTransitForm] = useState<TransitFormState>(() =>
    transitFormFrom(
      kind === 'transit' ? (entity as Transit) : blankTransit(entity.legId, blankDate),
      bookingSource,
    ),
  );

  // An Activity's own category (plain vs. meal) is derived from its data,
  // not asked again — but stays changeable via the mealBranch step below,
  // same as a Stay/Transit's category is simply fixed to its own kind.
  const [category, setCategory] = useState<WizardCategory>(() =>
    kind === 'activity' ? categoryForActivity(activityForm) : kind,
  );
  const [mealDecision, handleMealDecisionChange] = useMealDecision(
    mealDecisionForActivity(activityForm),
    setActivityForm,
  );
  // Only an Activity actually carries a scenarioId to scope the duplicate
  // search by — a Stay/Transit being edited never reaches the meal branch at
  // all (kind === 'activity' is the only case wizardStepsForCategory's
  // mealBranch lead applies to), so null is never actually read here.
  const { duplicateMealActivity, mergeIntoDuplicate, setMergeIntoDuplicate } =
    useMealDuplicateMerge(activities, activityForm, activityEntity?.scenarioId ?? null, entity._id);

  const stepIds = wizardStepsForCategory(category, {
    lead: kind === 'activity' ? 'mealBranch' : null,
    duplicateMealActivity,
  });

  const ctx: WizardStepContext = {
    category,
    onCategoryChange: setCategory,
    mealDecision,
    onMealDecisionChange: handleMealDecisionChange,
    duplicateMealActivity,
    mergeIntoDuplicate,
    onMergeIntoDuplicateChange: setMergeIntoDuplicate,
    activityForm,
    onActivityFormChange: setActivityForm,
    stayForm,
    onStayFormChange: setStayForm,
    transitForm,
    onTransitFormChange: setTransitForm,
    stays,
    activities,
    transits,
    tripTravelers,
    routes,
  };

  const steps: WizardStep[] = stepIds.map((id) => ({
    id,
    content: renderWizardStep(id, ctx),
    canProceed: wizardStepCanProceed(id, {
      activityForm,
      stayForm,
      transitForm,
      duplicateMealActivity,
      mergeIntoDuplicate,
    }),
  }));

  const handleSave = () => {
    const clone = structuredClone(entity) as Entity;
    const result = applyEntityForm(
      kind,
      clone,
      {
        activity: activityForm,
        stay: stayForm,
        transit: transitForm,
      },
      tripTravelers.map((t) => t.id),
    );
    if ('error' in result) {
      setError(result.error);
      return;
    }
    // Merging folds this Activity's decided fields into the duplicate as one
    // more candidate (mergeMealOptionIntoActivity) and then removes this
    // entity outright — leaving it in place alongside the newly-merged
    // duplicate would just recreate the unmodeled-duplicate problem this
    // whole flow exists to avoid.
    const mergeTarget = mealMergeTarget(category, duplicateMealActivity, mergeIntoDuplicate);
    if (mergeTarget) {
      const merged = mergeMealOptionIntoActivity(
        mergeTarget,
        activityForm,
        tripTravelers.map((t) => t.id),
      );
      onSave(merged.activity, merged.bookings);
      onDelete(kind, entity._id);
      return;
    }
    onSave(clone, result.bookings);
  };

  return (
    <>
      <WizardShell
        title={`Edit ${kind}`}
        steps={steps}
        onCancel={onClose}
        onFinish={handleSave}
        finishLabel="Save"
        error={error}
        onDismissError={() => setError(null)}
        deleteSlot={
          <ConfirmableDeleteButton
            label={`Delete this ${kind}`}
            title={`Delete this ${kind}?`}
            message="This can't be undone from the app — it removes the entry entirely."
            onConfirm={() => onDelete(kind, entity._id)}
            sx={{ mt: 2 }}
          />
        }
      />
    </>
  );
}
