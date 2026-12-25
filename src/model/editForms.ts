// Form-state shapes and pure apply functions for the edit dialog — a direct
// port of edit.js's per-kind read/apply logic, adapted to read a plain form
// object instead of a DOM formEl. Each applyXyzEdit function mutates the
// entity passed in (the caller passes a clone — see EditContext) and
// returns null on success or a message to show inline, exactly like the
// original.
import {
  type BookingFormValue,
  bookingFormValueFrom,
  bookingIdFromForm,
  readBookingFormValue,
  withPayable,
} from './bookingFormValue';
import { bookingById, bookingReferrers } from './bookings';
import { DINING_FORMAT_LABEL } from './formatting';
import { resolveScenarioToneChange } from './scenarioGroups';
import { stayName, stayRoom, stayRowPlace } from './stayPlaces';
import {
  activityHeadline,
  activityTimelineStart,
  activityZone,
  addDaysStr,
  arrivalProblem,
  canonicalZone,
  clockAfterChange,
  dateOnly,
  DEFAULT_ROUTE_TONE,
  departure,
  directVariantProblem,
  entityLabel,
  flatRowProblem,
  formatDateLabel,
  hasDirectVariant,
  instantOf,
  isNonNegativeNumber,
  mealOptionLabel,
  orderInstant,
  PICK_FOR_ZONES,
  resolveActivityDate,
  routeTitle,
  setClockZone,
  stayTimingProblems,
  stayZone,
  transitRouteLabel,
  tripClock,
  variantIdProblem,
  type ZonedTime,
} from './tripModel';
import type {
  Activity,
  Booking,
  DiningFormat,
  Image,
  Leg,
  LodgingStay,
  MealOption,
  MealType,
  OnboardStay,
  Package,
  Place,
  PortCall,
  Ref,
  Route,
  RouteVariant,
  Scenario,
  SeatAssignment,
  Stay,
  StayRelation,
  TimeLabel,
  Transit,
  Traveler,
  TravelMode,
  TravelModeOverride,
  Trip,
  TripData,
} from './types';

// ---------- blank entities, for the day list's own "Add" button ----------
//
// Each starts with just enough filled in to place it on the day it was
// added from (legId, plus a same-day date/time default) — every other field
// is left at its "nothing decided yet" value, same as an author would leave
// it blank in the JSON. The edit dialog's own validation (applyActivityForm
// et al.) is what forces a real time to be entered before Save.

export function blankActivity(
  legId: string,
  date: string,
  scenarioId: string | null = null,
): Activity {
  return {
    _id: crypto.randomUUID(),
    legId,
    scenarioId,
    startAt: null,
    durationMinutes: null,
    timeLabel: null,
    date,
    text: '',
    place: null,
    bookingId: null,
    mealType: null,
    diningFormat: null,
    includedIn: null,
    options: null,
    travelers: null,
    images: [],
  };
}

export function blankStay(legId: string, date: string): LodgingStay {
  return {
    _id: crypto.randomUUID(),
    legId,
    scenarioId: null,
    checkInAt: `${date}T15:00`,
    checkOutAt: `${addDaysStr(date, 1)}T11:00`,
    lodging: { place: { id: null, label: '' } },
    bookingId: null,
    packages: null,
    images: [],
  };
}

export function blankOnboardStay(legId: string, date: string): OnboardStay {
  const { lodging: _lodging, ...rest } = blankStay(legId, date) as LodgingStay;
  return {
    ...rest,
    onboard: {
      kind: 'ship',
      vessel: '',
      boardAt: { id: null, label: '' },
      leaveAt: { id: null, label: '' },
    },
  };
}

export function blankTransit(legId: string, date: string): Transit {
  return {
    _id: crypto.randomUUID(),
    legId,
    journeyId: null,
    scenarioId: null,
    mode: 'drive',
    travelers: null,
    from: { id: null, label: '' },
    to: { id: null, label: '' },
    departsAt: `${date}T09:00`,
    arrivesAt: null,
    routeId: null,
    routeVariant: null,
    bookingId: null,
    images: [],
  };
}

// ---------- kind→collection dispatch, shared by EditContext, EditDialog,
// and ImportDocumentDialog rather than each re-deriving it ----------

export type EditKind = 'activity' | 'stay' | 'transit';

// The union every editable-entity kind resolves to — shared by EditContext,
// EditDialog, and both wizard components rather than each re-spelling it.
export type Entity = Activity | Stay | Transit;

export const COLLECTION_FOR_KIND: Record<EditKind, 'activities' | 'stays' | 'transits'> = {
  activity: 'activities',
  stay: 'stays',
  transit: 'transits',
};

export const EDIT_KINDS = Object.keys(COLLECTION_FOR_KIND) as EditKind[];

// Capitalized display name for each EditKind — shared by the document-import
// panels' "Detected: ..." summaries rather than each re-spelling the table.
export const EDIT_KIND_LABEL: Record<EditKind, string> = {
  activity: 'Activity',
  stay: 'Stay',
  transit: 'Transit',
};

// Maps each EditKind literal to its concrete entity type, so a caller that
// passes a literal kind (e.g. usePatchEntity('stay', id)) gets a patch
// callback typed to that one entity — not the untyped Activity | Stay |
// Transit union — without an unsafe cast at every call site.
export type KindToEntity = { activity: Activity; stay: Stay; transit: Transit };

export function findByKind<
  T extends { activities: Activity[]; stays: Stay[]; transits: Transit[] },
>(kind: EditKind, id: string, data: T): Entity | undefined {
  return (data[COLLECTION_FOR_KIND[kind]] as Entity[]).find((e) => e._id === id);
}

// Finds the one entity named by kind+id and replaces it with `patch`'s
// result, leaving everything else untouched — the read side of findByKind
// above, used wherever a change needs to reach one entity buried in
// TripData without a whole edit-form Save (see useHeroImageSelect, which
// patches an entity's own images array when a viewer picks a new hero
// photo from its card).
export function patchByKind<
  T extends { activities: Activity[]; stays: Stay[]; transits: Transit[] },
  K extends EditKind,
>(data: T, kind: K, id: string, patch: (entity: KindToEntity[K]) => KindToEntity[K]): T {
  const collection = COLLECTION_FOR_KIND[kind];
  return {
    ...data,
    [collection]: (data[collection] as Entity[]).map((e) =>
      e._id === id ? patch(e as KindToEntity[K]) : e,
    ),
  };
}

// Shared "replace by _id, else append" used by every collection's own
// onSave (Route/Scenario dialogs, EditContext) so the two shapes can't
// silently diverge.
export function upsertById<T extends { _id: string }>(list: T[], item: T): T[] {
  return upsertBy(list, item, '_id');
}

function upsertBy<T, K extends keyof T>(list: T[], item: T, key: K): T[] {
  return list.some((existing) => existing[key] === item[key])
    ? list.map((existing) => (existing[key] === item[key] ? item : existing))
    : [...list, item];
}

// The one commit for an edit-form Save: the entity itself plus every Booking
// document its form wrote (its own, and each meal candidate's — see
// bookingWritesFor). A booking shared with another entity (a round trip's
// other flight) is written once here and both see the change. A booking the
// edit left unreferenced is dropped by setData (withoutOrphanBookings).
export function commitEntityEdit<
  T extends Pick<TripData, 'legs' | 'activities' | 'stays' | 'transits' | 'bookings'>,
>(data: T, kind: EditKind, entity: Entity, bookings: Booking[]): T {
  const next = upsertByKind(data, kind, entity);
  return { ...next, bookings: bookings.reduce(upsertById, next.bookings) };
}

// Adds a reviewed draft's new travelers (see DraftReview.travelers) to the
// trip, replacing any with the same id — two drafts of one import can both
// name the same new person. Unchanged data when there are none.
export function withTripTravelers<T extends Pick<TripData, 'trip'>>(
  data: T,
  travelers: Traveler[],
): T {
  if (!travelers.length) return data;
  return {
    ...data,
    trip: {
      ...data.trip,
      travelers: travelers.reduce((list, t) => upsertBy(list, t, 'id'), data.trip.travelers),
    },
  };
}

export function deleteEntityByKind<
  T extends Pick<TripData, 'legs' | 'activities' | 'stays' | 'transits' | 'bookings'>,
>(data: T, kind: EditKind, id: string): T {
  const collection = COLLECTION_FOR_KIND[kind];
  return { ...data, [collection]: (data[collection] as Entity[]).filter((e) => e._id !== id) };
}

// Replaces-or-appends `entity` in whichever collection its kind lives in —
// the one shared write path for EditContext's Save and AddEventWizard's
// onSaveEntity (a merged duplicate meal reuses an existing Activity's own id
// and must replace it in place instead of adding a second copy).
export function upsertByKind<
  T extends { activities: Activity[]; stays: Stay[]; transits: Transit[] },
>(data: T, kind: EditKind, entity: Entity): T {
  const collection = COLLECTION_FOR_KIND[kind];
  return { ...data, [collection]: upsertById(data[collection] as Entity[], entity) };
}

// The one write path for a scenario Save: the scenario-tone invariant (every
// group keeps exactly one Ideal) is enforced HERE, at the write, rather than
// by each dialog that offers a Save. `scenario` is the already-applied form
// (applyScenarioForm's clone) and `data` the store BEFORE the edit. Returns
// the new store — the scenario plus any siblings whose tone had to swap with
// it — or a message naming why the edit can't be made to hold the invariant.
export function applyScenarioSave<
  T extends Pick<TripData, 'scenarios' | 'activities' | 'transits'>,
>(data: T, scenario: Scenario, isNew: boolean): { data: T } | { error: string } {
  const outcome = resolveScenarioToneChange(data, scenario, isNew);
  if ('error' in outcome) return { error: outcome.error };
  return {
    data: {
      ...data,
      scenarios: [scenario, ...outcome.changed].reduce(upsertById, data.scenarios),
    },
  };
}

// What one booking document pays for, in reader-facing labels — so a booking
// shared by a round trip's two flights shows "Covers ANC → OTZ, OTZ → ANC"
// wherever it's edited, since a change there reaches both.
export function bookingCoverageLabels(
  data: Pick<TripData, 'legs' | 'stays' | 'transits' | 'activities'>,
  bookingId: string,
  excludeId?: string,
): string[] {
  return bookingReferrers(data, bookingId).flatMap((ref) => {
    if (ref.id === excludeId) return [];
    if (ref.kind === 'leg') return ref.entity.name;
    if (ref.kind === 'mealOption') return mealOptionLabel(ref.meal, ref.entity);
    return entityLabel(ref.kind, ref.entity);
  });
}

// The read side of the same segmentKey → mode lookup applyTravelModeSelection
// writes below — an absent entry means DRIVE, never spelled out per call site
// so that default can't drift between DayTimeline's TravelInfoControl and
// DayMapSidebar's own segment-mode lookup.
export function resolveTravelMode(overrides: TravelModeOverride[], segmentKey: string): TravelMode {
  return overrides.find((o) => o.segmentKey === segmentKey)?.mode ?? 'DRIVE';
}

// DayTimeline's TravelInfoControl's own onChange — picking DRIVE removes the
// segment's entry rather than storing it explicitly, since DRIVE is what an
// absent entry already defaults to (see TravelModeOverride in types.ts), so
// this never grows a list of no-op overrides.
export function applyTravelModeSelection(
  overrides: TravelModeOverride[],
  segmentKey: string,
  mode: TravelMode,
): TravelModeOverride[] {
  const withoutSegment = overrides.filter((o) => o.segmentKey !== segmentKey);
  return mode === 'DRIVE' ? withoutSegment : [...withoutSegment, { segmentKey, mode }];
}

// ---------- includedIn (Activity's own decided dining format, and every
// MealOption candidate, both point at whichever Stay/Package/Activity/Transit
// a diningFormat of 'included'/'package'/'included-with-activity'/
// 'included-with-transit' is actually included/covered by) ----------
//
// includedIn points at a whole Stay's base rate, one specific Package nested
// inside a Stay, the other Activity this meal is bundled into for
// 'included-with-activity' (a packed lunch eaten mid-hike, say), or the
// Transit it's served during for 'included-with-transit' (an in-flight meal,
// a ferry snack bar) — flattened here into a single select whose value
// encodes both the entity kind and id ('stay:<id>' / 'package:<id>' /
// 'activity:<id>' / 'transit:<id>'). Only non-meal Activities are offered: a
// meal being "included with" another meal isn't a real case.
// One candidate for the "Included in" select — grouped and jumped-to by
// date (see IncludedInField), since names alone can repeat across the trip
// (e.g. two different days both have a "Free time" activity).
export interface IncludedInOption {
  value: string;
  label: string;
  date: string; // ISO date, for grouping
  at: ZonedTime; // when it happens, on its own clock: ordered as the day list orders it
}

// A meal candidate as the edit form holds it: the stored MealOption, with its
// bookingId swapped for an editable booking value (see BookingFormValue) —
// converted back by applyActivityForm, whose bookingWritesFor collects the
// Booking documents these values write.
export interface MealOptionForm extends Omit<MealOption, 'bookingId'> {
  booking: BookingFormValue;
}

// What a form needs to seed its booking fields: the bookings to resolve an id
// against, and every entry that can point at one (for the "Covers …" line).
export type BookingSource = Pick<
  TripData,
  'bookings' | 'legs' | 'stays' | 'transits' | 'activities'
>;

// For a blank entity, which has no booking to resolve.
export const NO_BOOKINGS: BookingSource = {
  bookings: [],
  legs: [],
  stays: [],
  transits: [],
  activities: [],
};

function bookingFormFor(source: BookingSource, bookingId: string | null): BookingFormValue {
  const booking = bookingById(source.bookings, bookingId);
  return bookingFormValueFrom(booking, booking ? bookingCoverageLabels(source, booking._id) : []);
}

export function mealOptionFormFrom(option: MealOption, source: BookingSource): MealOptionForm {
  const { bookingId, ...rest } = option;
  return { ...rest, booking: bookingFormFor(source, bookingId) };
}

function mealOptionFromOptionForm(form: MealOptionForm): MealOption {
  const { booking, ...rest } = form;
  return { ...rest, bookingId: bookingIdFromForm(booking) };
}

export function blankMealOption(): MealOptionForm {
  return {
    _id: crypto.randomUUID(),
    diningFormat: 'sit-down',
    place: null,
    includedIn: null,
    booking: bookingFormValueFrom(null),
  };
}

// When an entity starts: check-in, departure, or an Activity's own startAt
// (undefined for an untimed one).
export function entityStartAt(
  kind: EditKind,
  entity: Activity | Stay | Transit,
): string | null | undefined {
  if (kind === 'stay') return (entity as Stay).checkInAt;
  if (kind === 'transit') return (entity as Transit).departsAt;
  return (entity as Activity).startAt;
}

// The one real date any Activity/Stay/Transit resolves to, whatever kind it
// actually is — used by EditEventWizard to seed the *other* two kinds'
// otherwise-unused blank forms; every entity always carries a real date,
// unlike '' — which addDaysStr's Date math can't parse and throws on; see
// blankStay's checkOutAt). An undated Activity falls back to `today`.
export function entityDateOnly(kind: EditKind, entity: Entity, today: string): string {
  if (kind === 'stay') return dateOnly((entity as Stay).checkInAt);
  if (kind === 'transit') return dateOnly((entity as Transit).departsAt);
  return resolveActivityDate(entity as Activity) ?? today;
}

// The same wall time on the same clock, or the same instant on two known clocks. A wall
// time on an unknown clock isn't the same as one on a known clock.
function sameMoment(a: ZonedTime, b: ZonedTime): boolean {
  // Equal wall time on equal (even unknown) clocks stays the same moment.
  if (a.at === b.at && a.zone === b.zone) return true;
  const instant = instantOf(a.at, a.zone);
  return instant !== null && instant === instantOf(b.at, b.zone);
}

// Finds an existing Activity that the wizard's in-progress meal would
// otherwise sit alongside as an unmodeled duplicate — breakfast/lunch/dinner
// match on day + meal type alone (any two Lunches that day are the same
// undecided lunch, whatever time each was given); a Snack only matches an
// exact same startAt, since snacks are looser and more frequent than a
// day's three main meals, so same-day-and-type alone would over-match.
// `scenarioId` scopes the search to the branch the in-progress meal actually
// belongs to (the day's currently-active scenario tab for a new meal, or the
// Activity's own scenarioId when editing one) — a candidate whose own
// scenarioId doesn't match exactly (including both being null, for a
// non-branching day) belongs to a different, mutually-exclusive scenario
// and must never be silently folded in: e.g. a Talkeetna-only lunch is not a
// duplicate of a new lunch being added under the Denali tab, even though
// both fall on the same date. `excludeId` leaves out the Activity being
// edited itself — EditEventWizard passes its own entity's id so editing a
// meal's date/type into another day's slot doesn't just "find" itself as the
// duplicate; AddEventWizard has no existing entity yet, so it never needs to
// pass one.
export function findDuplicateMealActivity(
  activities: Activity[],
  mealType: MealType | '',
  startsDate: string | null,
  startsTime: string | null,
  // The clock the meal's time is read on (activityZone): a snack is the same one at the
  // same moment, whatever clock each is stated on.
  zone: string | null,
  scenarioId: string | null,
  excludeId?: string,
): Activity | null {
  if (!mealType || !startsDate) return null;
  const candidates = activities.filter((a) => a._id !== excludeId && a.scenarioId === scenarioId);
  if (mealType === 'snack') {
    if (!startsTime) return null;
    const startAt = `${startsDate}T${startsTime}`;
    return (
      candidates.find(
        (a) =>
          a.mealType === 'snack' &&
          a.startAt !== null &&
          sameMoment({ at: startAt, zone }, { at: a.startAt, zone: activityZone(a) }),
      ) ?? null
    );
  }
  return (
    candidates.find((a) => a.mealType === mealType && resolveActivityDate(a) === startsDate) ?? null
  );
}

// Folds the wizard's in-progress "decided" meal fields into `duplicate` as
// one more MealOption, instead of letting it become a second, competing
// Activity. If `duplicate` isn't already undecided, its own decided
// place/diningFormat/includedIn/booking become candidate zero first — same
// "promote to a candidate" shape applyActivityForm already uses in reverse
// when a form's options list empties back out.
function toMealOptionForm(fields: Omit<MealOptionForm, '_id'>): MealOptionForm {
  return { _id: crypto.randomUUID(), ...fields };
}

// The form's own decided-place fields (place/diningFormat/includedIn/
// booking), repackaged as one MealOption — shared by mergeMealOptionIntoActivity
// (folding a whole new draft in as a candidate) and changeMealDecisionForm
// below (folding just the place already picked in as candidate zero, when
// switching from decided to undecided mid-wizard).
export function mealOptionFromForm(
  form: Pick<ActivityFormState, 'diningFormat' | 'place' | 'includedIn' | 'booking'>,
): MealOptionForm {
  return toMealOptionForm({
    diningFormat: form.diningFormat || 'sit-down',
    place: form.place,
    includedIn: form.includedIn,
    booking: form.booking,
  });
}

// Wraps the "Do you know where yet?" toggle's own onChange — a genuine
// toggle has to be lossless in both directions, or switching back and forth
// quietly drops whatever was entered. Undecided keeps candidate zero as the
// decided place (mirroring MealOptionList's own "options[0] is the default
// tab" rule), so going decided -> undecided -> decided is a no-op, not a
// one-way trip.
export function changeMealDecisionForm(
  form: ActivityFormState,
  next: MealDecision,
): ActivityFormState {
  if (next === 'undecided') {
    if (!form.place) return form;
    return { ...form, place: null, options: [mealOptionFromForm(form), ...form.options] };
  }
  if (!form.options.length) return form;
  const [first, ...rest] = form.options;
  return {
    ...form,
    place: first.place,
    diningFormat: first.diningFormat,
    includedIn: first.includedIn,
    booking: first.booking,
    options: rest,
  };
}

// Returns the merged Activity plus the Booking the new candidate's own form
// wrote (if any) — the duplicate's existing bookings are only re-pointed, never
// rewritten, so that one is the only document the caller has to commit.
export function mergeMealOptionIntoActivity(
  duplicate: Activity,
  form: ActivityFormState,
  party: string[],
): { activity: Activity; bookings: Booking[] } {
  const merged = structuredClone(duplicate);
  const newOption = mealOptionFromOptionForm(mealOptionFromForm(form));
  if (merged.options?.length) {
    merged.options = [...merged.options, newOption];
  } else {
    setMealOptions(merged, [optionFromDecided(merged), newOption]);
  }
  const booking = readBookingFormValue(form.booking, pricedTravelers(form, party));
  return { activity: merged, bookings: booking ? [booking] : [] };
}

// The only diningFormat values whose meaning actually depends on an
// includedIn ref — the same set includedInOptions below branches on, shared
// so every includedIn-showing form (the single-choice ActivityEditForm path
// and each MealOptionList candidate row) gates the field identically.
export const DINING_FORMATS_WITH_INCLUDED_IN: DiningFormat[] = [
  'included',
  'package',
  'included-with-activity',
  'included-with-transit',
];

// The DiningFormat values a meal candidate can take on its own — the ones
// that don't need an includedIn Ref pointing at a specific Stay/Package/
// Activity/Transit (an included meal names what includes it separately, see
// proposals.ts's includedWith). Derived
// from DINING_FORMATS_WITH_INCLUDED_IN above, the same partition
// ActivityEditForm and MealOptionList already gate on, rather than a second
// hand-maintained list that could drift if a DiningFormat value is ever added.
export const EXTRACTABLE_DINING_FORMATS: DiningFormat[] = (
  Object.keys(DINING_FORMAT_LABEL) as DiningFormat[]
).filter((format) => !DINING_FORMATS_WITH_INCLUDED_IN.includes(format));

// The candidate list depends on which diningFormat is selected — 'included'
// only offers stays, 'package' only offers the packages Stays, Transits and Activities hold, and so on — so callers
// must pass the current diningFormat to keep the dropdown from mixing
// unrelated entity kinds together. Labels are bare names (no "Included
// with"/"Package:" prefix) — the date grouping disambiguates instead.
// Options come back grouped by date, each date's in real time on their own
// clocks (orderInstant, as the day list orders them), so each date's entries
// are contiguous for grouping even when clocks differ.
export function includedInOptions(
  diningFormat: DiningFormat | '',
  stays: Stay[],
  activities: Activity[],
  transits: Transit[],
): IncludedInOption[] {
  const options: IncludedInOption[] = [];
  if (diningFormat === 'included') {
    for (const stay of stays) {
      options.push({
        value: `stay:${stay._id}`,
        label: stayName(stay) ?? stay._id,
        date: dateOnly(stay.checkInAt),
        at: { at: stay.checkInAt, zone: stayZone(stay) },
      });
    }
  } else if (diningFormat === 'package') {
    const holders: { packages?: Package[] | null; date: string; at: ZonedTime }[] = [
      ...stays.map((s) => ({
        ...s,
        date: dateOnly(s.checkInAt),
        at: { at: s.checkInAt, zone: stayZone(s) },
      })),
      ...transits.map((t) => ({ ...t, date: dateOnly(t.departsAt), at: departure(t) })),
      ...activities.flatMap((a) => {
        const on = activityOn(a);
        return on ? [{ ...a, ...on }] : [];
      }),
    ];
    for (const { packages, date, at } of holders) {
      for (const pkg of packages ?? []) {
        options.push({ value: `package:${pkg._id}`, label: pkg.name, date, at });
      }
    }
  } else if (diningFormat === 'included-with-activity') {
    for (const activity of activities) {
      if (activity.mealType) continue;
      const on = activityOn(activity);
      if (!on) continue;
      options.push({ value: `activity:${activity._id}`, label: activityHeadline(activity), ...on });
    }
  } else if (diningFormat === 'included-with-transit') {
    for (const transit of transits) {
      options.push({
        value: `transit:${transit._id}`,
        label: transitRouteLabel(transit),
        date: dateOnly(transit.departsAt),
        at: departure(transit),
      });
    }
  }
  if (options.length < 2) return options;
  const clock = tripClock({ stays, activities, transits });
  return options
    .map((option) => ({ option, order: orderInstant(option.at, clock) }))
    .sort((a, b) => a.option.date.localeCompare(b.option.date) || a.order - b.order)
    .map(({ option }) => option);
}

// An Activity's date and when it happens, as the day list orders it
// (activityTimelineStart, whose time is on that date); null while it has no date.
function activityOn(activity: Activity): { date: string; at: ZonedTime } | null {
  const at = activityTimelineStart(activity);
  return at && { date: dateOnly(at.at), at };
}

export function includedInValue(includedIn: Ref | null): string {
  return includedIn && 'entity' in includedIn ? `${includedIn.entity}:${includedIn.id}` : '';
}

export function parseIncludedIn(value: string): Ref | null {
  if (!value) return null;
  const [entity, id] = value.split(':');
  return entity === 'stay' || entity === 'package' || entity === 'activity' || entity === 'transit'
    ? { entity, id }
    : null;
}

// ---------- Activity ----------

export interface ActivityFormState {
  startsDate: string | null;
  startsTime: string | null;
  durationMinutes: number | null;
  timeLabel: TimeLabel | '';
  text: string;
  mealType: MealType | '';
  diningFormat: DiningFormat | '';
  place: Place | null;
  clockZone: string; // the booking's own clock (Activity.clockZone); '' for the place's
  includedIn: Ref | null;
  options: MealOptionForm[];
  travelerIds: string[];
  booking: BookingFormValue;
  packages: Package[];
}

// Starts' date field carries activity.date when there's no startAt — the
// only way a fuzzy-timeLabel activity's date ever reaches the form at all.
export function activityFormFrom(activity: Activity, source: BookingSource): ActivityFormState {
  const startsDate = resolveActivityDate(activity);
  const startsTime = activity.startAt ? activity.startAt.slice(11, 16) : null;
  return {
    startsDate,
    startsTime,
    durationMinutes: activity.durationMinutes,
    timeLabel: activity.timeLabel ?? '',
    text: activity.text ?? '',
    mealType: activity.mealType ?? '',
    diningFormat: activity.diningFormat ?? '',
    place: activity.place,
    clockZone: activity.clockZone ?? '',
    includedIn: activity.includedIn,
    options: (activity.options ?? []).map((o) => mealOptionFormFrom(o, source)),
    travelerIds: activity.travelers ?? [],
    booking: bookingFormFor(source, activity.bookingId),
    packages: structuredClone(activity.packages ?? []),
  };
}

// An activity needs a description only when activityHeadline has nothing else to
// name it by.
export function hasActivityName(
  form: Pick<ActivityFormState, 'text' | 'place' | 'mealType'>,
): boolean {
  return (
    activityHeadline({
      text: form.text.trim() || null,
      place: form.place,
      mealType: form.mealType || null,
    }) !== ''
  );
}

// Every Activity must resolve to both a real sort position and a real date
// — startAt, or a Starts date paired with a fuzzy timeLabel. An exact Starts
// always wins over the fuzzy time select when both are given.
// A meal is either decided — its own place, diningFormat, includedIn and
// bookingId — or still choosing between options, never both. These three
// helpers are the only code that moves a meal between the two states, so a
// new decided-only field is added here once.
type DecidedMeal = Pick<Activity, 'place' | 'diningFormat' | 'includedIn' | 'bookingId'>;

export function decideMeal(meal: Activity, decided: DecidedMeal): void {
  meal.options = null;
  meal.place = decided.place;
  meal.diningFormat = decided.diningFormat;
  meal.includedIn = decided.includedIn;
  meal.bookingId = decided.bookingId;
}

export function setMealOptions(meal: Activity, options: MealOption[]): void {
  decideMeal(meal, { place: null, diningFormat: null, includedIn: null, bookingId: null });
  meal.options = options;
}

// A decided meal's own answer as a candidate, for when a second one joins it.
export function optionFromDecided(meal: Activity): MealOption {
  return {
    _id: crypto.randomUUID(),
    diningFormat: meal.diningFormat ?? 'sit-down',
    place: meal.place,
    includedIn: meal.includedIn,
    bookingId: meal.bookingId,
  };
}

export function applyActivityForm(activity: Activity, form: ActivityFormState): string | null {
  const text = form.text.trim();
  if (!hasActivityName(form)) return 'Needs a description.';
  const clock = clockZoneFromForm(form.clockZone);
  if (clock === undefined) return CLOCK_ZONE_ERROR;
  const stated = form.clockZone === (activity.clockZone ?? '') ? undefined : clock;
  const placeBefore = activity.place;
  const startAt =
    form.startsDate && form.startsTime ? `${form.startsDate}T${form.startsTime}` : null;
  activity.text = text || null;
  if (startAt) {
    activity.startAt = startAt;
    activity.durationMinutes = form.durationMinutes;
    activity.timeLabel = null;
    activity.date = null;
  } else if (form.startsDate && form.timeLabel) {
    activity.startAt = null;
    activity.durationMinutes = null;
    activity.date = form.startsDate;
    activity.timeLabel = form.timeLabel;
  } else {
    return 'Needs a start date+time, or a Starts date with a fuzzy time.';
  }
  activity.mealType = form.mealType || null;
  // A non-empty candidate list always wins: options and the Activity's own
  // place/diningFormat/includedIn are mutually exclusive — any candidates
  // present here mean this meal is still genuinely undecided, so the
  // decided single-answer fields get cleared back to null.
  if (form.options.length) {
    setMealOptions(activity, form.options.map(mealOptionFromOptionForm));
  } else {
    decideMeal(activity, {
      place: form.place,
      diningFormat: form.diningFormat || null,
      includedIn: form.includedIn,
      bookingId: bookingIdFromForm(form.booking),
    });
  }
  activity.travelers = form.travelerIds.length ? form.travelerIds : null;
  setPackages(activity, form.packages);
  // A rough time has no clock time to state on another clock.
  const zone = clockAfterChange(activity.clockZone, stated, placeBefore, activity.place);
  setClockZone(activity, activity.startAt ? zone : null);
  return flatRowProblem(activity);
}

// A form's booking clock: its canonical IANA name (canonicalZone, as an AI
// proposal's is stored), null for the place's own ('' in the form), or
// undefined for one the browser doesn't know.
//
// The form states a clock only when it was changed from the stored one;
// otherwise clockAfterChange keeps it, or drops it for a new place, as it
// does for a proposal.
const CLOCK_ZONE_ERROR =
  "The booking's clock isn't a time zone: pick one from the list, or clear it for the place's clock.";
function clockZoneFromForm(value: string): string | null | undefined {
  return value.trim() ? (canonicalZone(value.trim()) ?? undefined) : null;
}

// Who a per-person price covers: the entry's own travelers when it names
// some, else `party` — every trip traveler's id.
function pricedTravelers(
  form: ActivityFormState | StayFormState | TransitFormState,
  party: string[],
): string[] {
  return 'travelerIds' in form && form.travelerIds.length ? form.travelerIds : party;
}

// Every Booking document an applied form writes — paired with apply*Form's
// own bookingId updates, and committed together by commitEntityEdit. An
// undecided meal writes one per booked candidate, never its own (options and
// the decided fields are mutually exclusive, see applyActivityForm).
export function bookingWritesFor(
  form: ActivityFormState | StayFormState | TransitFormState,
  party: string[],
): Booking[] {
  const values =
    'options' in form && form.options.length ? form.options.map((o) => o.booking) : [form.booking];
  const travelerIds = pricedTravelers(form, party);
  return values
    .map((v) => readBookingFormValue(v, travelerIds))
    .filter((b): b is Booking => b !== null);
}

// The one Save step every form host shares (EditDialog, both wizards):
// applies the form matching `kind` onto `entity` in place and returns the
// Booking documents to commit alongside it, so an entity is never saved
// without its booking, or with one read from a different form.
export function applyEntityForm(
  kind: EditKind,
  entity: Entity,
  forms: {
    activity?: ActivityFormState | null;
    stay?: StayFormState | null;
    transit?: TransitFormState | null;
  },
  party: string[],
): { error: string } | { bookings: Booking[] } {
  const form = forms[kind];
  if (!form) return { bookings: [] };
  const error =
    kind === 'activity'
      ? applyActivityForm(entity as Activity, form as ActivityFormState)
      : kind === 'stay'
        ? applyStayForm(entity as Stay, form as StayFormState)
        : applyTransitForm(entity as Transit, form as TransitFormState);
  return error ? { error } : { bookings: bookingWritesFor(form, party) };
}

// Backfills a live Google Places photo onto a specific Place value's own
// `images` — distinct from useHeroImageSelect's entity-level `images` (the
// viewer's own manually-picked hero, which always wins — see firstImage's
// entity-before-place priority). A meal Activity can offer several
// MealOption candidates, each naming a different real-world place, so the
// photo has to land on that one candidate's own Place rather than the
// shared Activity, or backfilling one candidate's photo would silently
// become every other candidate's hero too (see MealRow, which reads
// only the selected candidate's own place.images, never the Activity's).
export function withActivityPlaceImage(
  activity: Activity,
  optionId: string | undefined,
  image: Image,
): Activity {
  if (optionId) {
    return {
      ...activity,
      options: (activity.options ?? []).map((o) =>
        o._id === optionId && o.place ? { ...o, place: { ...o.place, images: [image] } } : o,
      ),
    };
  }
  return activity.place ? { ...activity, place: { ...activity.place, images: [image] } } : activity;
}

// The photo lands on the place the row is at: the lodging's, or where an onboard
// stay boards or leaves.
export function withStayPlaceImage(stay: Stay, image: Image, relation: StayRelation): Stay {
  if (stay.onboard) {
    const end = relation === 'Check out' ? 'leaveAt' : 'boardAt';
    const place = stay.onboard[end];
    return { ...stay, onboard: { ...stay.onboard, [end]: { ...place, images: [image] } } };
  }
  return stay.lodging
    ? { ...stay, lodging: { ...stay.lodging, place: { ...stay.lodging.place, images: [image] } } }
    : stay;
}

// ---------- Stay ----------

// A bare extra-cost line item (a resort fee, a parking fee — anything due
// separately from the room rate) — the same Package shape a richer,
// hand-authored one (e.g. a meal package with benefits/travelers) already
// uses, just with only name+cost ever touched by PackagesField's minimal
// editor. status defaults to 'booked' rather than 'planning': an extra fee a
// document names is a certain, unavoidable charge, not a still-undecided
// add-on.
export function blankPackage(): Package {
  return {
    _id: crypto.randomUUID(),
    name: '',
    status: 'booked',
    cost: null,
    confirmationNumber: null,
    benefits: null,
    travelers: null,
  };
}

// An onboard stay's own fields: what it rides on and where guests get on and off.
export interface OnboardFormState {
  boardingEndsTime: string | null; // 'HH:mm' on the check-in date: when boarding closes
  vessel: string;
  boardAt: Place | null;
  leaveAt: Place | null;
}

export interface StayFormState {
  place: Place | null; // a lodging stay's own place; null on an onboard stay
  onboard: OnboardFormState | null;
  checkInDate: string | null;
  checkInTime: string | null;
  checkOutDate: string | null;
  checkOutTime: string | null;
  clockZone: string; // the booking's own clock (Stay.clockZone); '' for the lodging's
  booking: BookingFormValue;
  roomType: string;
  bedConfiguration: string;
  phone: string;
  email: string;
  website: string;
  packages: Package[];
  portCalls: PortCall[];
}

export function stayFormFrom(stay: Stay, source: BookingSource): StayFormState {
  const room = stayRoom(stay);
  return {
    place: stayRowPlace(stay, 'Staying'),
    onboard: stay.onboard
      ? { ...stay.onboard, boardingEndsTime: stay.onboard.boardingEndsAt?.slice(11, 16) ?? null }
      : null,
    checkInDate: dateOnly(stay.checkInAt),
    checkInTime: stay.checkInAt.slice(11, 16),
    checkOutDate: dateOnly(stay.checkOutAt),
    checkOutTime: stay.checkOutAt.slice(11, 16),
    clockZone: stay.clockZone ?? '',
    booking: bookingFormFor(source, stay.bookingId),
    roomType: room?.roomType ?? '',
    bedConfiguration: room?.bedConfiguration ?? '',
    phone: stay.lodging?.place.phone ?? '',
    email: stay.lodging?.place.email ?? '',
    website: stay.lodging?.place.website ?? '',
    packages: structuredClone(stay.packages ?? []),
    portCalls: structuredClone(stay.portCalls ?? []),
  };
}

// An onboard stay's form as stored: the vessel and both ends need a name, or an
// error to fix.
function onboardEnds(
  form: OnboardFormState,
  checkInDate: string,
): { vessel: string; boardAt: Place; leaveAt: Place; boardingEndsAt?: string } | string {
  const vessel = form.vessel.trim();
  if (!vessel) return 'Name the ship or train.';
  if (!form.boardAt?.label.trim()) return 'Say where guests get on: Check in sits there.';
  if (!form.leaveAt?.label.trim()) return 'Say where guests get off: Check out sits there.';
  const { boardingEndsTime } = form;
  return {
    vessel,
    boardAt: form.boardAt,
    leaveAt: form.leaveAt,
    boardingEndsAt: boardingEndsTime ? `${checkInDate}T${boardingEndsTime}` : undefined,
  };
}

export function applyStayForm(stay: Stay, form: StayFormState): string | null {
  const checkInAt =
    form.checkInDate && form.checkInTime ? `${form.checkInDate}T${form.checkInTime}` : null;
  const checkOutAt =
    form.checkOutDate && form.checkOutTime ? `${form.checkOutDate}T${form.checkOutTime}` : null;
  if (!checkInAt || !checkOutAt) return 'Needs both check-in and check-out times.';
  const clock = clockZoneFromForm(form.clockZone);
  if (clock === undefined) return CLOCK_ZONE_ERROR;
  // The stay's own kind never changes in a form: an onboard stay edits its vessel
  // and its two ends, a lodging its place.
  const ends =
    stay.onboard && form.onboard ? onboardEnds(form.onboard, checkInAt.slice(0, 10)) : null;
  if (typeof ends === 'string') return ends;
  const lodging = stay.onboard
    ? undefined
    : form.place?.label.trim()
      ? { place: form.place }
      : stay.lodging;
  const homeAfter = ends ? ends.boardAt : lodging?.place;
  const zone = clockAfterChange(
    stay.clockZone,
    form.clockZone === (stay.clockZone ?? '') ? undefined : clock,
    stayRowPlace(stay, 'Check in'),
    homeAfter,
  );
  // A port call with no place and no times is an unfinished row, not a stop; one
  // with times but no place would lose them silently, so it's an error. A named
  // one needs a time, inside the stay, or no day would ever show it.
  if (form.portCalls.some((c) => !c.place.label.trim() && (c.arrivesAt || c.departsAt))) {
    return 'A port of call has times but no port — pick the port or clear its times.';
  }
  const portCalls = form.portCalls.filter((call) => call.place.label.trim());
  for (const call of portCalls) {
    if (!call.arrivesAt && !call.departsAt) {
      return `${call.place.label}: give an arrival or departure time.`;
    }
  }
  // The same timing rules every AI proposal is held to.
  const timing = stayTimingProblems({
    checkInAt,
    checkOutAt,
    ...(stay.onboard && ends ? { onboard: { ...stay.onboard, ...ends } } : { lodging }),
    clockZone: zone,
    portCalls,
  });
  if (timing.length) return timing[0];
  stay.checkInAt = checkInAt;
  stay.checkOutAt = checkOutAt;
  setClockZone(stay, zone);
  if (stay.onboard && ends && form.onboard) {
    Object.assign(stay.onboard, ends);
    stay.onboard.roomType = form.roomType.trim() || null;
    stay.onboard.bedConfiguration = form.bedConfiguration.trim() || undefined;
  }
  const label = form.place?.label.trim();
  if (!stay.onboard && label && form.place) {
    stay.lodging = { ...stay.lodging, place: { ...form.place, label } };
  }
  if (!stay.onboard && stay.lodging) {
    stay.lodging.roomType = form.roomType.trim() || null;
    stay.lodging.bedConfiguration = form.bedConfiguration.trim() || undefined;
    stay.lodging.place = {
      ...stay.lodging.place,
      phone: form.phone.trim() || undefined,
      email: form.email.trim() || undefined,
      website: form.website.trim() || undefined,
    };
  }
  stay.bookingId = bookingIdFromForm(form.booking);
  stay.packages = packagesFromForm(form.packages);
  // Most stays have no port calls, so the key is left off rather than stored empty.
  if (portCalls.length) stay.portCalls = portCalls;
  else delete stay.portCalls;
  return null;
}

// A form's package rows as stored: unnamed rows dropped, a due date never
// picked read as paid, a fee charged once without a `per` at all, and no
// list at all when none are left.
// A package with no cost keeps no `per` or `payable` — they describe a charge.
export function packagesFromForm(rows: Package[]): Package[] | null {
  const packages = rows
    .filter((p) => p.name.trim())
    .map(({ per, ...rest }) =>
      withPayable(
        { ...rest, ...(per && rest.cost ? { per } : {}) },
        rest.cost ? rest.payable : undefined,
      ),
    );
  return packages.length ? packages : null;
}

// ---------- Transit ----------

export interface TransitFormState {
  from: Place;
  to: Place;
  departsDate: string | null;
  departsTime: string | null;
  arrivesDate: string | null;
  arrivesTime: string | null;
  routeId: string | null;
  routeVariant: string | null;
  showEndpointsOnMap: boolean;
  showWaypointWeather: boolean;
  showWaypointElevation: boolean;
  showViaWeather: boolean;
  showViaElevation: boolean;
  carrier: string;
  flightNumber: string;
  operatedBy: string;
  aircraft: string;
  travelerIds: string[]; // empty = whole party
  seats: SeatAssignment[];
  booking: BookingFormValue;
  packages: Package[];
}

// A Transit's optional carrier/flight text fields — one list for the form's
// Save, a document import's draft, and its merge into an existing Transit.
export const TRANSIT_DETAIL_KEYS = ['carrier', 'flightNumber', 'operatedBy', 'aircraft'] as const;
type TransitDetailKey = (typeof TRANSIT_DETAIL_KEYS)[number];

// Whether a traveler is on a Transit whose picked travelers are `travelerIds`
// — an empty pick means the whole party.
export function isOnBoard(travelerIds: string[], travelerId: string): boolean {
  return !travelerIds.length || travelerIds.includes(travelerId);
}

// A routed drive's opt-ins, each gone with its route.
export const ROUTED_OPT_INS = [
  'showEndpointsOnMap',
  'showWaypointWeather',
  'showWaypointElevation',
  'showViaWeather',
  'showViaElevation',
] as const;

export function transitFormFrom(transit: Transit, source: BookingSource): TransitFormState {
  return {
    from: transit.from,
    to: transit.to,
    departsDate: dateOnly(transit.departsAt),
    departsTime: transit.departsAt.slice(11, 16),
    arrivesDate: transit.arrivesAt ? dateOnly(transit.arrivesAt) : null,
    arrivesTime: transit.arrivesAt ? transit.arrivesAt.slice(11, 16) : null,
    routeId: transit.routeId,
    routeVariant: transit.routeVariant,
    showEndpointsOnMap: Boolean(transit.showEndpointsOnMap),
    showWaypointWeather: Boolean(transit.showWaypointWeather),
    showWaypointElevation: Boolean(transit.showWaypointElevation),
    showViaWeather: Boolean(transit.showViaWeather),
    showViaElevation: Boolean(transit.showViaElevation),
    carrier: transit.carrier ?? '',
    flightNumber: transit.flightNumber ?? '',
    operatedBy: transit.operatedBy ?? '',
    aircraft: transit.aircraft ?? '',
    travelerIds: transit.travelers ?? [],
    seats: structuredClone(transit.seats ?? []),
    booking: bookingFormFor(source, transit.bookingId),
    packages: structuredClone(transit.packages ?? []),
  };
}

// A routed Transit's Arrives is never authored — it's walked live from
// Departs plus the selected route variant's own drive times, so the field
// simply stays null in the data rather than carrying a guess nothing ever
// reads. Only a Transit with no route picked still needs a real one.
export function applyTransitForm(transit: Transit, form: TransitFormState): string | null {
  const departsAt =
    form.departsDate && form.departsTime ? `${form.departsDate}T${form.departsTime}` : null;
  const arrivesAt = form.routeId
    ? null
    : form.arrivesDate && form.arrivesTime
      ? `${form.arrivesDate}T${form.arrivesTime}`
      : null;
  if (!departsAt || (!form.routeId && !arrivesAt))
    return 'Needs both a departure and arrival time.';
  const from = form.from.label.trim() ? form.from : transit.from;
  const to = form.to.label.trim() ? form.to : transit.to;
  // The same arrival rule every AI proposal is held to.
  const arrival = arrivalProblem({ departsAt, arrivesAt, from, to }, PICK_FOR_ZONES);
  if (arrival) return arrival;
  transit.departsAt = departsAt;
  transit.arrivesAt = arrivesAt;
  transit.from = from;
  transit.to = to;
  transit.routeId = form.routeId;
  transit.routeVariant = form.routeId ? form.routeVariant : null;
  // Only meaningful for a routed drive — dropped rather than stored false, so the data
  // only ever carries the opt-in.
  for (const key of ROUTED_OPT_INS) {
    if (form.routeId && form[key]) transit[key] = true;
    else delete transit[key];
  }
  for (const key of TRANSIT_DETAIL_KEYS) setOptionalText(transit, key, form[key]);
  transit.travelers = form.travelerIds.length ? form.travelerIds : null;
  // A seat for a traveler since unchecked stays in the form (re-checking them
  // brings it back) but isn't saved — they're no longer on board.
  const seats = form.seats.filter(
    (s) => s.seat.trim() && isOnBoard(form.travelerIds, s.travelerId),
  );
  if (seats.length) transit.seats = seats.map((s) => ({ ...s, seat: s.seat.trim() }));
  else delete transit.seats;
  transit.bookingId = bookingIdFromForm(form.booking);
  setPackages(transit, form.packages);
  return flatRowProblem(transit);
}

// A Transit's or Activity's packages are optional — dropped rather than
// stored as null, so an entry without any doesn't grow an empty field.
function setPackages(entity: Transit | Activity, rows: Package[]): void {
  // A nightly rate only means something on a Stay, so it's never kept here.
  const packages = packagesFromForm(rows)?.map(({ per: _per, ...pkg }) => pkg) ?? null;
  if (packages) entity.packages = packages;
  else delete entity.packages;
}

// An optional text field is dropped rather than stored as '' — the data only
// ever carries a value someone actually entered.
function setOptionalText(transit: Transit, key: TransitDetailKey, value: string): void {
  const trimmed = value.trim();
  if (trimmed) transit[key] = trimmed;
  else delete transit[key];
}

// Shared by TransitEditForm and the wizard's own TransitRouteStep — a
// route-picker <TextField select> always wants "None" first, then every
// route alphabetized by its own display label.
export function routeSelectOptions(routes: Route[]): { value: string; label: string }[] {
  const options = routes.map((r) => ({ value: r._id, label: routeTitle(r) }));
  options.sort((a, b) => a.label.localeCompare(b.label));
  return [{ value: '', label: 'None' }, ...options];
}

export function routeVariantOptions(route: Route | null): { value: string; label: string }[] {
  return route
    ? route.variants.map((v) => ({ value: v.id, label: v.label }))
    : [{ value: '', label: '—' }];
}

// Shared closed-vocabulary <TextField select> option lists — used by both
// the flat ActivityEditForm and the wizard's own step components, so they
// can't silently drift apart. Ordered chronologically through the day
// (All day leads the real time-of-day slots since it isn't a point within
// one) — TIME_LABEL_ANCHORS in tripModel.ts must carry a matching anchor
// time for every value here besides None, or validateActivityTiming rejects
// it at load time.
export const TIME_LABEL_OPTIONS: { value: TimeLabel | ''; label: string }[] = [
  { value: '', label: 'None' },
  { value: 'All day', label: 'All day' },
  { value: 'Sunrise', label: 'Sunrise' },
  { value: 'Morning', label: 'Morning' },
  { value: 'Midday', label: 'Midday' },
  { value: 'Afternoon', label: 'Afternoon' },
  { value: 'Sunset', label: 'Sunset' },
  { value: 'Evening', label: 'Evening' },
  { value: 'Night', label: 'Night' },
  { value: 'Midnight', label: 'Midnight' },
];

export const DINING_FORMAT_OPTIONS: { value: DiningFormat | ''; label: string }[] = [
  { value: '', label: 'None' },
  { value: 'included', label: 'Included with the stay' },
  { value: 'package', label: 'Covered by package' },
  { value: 'included-with-activity', label: 'Included with another activity' },
  { value: 'included-with-transit', label: 'Included with travel' },
  { value: 'sit-down', label: 'Sit-down' },
  { value: 'grab-and-go', label: 'Grab-and-go' },
  { value: 'drivethru', label: 'Drive-thru' },
  { value: 'self-catered', label: 'Self-catered' },
];

// The real meal types, with no "none" entry — each caller prepends its own
// contextually-appropriate empty-value label (ActivityEditForm's "not a
// meal at all" reads differently from the wizard meal flow's "not sure
// which meal yet"), so that difference can't be flattened away by sharing
// a single option list wholesale.
export const MEAL_TYPE_VALUES: { value: MealType; label: string }[] = [
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'dinner', label: 'Dinner' },
  { value: 'snack', label: 'Snack' },
];

// A sensible Time default once a meal type is picked — Snack gets none,
// since it's the one type without a natural single part of the day (a snack
// could land anywhere). Only ever applied when nothing's been chosen yet
// (see MealWhatStep) — never overwrites a Time already set.
export const MEAL_TYPE_DEFAULT_TIME_LABEL: Partial<Record<MealType, TimeLabel>> = {
  breakfast: 'Morning',
  lunch: 'Midday',
  dinner: 'Evening',
};

export function applyMealTypeChange(
  form: ActivityFormState,
  mealType: MealType | '',
): ActivityFormState {
  const defaultTimeLabel = mealType ? MEAL_TYPE_DEFAULT_TIME_LABEL[mealType] : undefined;
  const timeLabel =
    defaultTimeLabel && !form.timeLabel && !form.startsTime ? defaultTimeLabel : form.timeLabel;
  return { ...form, mealType, timeLabel };
}

// ---------- Route ----------

export function nextRouteId(routes: Route[]): string {
  let n = routes.length + 1;
  while (routes.some((r) => r._id === `route_new_${n}`)) n += 1;
  return `route_new_${n}`;
}

export const newVariantId = (): string => crypto.randomUUID();

// A new route's first variant is its direct one; any variant added after
// that can't be (directVariantProblem allows exactly one), so it starts scenic.
export function blankRouteVariant(existing: RouteVariant[] = []): RouteVariant {
  const tone = hasDirectVariant(existing) ? 'scenic' : DEFAULT_ROUTE_TONE;
  return { id: newVariantId(), tone, label: '', places: [], finalTravel: { minutes: 0 } };
}

// Mirrors docs/js/edit.js's own applyRouteEdit validation: every place entry
// needs a real place, a non-negative calculated travel time and (when set) a
// non-negative stop duration; every variant needs a label and a non-negative
// final travel time; and a route needs at least one
// variant — a Transit pointing at this route always needs a real one to
// select.
export function applyRouteForm(route: Route, form: Route): string | null {
  const fromLabel = form.from.label.trim();
  const toLabel = form.to.label.trim();
  if (!fromLabel || !toLabel) return 'Needs both a From and To label.';
  if (!form.variants.length) return 'Needs at least one variant.';
  const directProblem = directVariantProblem(form) ?? variantIdProblem(form);
  if (directProblem) return directProblem;
  for (const variant of form.variants) {
    if (!variant.label.trim()) return 'Every variant needs a label.';
    for (const place of variant.places) {
      if (!place.place?.label) return 'Every place entry needs a place name.';
      if (!place.place?.id) return 'Every place entry needs a Google Place ID.';
      if (!isNonNegativeNumber(place.travel?.minutes)) {
        return 'Every place entry needs a travel time of zero or more minutes.';
      }
      if (place.durationMinutes !== undefined && !isNonNegativeNumber(place.durationMinutes)) {
        return 'A stop duration must be zero or more minutes.';
      }
    }
    if (!isNonNegativeNumber(variant.finalTravel?.minutes)) {
      return 'Every variant needs a final travel time of zero or more minutes.';
    }
  }
  // Without a place id at both ends its drive times can't be looked up, and its totals
  // would be wrong.
  if (!form.from.id || !form.to.id) {
    return "Drive times can't be worked out until this route's start and end are places Google knows. Set them with Edit start and end first.";
  }
  route.from = { ...form.from, label: fromLabel };
  route.to = { ...form.to, label: toLabel };
  route.variants = form.variants;
  return null;
}

// Saving a route. A drive follows one of a route's variants by id, so a route saved with
// a variant removed leaves each drive that followed it on the route's direct variant,
// with its pointer cleared, and no Transit is ever left naming a variant its route
// doesn't have. Every way of saving a route (the planner, the
// assistant) goes through here.
export function applyRouteSave(data: TripData, route: Route): TripData {
  const ids = new Set(route.variants.map((v) => v.id));
  const dangling = (t: Transit) =>
    t.routeId === route._id && !!t.routeVariant && !ids.has(t.routeVariant);
  return {
    ...data,
    routes: upsertById(data.routes, route),
    transits: data.transits.some(dangling)
      ? data.transits.map((t) => (dangling(t) ? { ...t, routeVariant: null } : t))
      : data.transits,
  };
}

// Why a route can't be deleted: a routed drive takes its arrival time from its route,
// so deleting one still in use would leave that drive with none. Null when no drive
// follows it.
export function routeDeletionProblem(data: Pick<TripData, 'transits'>, id: string): string | null {
  const drives = data.transits.filter((t) => t.routeId === id);
  if (!drives.length) return null;
  const names = drives
    .map((t) => `${transitRouteLabel(t)} (${formatDateLabel(dateOnly(t.departsAt))})`)
    .join(', ');
  return `This route is used by ${names}. Give each of those drives another route, or no route and an arrival time, and save it, or delete the drive first.`;
}

// Deleting a route. Every way of deleting one goes through here.
export function applyRouteDelete<T extends Pick<TripData, 'routes' | 'transits'>>(
  data: T,
  id: string,
): { data: T } | { error: string } {
  const error = routeDeletionProblem(data, id);
  if (error) return { error };
  return { data: { ...data, routes: data.routes.filter((r) => r._id !== id) } };
}

// ---------- Scenario (the day list's own "Manage scenarios" dialog) ----------
//
// Scenario, like Route, isn't a day-list line item scoped to one entity id —
// it's reference data an Activity/Transit points at via scenarioId, and
// several scenarios can share a requiresScenarioId chain
// that spans days. So this mirrors applyRouteForm's shape (the
// form state is a working clone of the Scenario itself) rather than the
// per-field FormState shape Activity/Stay/Transit use.

// `date` seeds a brand-new scenario's own placement hint (Scenario.date) so
// it shows up on the day it was added from even before it has any
// Activity/Transit of its own — left unset for ScenariosDialog's own "Add
// scenario" flow, which isn't scoped to any one day.
export function blankScenario(legId: string, date?: string): Scenario {
  return {
    _id: crypto.randomUUID(),
    legId,
    tone: 'ideal',
    label: '',
    icon: 'help_outline',
    date,
    images: [],
  };
}

export function scenarioFormFrom(scenario: Scenario): Scenario {
  return structuredClone(scenario);
}

// A requiresScenarioId/parentScenarioId pointing at a scenario that's since
// been deleted would silently break that scenario's own tab gating (see
// scenarioGroups.ts), so both get scrubbed of any id no longer present in
// allScenarios — same fail-closed spirit as a Route's required non-negative
// durations, just applied to id references instead of numbers.
export function applyScenarioForm(
  scenario: Scenario,
  form: Scenario,
  allScenarios: Scenario[],
): string | null {
  const label = form.label.trim();
  if (!label) return 'Needs a label.';
  if (!form.legId) return 'Needs a leg.';
  const validIds = new Set(allScenarios.map((s) => s._id));
  validIds.delete(scenario._id);
  scenario.legId = form.legId;
  scenario.tone = form.tone;
  scenario.label = label;
  scenario.icon = form.icon || 'help_outline';
  scenario.title = form.title?.trim() || undefined;
  const requires = (form.requiresScenarioId ?? []).filter((id) => validIds.has(id));
  scenario.requiresScenarioId = requires.length ? requires : undefined;
  scenario.parentScenarioId =
    form.parentScenarioId && validIds.has(form.parentScenarioId)
      ? form.parentScenarioId
      : undefined;
  return null;
}

// dayLayout.ts's layoutDay only ever builds a track for a scenario
// still present in the trip's scenarios — and day.rows is built from everything *without* a
// scenarioId. So a Stay/Activity/Transit left pointing at a deleted scenario
// doesn't fall back into the day's plain sequence, it silently stops
// rendering anywhere. Deleting a scenario therefore has to clear that
// scenarioId back to null on every Stay/Activity/Transit that carried it
// (same fail-closed spirit applyScenarioForm already applies to
// requires/parentScenarioId above), not just remove the scenario itself.
export function applyScenarioDeletion<
  T extends { scenarios: Scenario[]; stays: Stay[]; activities: Activity[]; transits: Transit[] },
>(data: T, scenarioId: string): T {
  return {
    ...data,
    scenarios: data.scenarios
      .filter((s) => s._id !== scenarioId)
      .map((s) => {
        const requires = (s.requiresScenarioId ?? []).filter((id) => id !== scenarioId);
        const parentScenarioId = s.parentScenarioId === scenarioId ? undefined : s.parentScenarioId;
        if (
          requires.length === (s.requiresScenarioId ?? []).length &&
          parentScenarioId === s.parentScenarioId
        ) {
          return s;
        }
        return {
          ...s,
          requiresScenarioId: requires.length ? requires : undefined,
          parentScenarioId,
        };
      }),
    stays: data.stays.map((s) => (s.scenarioId === scenarioId ? { ...s, scenarioId: null } : s)),
    activities: data.activities.map((a) =>
      a.scenarioId === scenarioId ? { ...a, scenarioId: null } : a,
    ),
    transits: data.transits.map((t) =>
      t.scenarioId === scenarioId ? { ...t, scenarioId: null } : t,
    ),
  };
}

// ---------- Trip (the trips list's own Add/Edit trip dialog) ----------
//
// Trip carries no startDate/endDate of its own — tripModel.ts's
// tripDateRange computes the trip's span from its own Legs instead, so
// there's nothing date-related for this form to own. applyTripForm covers
// both create and edit: pass the existing Trip as `base` to update it in
// place (preserving its _id/travelers/images), or null to build a fresh one.

export interface TripFormState {
  name: string;
  slug: string;
  summary: string;
  pets: boolean;
}

export function blankTripForm(): TripFormState {
  return { name: '', slug: '', summary: '', pets: false };
}

export function tripFormFrom(trip: Trip, slug: string): TripFormState {
  return { name: trip.name, slug, summary: trip.summary ?? '', pets: trip.pets ?? false };
}

export function applyTripForm(
  base: Trip | null,
  form: TripFormState,
  existingSlugs: string[],
): { slug: string; trip: Trip } | string {
  const name = form.name.trim();
  if (!name) return 'Needs a name.';
  const slug = form.slug.trim();
  if (!slug) return 'Needs a slug.';
  if (existingSlugs.includes(slug)) return 'That slug is already used by another trip.';
  const { pets: _pets, ...kept } = base ?? ({} as Partial<Trip>);
  const trip: Trip = {
    travelers: [],
    images: [],
    ...kept,
    _id: base?._id ?? crypto.randomUUID(),
    name,
    summary: form.summary.trim() || null,
  };
  if (form.pets) trip.pets = true;
  return { slug, trip };
}

// ---------- Leg (Overview's own "Add leg" dialog) ----------
//
// A brand-new trip starts with zero Legs, and buildTripView only produces a
// Day for dates that fall inside one (see buildDay in tripModel.ts) — so
// until a first Leg exists, there's nothing for the day list's own "Add to
// this day" button to attach to, and no computed trip date range either
// (tripModel.ts's tripDateRange). Mirrors applyTripForm's shape: builds and
// returns a finished Leg rather than mutating one in place, since Add leg
// (like Add trip) only ever creates, never edits an existing Leg.
//
// No startDate/endDate here either — a Leg's own span is computed
// from whatever Stay/Transit/Activity ends up pointing at it (tripModel.ts's
// legDateRange), so a freshly created Leg simply has no span (and shows up
// with none) until its first entity is added.

export interface LegFormState {
  name: string;
  skeletonAuthority: Leg['skeletonAuthority'];
}

export function blankLegForm(): LegFormState {
  return { name: '', skeletonAuthority: 'self' };
}

export function applyLegForm(form: LegFormState, tripId: string): { leg: Leg } | string {
  const name = form.name.trim();
  if (!name) return 'Needs a name.';
  const leg: Leg = {
    _id: crypto.randomUUID(),
    tripId,
    name,
    skeletonAuthority: form.skeletonAuthority,
    bookingId: null,
    images: [],
  };
  return { leg };
}

// ---------- Add/edit wizard (the day list's guided "Add to this day" flow,
// plus the same step-by-step treatment for editing an existing Activity/
// Stay/Transit) ----------
//
// The wizard's first question ("what are you adding?") answers onto a
// WizardCategory rather than straight onto an EditKind, because Activity
// splits into two materially different follow-ups (a plain Activity vs. a
// meal, which additionally needs the decided/still-deciding branch) and
// Scenario — which never went through EditKind at all, see blankScenario
// above — joins as a fifth choice. Editing an existing entity skips that
// first question (its EditKind is already fixed), but an existing Activity
// still gets the smaller "is this a meal?" branch, so it can move between
// the two without leaving the wizard.

// A superset of EditKind (not an independent enum that happens to share
// spellings) so that treating a fixed EditKind as its own WizardCategory —
// see EditEventWizard's initial `category` state — is checked structurally
// rather than relying on the two literal unions staying in sync by hand.
export type WizardCategory = EditKind | 'meal' | 'scenario';

export type MealDecision = 'decided' | 'undecided';

// Key order doubles as the CategoryStep's display order — ranked by how
// often each kind actually shows up in this trip's data (94 activities, 79
// meals, 25 scenarios, 22 transits, 10 stays), except the three "somewhere
// to ___" choices (do/eat/sleep) are kept together as one family rather than
// splitting "sleep" out to the literal bottom of that ranking. `icon` is a
// materialIcon.ts registry name, rendered to the left of each card's label.
export const WIZARD_CATEGORY_META: Record<
  WizardCategory,
  { label: string; helper: string; icon: string }
> = {
  activity: {
    label: 'Something to do',
    helper: 'A hike, tour, museum, or anything else that happens at a place and a time.',
    icon: 'hiking',
  },
  meal: {
    label: 'Somewhere to eat',
    helper: 'Breakfast, lunch, dinner, or a snack — even if the place is still up in the air.',
    icon: 'restaurant',
  },
  stay: {
    label: 'Somewhere to sleep',
    helper: 'A hotel, lodge, cabin, or campsite — anywhere you check in and check out of.',
    icon: 'hotel',
  },
  scenario: {
    label: 'A backup plan',
    helper:
      "Two versions of a day, for when weather (or anything else) changes your plans — an 'ideal' one and the 'alternate' it falls back to.",
    icon: 'alt_route',
  },
  transit: {
    label: 'Getting somewhere',
    helper: 'A drive, flight, ferry, or any other leg that moves from one place to another.',
    icon: 'commute',
  },
};

// A brand-new Activity (blankActivity's own mealType: null / options: null)
// reads back as 'activity' here, matching the wizard's own "Something to
// do" default.
export function categoryForActivity(
  form: Pick<ActivityFormState, 'mealType' | 'options'>,
): WizardCategory {
  return form.mealType !== '' || form.options.length > 0 ? 'meal' : 'activity';
}

export function mealDecisionForActivity(form: Pick<ActivityFormState, 'options'>): MealDecision {
  return form.options.length > 0 ? 'undecided' : 'decided';
}

export type WizardStepId =
  | 'category'
  | 'mealBranch'
  | 'stayDetails'
  | 'stayWhen'
  | 'transitWhere'
  | 'transitRoute'
  | 'transitWhen'
  | 'activityWhereWhen'
  | 'details'
  | 'mealWhat'
  | 'mealDecision'
  | 'mealWhereWhen'
  | 'mealDuplicate'
  | 'booking'
  | 'scenarioDetails'
  | 'review';

export const WIZARD_STEP_LABEL: Record<WizardStepId, string> = {
  category: 'What are you adding?',
  mealBranch: 'Is this a meal?',
  stayDetails: "Where you're staying",
  stayWhen: 'Check-in / check-out',
  transitWhere: 'From / to',
  transitRoute: 'Route',
  transitWhen: 'Departs / arrives',
  activityWhereWhen: 'Where & When',
  details: 'Details',
  mealWhat: 'What meal?',
  mealDecision: 'Do you know where yet?',
  mealWhereWhen: 'Where & When',
  mealDuplicate: 'Already planned?',
  booking: 'Booking',
  scenarioDetails: 'Scenario details',
  review: 'Review',
};

// Only steps worth a nudge get an entry — most fields (Route variant, ...) are self-explanatory enough not to need one.
export const WIZARD_STEP_TIP: Partial<Record<WizardStepId, string>> = {
  category: 'Pick whichever comes closest — the next questions adjust to match.',
  mealBranch: "Meals get an extra step for whether you've picked a restaurant yet.",
  stayDetails: 'Just a name for now — the exact address comes later if you need it.',
  transitWhere: "Plain place names are fine; you don't need a full address.",
  transitRoute:
    "Picking a route with known stages fills in travel time automatically and surfaces this leg's stops on the day. Leave it as None for a simple point-to-point trip.",
  activityWhereWhen:
    "Leave Place blank if there's no specific real-world location — you can still say when it happens.",
  mealDecision:
    "Still choosing between a few restaurants? Say so — you can list every candidate next. Switching back and forth keeps whatever you've already entered.",
  mealWhereWhen:
    "Add every candidate still in the running, or the one place you've settled on — whichever this meal's still deciding between.",
  mealDuplicate:
    'Merging keeps every candidate as one switchable set of choices instead of two entries that look like they overlap.',
  details:
    "Everything here is optional. Description defaults to the place's name if left blank. Add booking or reservation details only once there's an actual confirmation — attendees only show up once there is, since that's usually what limits who's on it.",
  booking: "Only fill this in once there's an actual reservation or confirmation number.",
  scenarioDetails:
    "Ideal is the plan you're hoping for; Alternate is what this day falls back to if it doesn't pan out.",
};

// `lead` is either the category question (a brand-new entity, kind
// undecided) or the smaller meal-branch question (editing an existing
// Activity, kind already fixed) — the two are mutually exclusive, and
// editing a Stay/Transit gets no lead step at all, since there's nothing
// left to ask before its own details.
// "This meal is being folded into an existing Activity as one more candidate,
// rather than saved as an Activity of its own." Both halves are needed: a
// duplicate has to have been found *and* the viewer has to have left the
// merge toggle on. `mergeIntoDuplicate` is null until the viewer actually
// reaches/answers the 'mealDuplicate' step — which sits *after*
// 'mealWhereWhen' in wizardStepsForCategory, since duplicate detection needs
// that step's own date/time — so treating null as "not merging yet" (rather
// than defaulting it true) keeps mealWhereWhen showing the real candidate
// list the viewer asked for instead of silently collapsing to single-place
// mode before they've ever seen the duplicate prompt. See
// resolvedMergeIntoDuplicate below for the separate `?? true` default used
// once the viewer has actually seen (or skipped past) that step. Exported so
// the wizards, the step renderer, and wizardStepCanProceed all derive it the
// same way instead of each carrying their own precomputed copy.
export function isMergingIntoDuplicate(opts: {
  duplicateMealActivity?: Activity | null;
  mergeIntoDuplicate?: boolean | null;
}): boolean {
  return Boolean(opts.duplicateMealActivity && opts.mergeIntoDuplicate);
}

// The same `?? true` "default to merging until the viewer says otherwise"
// fallback MealDuplicateStep displays, factored out once so the wizards'
// own save handlers and renderWizardStep's step body all derive it the same
// way rather than each repeating `mergeIntoDuplicate ?? true` with its own
// copy of this comment. Never used for the gating in isMergingIntoDuplicate
// above, which must keep treating null as "not merging yet" so mealWhereWhen
// doesn't collapse to single-place mode before the viewer has seen the step.
export function resolvedMergeIntoDuplicate(
  mergeIntoDuplicate: boolean | null | undefined,
): boolean {
  return mergeIntoDuplicate ?? true;
}

// Both wizards' save handlers reach this same conclusion — a meal being
// merged into a duplicate skips creating/updating its own Activity and folds
// into the duplicate instead — so it's factored out once rather than each
// handler repeating the three-way check. Returns the duplicate to merge into
// (or null if this save isn't a merge), so callers get the narrowed,
// non-null Activity for free instead of re-checking duplicateMealActivity.
export function mealMergeTarget(
  category: WizardCategory,
  duplicateMealActivity: Activity | null | undefined,
  mergeIntoDuplicate: boolean | null | undefined,
): Activity | null {
  if (category !== 'meal' || !duplicateMealActivity) return null;
  return resolvedMergeIntoDuplicate(mergeIntoDuplicate) ? duplicateMealActivity : null;
}

export function wizardStepsForCategory(
  category: WizardCategory,
  opts: {
    lead: 'category' | 'mealBranch' | null;
    // Both wizards compute this the same way (findDuplicateMealActivity) and
    // pass it through here — omitted (undefined) reads the same as "no
    // duplicate found".
    duplicateMealActivity?: Activity | null;
  },
): WizardStepId[] {
  const lead: WizardStepId[] = opts.lead ? [opts.lead] : [];
  switch (category) {
    case 'stay':
      return [...lead, 'stayDetails', 'stayWhen', 'booking', 'review'];
    case 'transit':
      return [...lead, 'transitWhere', 'transitRoute', 'transitWhen', 'booking', 'review'];
    case 'activity':
      return [...lead, 'activityWhereWhen', 'details', 'review'];
    case 'meal': {
      // mealType/Start date/time all live inside mealWhereWhen now, so a
      // duplicate can only be detected once that step's been filled in —
      // it surfaces right after, rather than before, for exactly that
      // reason (findDuplicateMealActivity needs the values that step
      // collects).
      const duplicateStep: WizardStepId[] = opts.duplicateMealActivity ? ['mealDuplicate'] : [];
      return [
        ...lead,
        'mealWhat',
        'mealDecision',
        'mealWhereWhen',
        ...duplicateStep,
        'details',
        'review',
      ];
    }
    case 'scenario':
      return [...lead, 'scenarioDetails', 'review'];
  }
}

// Gates a step's Next button — mirrors only the hard requirements each
// applyXyzForm above already enforces at save time (a real start, a real
// check-in/out, ...), so nothing here can block Save from ever being
// reachable. Every other step (Place, Booking, the meal candidates, ...) is
// genuinely optional and always returns true.
export function wizardStepCanProceed(
  stepId: WizardStepId,
  forms: {
    activityForm?: ActivityFormState;
    stayForm?: StayFormState;
    transitForm?: TransitFormState;
    scenarioForm?: Scenario;
    // 'details' hides its description subsection while merging into a
    // duplicate meal (see renderWizardStep's 'details' case), so it mustn't
    // require one either. Passed as the same two raw inputs the renderer
    // gets, rather than a precomputed flag, so the rule lives only in
    // isMergingIntoDuplicate.
    duplicateMealActivity?: Activity | null;
    mergeIntoDuplicate?: boolean | null;
  },
): boolean {
  switch (stepId) {
    case 'stayWhen': {
      const f = forms.stayForm;
      return Boolean(f && f.checkInDate && f.checkInTime && f.checkOutDate && f.checkOutTime);
    }
    case 'transitWhen': {
      const f = forms.transitForm;
      return Boolean(
        f && f.departsDate && f.departsTime && (f.routeId || (f.arrivesDate && f.arrivesTime)),
      );
    }
    case 'details':
      if (isMergingIntoDuplicate(forms)) return true;
      return Boolean(forms.activityForm && hasActivityName(forms.activityForm));
    case 'activityWhereWhen':
    case 'mealWhereWhen': {
      const f = forms.activityForm;
      return Boolean(f && f.startsDate && (f.startsTime || f.timeLabel));
    }
    case 'scenarioDetails':
      return Boolean(forms.scenarioForm && forms.scenarioForm.label.trim() !== '');
    default:
      return true;
  }
}
