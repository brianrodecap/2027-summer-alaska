// Loads a trip's raw entity collections (public/data/<slug>/*.json — see
// docs/data-model.html for the schema) and derives the one thing the model
// deliberately never stores: "what's happening on a given date." Nothing here
// is content — the itinerary itself lives entirely in the JSON.
//
// All dates/timestamps are stored and passed as plain ISO strings ('YYYY-MM-DD'
// / 'YYYY-MM-DDTHH:MM'): each place's own wall clock, never parsed into
// local-timezone Date objects. Ordering across places reads each one on its
// place's zone (orderInstant), never the reader's. This is a hard boundary:
// nothing in this file should ever construct a `Date`/`dayjs` object and hand it
// to a caller, or accept one as an input — picker components convert to/from
// plain strings at their own edge instead.

import {
  bookingById,
  bookingIdsInLeg,
  bookingOf,
  payableDueBy,
  payableLines,
  sumMoney,
} from './bookings';
import { isDateTime } from './dateTime';
import type { EditKind, Entity } from './editForms';
import { firstImage, MEAL_TYPE_LABEL, uniqueById } from './formatting';
import { allPackages, packageHolders } from './packages';
import { parseRoadPoint } from './roadPoint';
import { isReverseDrive, reverseVariant } from './routeReverse';
import { isOnboard, stayName, stayRowPlace } from './stayPlaces';
import type {
  Activity,
  ActivityRow,
  Booking,
  BookingProgress,
  BookingStatus,
  BoxRow,
  BudgetBucket,
  BudgetDayGroup,
  BudgetLegGroup,
  BudgetLine,
  BudgetLineItem,
  BudgetRow,
  BudgetTotals,
  BudgetTravelerGroup,
  BudgetView,
  DateRange,
  Day,
  DayFrame,
  DayRow,
  EnrichedActivity,
  EnrichedMealOption,
  EnrichedStay,
  EnrichedTransit,
  Leg,
  LegSummary,
  LiveRouteOverrides,
  MealOption,
  Money,
  Note,
  Package,
  Payable,
  Place,
  PortCall,
  Pricing,
  Ref,
  RefEntityKind,
  ResolvedPlace,
  ResolvedRouteInfo,
  ResolvedRouteVariant,
  Route,
  RoutePlaceEntry,
  RouteStage,
  RouteVariant,
  Scenario,
  ScenarioTrack,
  SharesBooking,
  Stay,
  StayRelation,
  StayRow,
  Transit,
  TransitRow,
  Traveler,
  TravelMode,
  Trip,
  TripData,
  TripsIndexEntry,
  TripView,
} from './types';

// The files in a trip's own directory (public/data/<slug>/), in the order
// loadTripData reads them; routes.json is shared across trips, beside them.
export const TRIP_FILES = [
  'trip',
  'legs',
  'stays',
  'transits',
  'activities',
  'bookings',
  'scenarios',
  'notes',
  'travelModeOverrides',
  'dayTitles',
] as const;

export async function loadTripData(slug: string): Promise<TripData> {
  const base = `${import.meta.env.BASE_URL}data/${slug}/`;
  const [
    [
      trip,
      legs,
      stays,
      transits,
      activities,
      bookings,
      scenarios,
      notes,
      travelModeOverrides,
      dayTitles,
    ],
    routes,
  ] = await Promise.all([
    Promise.all(TRIP_FILES.map((f) => fetch(`${base}${f}.json`).then((r) => r.json()))),
    fetch(`${import.meta.env.BASE_URL}data/routes.json`).then((r) => r.json()),
  ]);
  return {
    trip,
    legs,
    stays,
    transits,
    activities,
    bookings,
    scenarios,
    notes,
    travelModeOverrides,
    dayTitles,
    routes,
  };
}

// public/data/trips.json lists only trip slugs (the folder names under
// public/data/); everything displayed about a trip — name, dates — is read
// from that trip's own trip.json (plus legs.json, for its computed date
// range), never duplicated into the index. stays/transits/activities/bookings
// are fetched too, purely so the trips list can show each trip's computed
// booking status (tripBookingProgress) without a full loadTripData.
export async function loadTripsIndex(): Promise<TripsIndexEntry[]> {
  const manifest: { slug: string }[] = await fetch(
    `${import.meta.env.BASE_URL}data/trips.json`,
  ).then((r) => r.json());
  const routes = fetch(`${import.meta.env.BASE_URL}data/routes.json`).then((r) => r.json());
  return Promise.all(
    manifest.map(async ({ slug }) => {
      const base = `${import.meta.env.BASE_URL}data/${slug}/`;
      const [trip, legs, stays, transits, activities, bookings] = await Promise.all([
        fetch(`${base}trip.json`).then((r) => r.json()),
        fetch(`${base}legs.json`).then((r) => r.json()),
        fetch(`${base}stays.json`).then((r) => r.json()),
        fetch(`${base}transits.json`).then((r) => r.json()),
        fetch(`${base}activities.json`).then((r) => r.json()),
        fetch(`${base}bookings.json`).then((r) => r.json()),
      ]);
      return { slug, trip, legs, stays, transits, activities, bookings, routes: await routes };
    }),
  );
}

// ---------- date/time formatting ----------

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function dateOnly(iso: string): string {
  return iso.slice(0, 10);
}

export function addDaysStr(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

function dateRangeArray(start: string, end: string): string[] {
  const out: string[] = [];
  for (let cur = start; cur <= end; cur = addDaysStr(cur, 1)) out.push(cur);
  return out;
}

export function stayNights(stay: Pick<Stay, 'checkInAt' | 'checkOutAt'>): number {
  const days = diffMinutesIso(
    `${dateOnly(stay.checkInAt)}T00:00`,
    `${dateOnly(stay.checkOutAt)}T00:00`,
  );
  return Math.max(Math.round(days / 1440), 0);
}

// How many times a Package's cost is charged on its holder: a nightly rate
// once per night of the Stay holding it (see Package.per), anything else once.
// A same-day stay has no nights, but a priced fee is still charged once.
export function packageUnits(pkg: Pick<Package, 'per'>, nights: number | null): number {
  return pkg.per === 'night' && nights != null ? Math.max(nights, 1) : 1;
}

export function formatDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAYS[weekday]} ${MONTHS[m - 1]} ${d}`;
}

// "Apr 18, 2027" — a date that may fall outside the trip (a payment due
// months before it), so the year is spelled out.
export function formatLongDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

function formatFullDate(dateStr: string): string {
  const [, m, d] = dateStr.split('-').map(Number);
  return `${FULL_MONTHS[m - 1]} ${d}`;
}

export interface ScenarioDateInfo {
  date: string | null;
  tentative: boolean;
}

// A Scenario carries no reliable date of its own to sort/group a flat
// management list by: `date` is only a placement hint consulted while no
// real content exists yet (see that field's own comment on Scenario), and
// even the _id/label are just authoring artifacts that can drift from
// where the scenario actually ends up (e.g. `scenario_jul6_ideal`'s real
// Activities land on Jul 8, not Jul 6). This answers a different question
// than layoutDay (dayLayout.ts) does — that function only ever asks "is
// this scenario visible on date X, and where does it anchor within that
// one day," never "what single date does this scenario resolve to across
// the whole trip" — so its own precedence is defined fresh here rather than
// reused: a scenario's own linked Activity/Transit content, then a
// parentScenarioId child's own content, then whatever date the first scenario
// it requires resolves to plus one day (marked tentative — it's only "the day
// after the one it depends on," not necessarily where it'll really land, and
// recurses through this same resolve() so a multi-day chain stays correct
// together), then the placement hint.
export function resolveScenarioDates(
  scenarios: Scenario[],
  activities: Activity[],
  transits: Transit[],
): Map<string, ScenarioDateInfo> {
  const ownDates = new Map<string, string[]>();
  const pushOwn = (id: string | null, date: string) => {
    if (!id) return;
    const list = ownDates.get(id);
    if (list) list.push(date);
    else ownDates.set(id, [date]);
  };
  for (const a of activities) {
    const date = resolveActivityDate(a);
    if (date) pushOwn(a.scenarioId, date);
  }
  for (const t of transits) pushOwn(t.scenarioId, dateOnly(t.departsAt));

  const childrenOf = new Map<string, Scenario[]>();
  for (const s of scenarios) {
    if (!s.parentScenarioId) continue;
    const list = childrenOf.get(s.parentScenarioId);
    if (list) list.push(s);
    else childrenOf.set(s.parentScenarioId, [s]);
  }
  const byId = new Map(scenarios.map((s) => [s._id, s]));
  const memo = new Map<string, ScenarioDateInfo>();
  const visiting = new Set<string>();

  function resolve(id: string): ScenarioDateInfo {
    const cached = memo.get(id);
    if (cached) return cached;
    if (visiting.has(id)) return { date: null, tentative: false };
    visiting.add(id);

    let result: ScenarioDateInfo = { date: null, tentative: false };
    const own = ownDates.get(id);
    if (own?.length) {
      result = { date: [...own].sort()[0], tentative: false };
    } else {
      const childDates = (childrenOf.get(id) ?? [])
        .map((child) => resolve(child._id))
        .filter((info): info is ScenarioDateInfo & { date: string } => info.date !== null)
        .sort((a, b) => a.date.localeCompare(b.date));
      const scenario = byId.get(id);
      if (childDates.length) {
        result = childDates[0];
      } else {
        // Every scenario a requires list names sits on the same day, so the first
        // one dates it.
        const requiredId = scenario?.requiresScenarioId?.[0] ?? null;
        const requiredDate = requiredId ? resolve(requiredId).date : null;
        if (requiredDate) {
          result = { date: addDaysStr(requiredDate, 1), tentative: true };
        } else if (scenario?.date) {
          result = { date: scenario.date, tentative: false };
        }
      }
    }

    visiting.delete(id);
    memo.set(id, result);
    return result;
  }

  for (const s of scenarios) resolve(s._id);
  return memo;
}

// Shared date-bucketing for scenario pickers/lists that need to disambiguate
// otherwise-identical-looking candidates — ScenariosDialog's own management
// list and the "Requires one of"/"Parent scenario" pickers in
// ScenarioEditForm all group by this same resolved date instead of each
// re-deriving their own grouping. Chronological by date, unscheduled (null)
// last; each bucket orders its ideal branch before its alternate, then by
// label, so a same-day ideal/alternate pair reads in a stable order.
// Ideal branch before alternate, then by label — the stable order a same-day
// (or same-parent) ideal/alternate pair reads in, shared by groupScenariosByDate
// below and ScenariosDialog's own sibling sort.
export function compareScenariosByToneAndLabel<T extends Pick<Scenario, 'label' | 'tone'>>(
  a: T,
  b: T,
): number {
  return (
    (a.tone === 'ideal' ? 0 : 1) - (b.tone === 'ideal' ? 0 : 1) || a.label.localeCompare(b.label)
  );
}

export function groupScenariosByDate<T extends Pick<Scenario, '_id' | 'label' | 'tone'>>(
  scenarios: T[],
  dateInfoById: Map<string, ScenarioDateInfo>,
): { date: string | null; scenarios: T[] }[] {
  const byDate = new Map<string | null, T[]>();
  for (const s of scenarios) {
    const key = dateInfoById.get(s._id)?.date ?? null;
    const list = byDate.get(key);
    if (list) list.push(s);
    else byDate.set(key, [s]);
  }
  for (const list of byDate.values()) {
    list.sort(compareScenariosByToneAndLabel);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a ?? '9999-99-99').localeCompare(b ?? '9999-99-99'))
    .map(([date, list]) => ({ date, scenarios: list }));
}

// Neither Trip nor Leg authors its own date span — each is computed as the
// outer bound of whichever Stay/Transit/Activity documents actually fall
// under it, same as everything else this file derives instead of
// duplicating. null once there's nothing dated to bound.
// A Transit as the date-range walk sees it: raw (no routeInfo) or enriched
// (routeInfo carries every route variant's own resolved arrival).
type DatedTransit = Transit & { routeInfo?: ResolvedRouteInfo | null };

function collectEntityDates(
  stays: Stay[],
  transits: DatedTransit[],
  activities: Activity[],
): string[] {
  const dates: string[] = [];
  for (const s of stays) {
    dates.push(dateOnly(s.checkInAt), dateOnly(s.checkOutAt));
  }
  for (const t of transits) {
    dates.push(dateOnly(t.departsAt));
    if (t.arrivesAt) dates.push(dateOnly(t.arrivesAt));
    // Every route variant's own arrival counts, not just the default's: a
    // non-default variant can reach a later day, and that day needs a block
    // for its Arrive row to land in once the reader selects that variant.
    for (const v of t.routeInfo?.variants ?? []) dates.push(dateOnly(v.arrivesAt));
  }
  for (const a of activities) {
    if (a.startAt) {
      dates.push(dateOnly(a.startAt));
      // Only an explicitly authored duration extends the range here — same
      // as endAt never being a meal-format estimate before.
      if (a.durationMinutes) {
        dates.push(dateOnly(addMinutesIso(a.startAt, a.durationMinutes)));
      }
    }
    if (a.date) dates.push(a.date);
  }
  return dates;
}

export function tripDateRange(
  stays: Stay[],
  transits: DatedTransit[],
  activities: Activity[],
): DateRange | null {
  const dates = collectEntityDates(stays, transits, activities);
  if (!dates.length) return null;
  let startDate = dates[0];
  let endDate = dates[0];
  for (const d of dates) {
    if (d < startDate) startDate = d;
    if (d > endDate) endDate = d;
  }
  return { startDate, endDate };
}

// A single Leg's own span — the same outer-bound computation, narrowed to
// just the entities pointing at this one legId.
export function legDateRange(
  legId: string,
  stays: Stay[],
  transits: DatedTransit[],
  activities: Activity[],
): DateRange | null {
  return tripDateRange(
    stays.filter((s) => s.legId === legId),
    transits.filter((t) => t.legId === legId),
    activities.filter((a) => a.legId === legId),
  );
}

// A listed trip's span. A routed drive saves no arrival, so it is walked for one
// here as buildTripView does, or the trip would end the day it leaves.
export function indexDateRange(entry: TripsIndexEntry): DateRange | null {
  const routesById = new Map(entry.routes.map((r) => [r._id, r]));
  const clock = tripClock(entry);
  const transits = entry.transits.map((t) => {
    const route = resolveTransitRoute(t, routesById, entry.activities, clock);
    return route ? { ...t, arrivesAt: route.resolvedArrivesAt } : t;
  });
  return tripDateRange(entry.stays, transits, entry.activities);
}

export function formatTripDateChip(range: DateRange, dayCount: number): string {
  return `${formatFullDate(range.startDate)} – ${formatFullDate(range.endDate)}, ${range.endDate.slice(0, 4)} · ${dayCount} ${dayCount === 1 ? 'day' : 'days'}`;
}

// Plain "<start> – <end>" span, no year/day-count — used by the Leg card and
// dialog, as opposed to formatTripDateChip's fuller trip-summary form.
export function formatDateRangeLabel(range: DateRange): string {
  return `${formatDateLabel(range.startDate)} – ${formatDateLabel(range.endDate)}`;
}

// Lets the trips list show a day count from a computed range alone, without
// building that trip's full day-by-day view.
export function tripDayCount(range: DateRange): number {
  return dateRangeArray(range.startDate, range.endDate).length;
}

// ---------- booking progress (Trip/Leg's own status, computed) ----------
//
// Trip and Leg carry no status field of their own (see BookingProgress in
// types.ts) — it's rolled up from whatever leaf entities (Stay/Transit/
// Activity, plus their packages) actually carry a booking. A Leg bought as
// one bundle (skeletonAuthority: 'operator', e.g. a cruise fare) is judged
// on its own booking alone, rather than diluted by the unbooked odds and
// ends (shore excursions, included meals) underneath it.

// What booking progress is computed over — the entity collections plus the
// bookings they point at.
export type BookingSources = Pick<TripData, 'stays' | 'transits' | 'activities' | 'bookings'>;

// A single Leg's own "counted units": just its own booking when it has one
// (an operator-bundled leg is one unit, booked or not), otherwise every
// booking underneath it — one per distinct booking document a Stay/Transit/
// Activity/meal candidate points at (a round-trip ticket covering two flights
// counts once),
// plus one per Package on any of them. Entities with no booking (nothing to reserve — a
// free morning, an included meal) aren't counted: they're neither "needs
// booking" nor "booked".
// Per leg, scanning every entity (as bookingIdsInLeg does): a trip has a
// handful of legs, so grouping by leg first isn't worth its code (a reviewed
// false positive).
function legBookingStatuses(leg: Leg, sources: BookingSources): BookingStatus[] {
  const own = bookingById(sources.bookings, leg.bookingId);
  if (own) return [own.status];
  const legPackages = [...packageHolders(sources)]
    .filter((h) => h.entity.legId === leg._id)
    .flatMap((h) => h.entity.packages ?? []);
  return [
    ...[...bookingIdsInLeg(sources, leg._id)].map(
      (id) => bookingById(sources.bookings, id)?.status,
    ),
    ...legPackages.map((p) => p.status),
  ].filter((s): s is BookingStatus => s != null);
}

function summarizeBookingStatuses(statuses: BookingStatus[]): BookingProgress {
  if (!statuses.length) return 'unplanned';
  const bookedCount = statuses.filter((s) => s === 'booked').length;
  if (bookedCount === statuses.length) return 'booked';
  // A requested booking is in motion (awaiting the seller's confirmation), so
  // it makes the leg partial even before anything is confirmed.
  if (bookedCount === 0 && !statuses.includes('requested')) return 'unplanned';
  return 'partial';
}

// The gauge-friendly counterpart to summarizeBookingStatuses — what percent
// of the same counted units are booked, 0 when there's nothing bookable yet.
function percentBooked(statuses: BookingStatus[]): number {
  if (!statuses.length) return 0;
  const bookedCount = statuses.filter((s) => s === 'booked').length;
  return Math.round((bookedCount / statuses.length) * 100);
}

export interface BookingSummary {
  progress: BookingProgress;
  percent: number;
}

export function legBookingSummary(leg: Leg, sources: BookingSources): BookingSummary {
  const statuses = legBookingStatuses(leg, sources);
  return { progress: summarizeBookingStatuses(statuses), percent: percentBooked(statuses) };
}

export function tripBookingSummary(legs: Leg[], sources: BookingSources): BookingSummary {
  if (!legs.length) return { progress: 'unplanned', percent: 0 };
  const statuses = legs.flatMap((leg) => legBookingStatuses(leg, sources));
  return { progress: summarizeBookingStatuses(statuses), percent: percentBooked(statuses) };
}

export function formatTime(iso: string): string {
  const [h, m] = iso.slice(11, 16).split(':').map(Number);
  const ampm = h >= 12 ? 'pm' : 'am';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')}${ampm}`;
}

// A time, led by its date where that isn't plain from context.
export function timeLabel(iso: string, withDate: boolean): string {
  return withDate ? `${formatDateLabel(dateOnly(iso))}, ${formatTime(iso)}` : formatTime(iso);
}

export function formatMoney(cost: Money | null | undefined): string | null {
  if (!cost) return null;
  return cost.amount.toLocaleString('en-US', { style: 'currency', currency: cost.currency });
}

// A drive's or trip's two ends on one line. A stored Route is named by routeTitle.
export function transitRouteLabel(endpoints: {
  from: { label: string | null };
  to: { label: string | null };
}): string {
  return `${endpoints.from.label || '?'} → ${endpoints.to.label || '?'}`;
}

// A route's name: its two ends, or the one place a loop starts and finishes at.
export function routeTitle(route: Pick<Route, 'from' | 'to'>): string {
  const loop = route.from.id !== null && route.from.id === route.to.id;
  return loop ? `${route.from.label} loop` : transitRouteLabel(route);
}

// selectedMeals threads through to activityDurationMinutes for a still-
// open meal recomputing its span against a specific candidate's diningFormat
// rather than the Activity's own stored one — see mealOptions.ts's
// mealOptionTimeLabel, the only caller that ever passes it.
export function activityTimeLabel(
  activity: Pick<
    Activity,
    '_id' | 'startAt' | 'durationMinutes' | 'timeLabel' | 'mealType' | 'diningFormat' | 'options'
  >,
  selectedMeals?: ReadonlyMap<string, MealOption>,
): string {
  if (activity.startAt) {
    const minutes = activityDurationMinutes(activity, selectedMeals);
    const end = minutes != null ? addMinutesIso(activity.startAt, minutes) : null;
    return formatTime(activity.startAt) + (end ? `–${formatTime(end)}` : '');
  }
  if (activity.timeLabel) return activity.timeLabel;
  return 'Time TBD';
}

// The one place every reader of an Activity's display text goes through,
// rather than reading .text directly — text is null whenever a Place or a meal
// type already names the row (see the Activity.text doc comment in types.ts):
// the place's own name, else the kind of meal, is the fact of record then,
// instead of a second, possibly-stale copy of it. '' when nothing names it.
export function activityHeadline(
  activity: Pick<Activity, 'text' | 'mealType'> & { place: Pick<Place, 'label'> | null },
): string {
  const meal = activity.mealType ? MEAL_TYPE_LABEL[activity.mealType] : undefined;
  return activity.text ?? activity.place?.label ?? meal ?? '';
}

// The one name for an entry wherever a booking or import lists it — the
// budget's line items and a booking's "Covers …" text read the same.
export function entityLabel(kind: EditKind, entity: Entity): string {
  if (kind === 'stay') return stayName(entity as Stay) || 'Untitled stay';
  if (kind === 'transit') return transitRouteLabel(entity as Transit);
  return activityHeadline(entity as Activity) || 'Untitled activity';
}

// One candidate of a still-open meal: "Dinner — Salmon Bake".
export function mealOptionLabel(meal: Activity, option: MealOption): string {
  const headline = entityLabel('activity', meal);
  return option.place ? `${headline} — ${option.place.label}` : headline;
}

// Which place's coordinates a sun-anchored ('Sunrise'/'Sunset' timeLabel, no
// startAt) Activity's real clock time should be computed from: the
// Activity's own Place when it names one (e.g. "Sunrise at Sheep Mountain
// overlook" wants that overlook's own horizon, not the day's generic
// anchor), falling back to the Day's own resolved sunrise/sunset anchor
// place (day.sunrisePlace/sunsetPlace) for a
// sun-anchored activity that names no place of its own (e.g. a bare
// "Sunrise" banner activity). Pure Activity+Day derivation, so it lives here
// rather than in useSunAnchoredTime, which only owns the fetch itself.
export function resolveSunPlaceId(
  activity: Pick<EnrichedActivity, 'place' | 'timeLabel'>,
  day: Pick<Day, 'sunrisePlace' | 'sunsetPlace'>,
): string | null {
  if (activity.place?.id) return activity.place.id;
  const anchor = activity.timeLabel === 'Sunrise' ? day.sunrisePlace : day.sunsetPlace;
  return anchor?.id ?? null;
}

// ---------- Activity's date is usually implied by startAt. The fuzzy-time
// path (timeLabel only, no exact startAt — see TIME_LABEL_ANCHORS below) has
// no timestamp to read a date from, so Activity carries an explicit `date`
// field for exactly that case (data-model.html) — set only when startAt is
// null, alongside timeLabel. ----------

export function resolveActivityDate(activity: Pick<Activity, 'startAt' | 'date'>): string | null {
  if (activity.startAt) return dateOnly(activity.startAt);
  return activity.date ?? null;
}

// A booking's own clock when it names a known one, else its place's.
const bookingZone = (clockZone: string | null | undefined, placeZone: string | null | undefined) =>
  isKnownZone(clockZone ?? null) ? (clockZone as string) : (placeZone ?? null);

// The clock a Stay's check-in or checkout reads on: its own clockZone, else the
// place it happens at (a lodging's; an onboard stay's boarding or leaving place).
export const stayZone = (
  stay: Partial<Pick<Stay, 'lodging' | 'onboard' | 'clockZone'>>,
  relation: 'Check in' | 'Check out' = 'Check in',
): string | null => bookingZone(stay.clockZone, stayRowPlace(stay, relation)?.timeZone);

// The clock an Activity's startAt reads on: its own clockZone, else its place's.
export const activityZone = (activity: Pick<Activity, 'place' | 'clockZone'>): string | null =>
  bookingZone(activity.clockZone, activity.place?.timeZone);

// A booking's clock once a change is in, for every path that changes one (AI
// proposals, the edit forms): the clock the change states (null: back to the
// place's), else the one it had, unless it moved to another place, since a
// clock is stated against its place. The same place is the same id, or for a
// place with none, the same name.
export function clockAfterChange(
  had: string | null | undefined,
  stated: string | null | undefined,
  before: Pick<Place, 'id' | 'label'> | null | undefined,
  after: Pick<Place, 'id' | 'label'> | null | undefined,
): string | null {
  if (stated !== undefined) return stated;
  const same =
    before && after
      ? before.id || after.id
        ? before.id === after.id
        : before.label.trim() === after.label.trim()
      : !before && !after;
  return same ? (had ?? null) : null;
}

// Most bookings are on their place's clock, so the key is left off then.
export function setClockZone(entity: { clockZone?: string | null }, zone: string | null): void {
  if (zone) entity.clockZone = zone;
  else delete entity.clockZone;
}

// A booking's time (on `zone`, its own clock) restated on its place's clock,
// where the trip physically is, for what reads where the trip is (tripClock)
// or compares with that place's own times by wall clock (port calls). Unchanged
// unless both clocks are known.
export function onPlaceClock(
  at: string,
  zone: string | null | undefined,
  placeZone: string | null | undefined,
): string {
  if (!zone || zone === placeZone) return at;
  const instant = instantOf(at, zone);
  return instant !== null && isKnownZone(placeZone ?? null)
    ? wallClockIn(instant, placeZone as string)
    : at;
}

// An Activity's calendar date plus its position on that date's timeline (the
// same key timeline events and scenario-box anchors both sort by), or null
// while it's still undated. One shared rule so a box's anchor can never drift
// from the rows it sits among.
export function activityTimelineKey(
  activity: Pick<Activity, 'startAt' | 'date' | 'timeLabel'>,
): { date: string; at: string } | null {
  const date = resolveActivityDate(activity);
  if (!date) return null;
  const midnight = `${date}T00:00`;
  const at =
    activity.startAt || activity.timeLabel ? activitySortKey(activity, midnight) : midnight;
  return { date, at };
}

// That key's time on the Activity's own clock (activityZone): when the day list
// orders it. Null while it's undated.
export function activityTimelineStart(
  activity: Pick<Activity, 'startAt' | 'date' | 'timeLabel' | 'place' | 'clockZone'>,
): ZonedTime | null {
  const key = activityTimelineKey(activity);
  return key && { at: key.at, zone: activityZone(activity) };
}

// A wall clock and the zone it's read on (null when its place has none).
export interface ZonedTime {
  at: string;
  zone: string | null;
}

// The zones the trip's clocks are on, in wall-clock order: for reading a time at
// a place with no zone of its own, on the clock of the latest earlier time at a
// place that has one (the first one's, before any). Built from every stay,
// transit and dated activity, whatever scenario it's in, so every module reads
// a time the same way.
export interface TripClock {
  at: string[];
  zone: string[];
}

export function tripClock(data: Pick<TripData, 'stays' | 'transits' | 'activities'>): TripClock {
  const times: ZonedTime[] = [];
  const add = (at: string | null | undefined, zone: string | null | undefined) => {
    if (at && isKnownZone(zone ?? null)) times.push({ at, zone: zone as string });
  };
  // Where the trip is: a booking on another clock (clockZone) is recorded on
  // its place's, so a zone-less time near it reads on the place's clock.
  // With no place zone known, the booking's own clock is the best guess.
  const at = (time: ZonedTime | null, placeZone: string | null | undefined) =>
    add(time && onPlaceClock(time.at, time.zone, placeZone), placeZone ?? time?.zone);
  for (const s of data.stays) {
    at({ at: s.checkInAt, zone: stayZone(s) }, stayRowPlace(s, 'Check in')?.timeZone);
    at(
      { at: s.checkOutAt, zone: stayZone(s, 'Check out') },
      stayRowPlace(s, 'Check out')?.timeZone,
    );
  }
  for (const t of data.transits) {
    add(t.departsAt, t.from.timeZone);
    add(t.arrivesAt, t.to.timeZone);
  }
  for (const a of data.activities) at(activityTimelineStart(a), a.place?.timeZone);
  times.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  return { at: times.map((t) => t.at), zone: times.map((t) => t.zone as string) };
}

// The zone the trip's clock is on at wall clock `at` (see TripClock).
export function tripZoneAt({ at: walls, zone }: TripClock, at: string): string | null {
  let lo = 0;
  let hi = walls.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (walls[mid] <= at) lo = mid + 1;
    else hi = mid;
  }
  return zone[Math.max(lo - 1, 0)] ?? null;
}

// When a time happens, for ordering: its wall clock on its own zone, else on the
// trip's clock at that time. The wall-clock fallback only applies to a trip whose
// clock is empty, and then no time carries a zone either: a stay's, transit's or
// activity's zone is in the clock, and a route stage only has one when its
// departure does.
export function orderInstant({ at, zone }: ZonedTime, clock: TripClock): number {
  return instantOf(at, clockZoneOf({ at, zone }, clock)) ?? wallClockMs(at);
}

// The clock a time reads on: its own zone when the browser knows it, else the
// trip's at that time (orderInstant reads it there); null in a trip with none.
export const clockZoneOf = ({ at, zone }: ZonedTime, clock: TripClock): string | null =>
  isKnownZone(zone) ? zone : tripZoneAt(clock, at);

// Which of two times comes first: on their own clocks when both zones are known,
// else by their wall clocks, so the answer never depends on the reader's.
// Negative when `a` is earlier, positive when later, 0 when they're the same.
export function compareTimes(a: ZonedTime, b: ZonedTime): number {
  const at = instantOf(a.at, a.zone);
  const bt = instantOf(b.at, b.zone);
  if (at !== null && bt !== null) return at - bt;
  return a.at < b.at ? -1 : a.at > b.at ? 1 : 0;
}

export const endsAfter = (start: ZonedTime, end: ZonedTime) => compareTimes(start, end) < 0;

// What's wrong with a transit's arrival, for every path that sets one (the edit
// forms, and every AI proposal): it must come after the departure, each read on
// its own place's clock. A flight that lands "earlier" on its local clock (Tokyo
// to Anchorage) is fine once both places' zones are known, which a search for
// each records.
// How the AI gives a place its zone; a person picks the place in the form instead.
export const SEARCH_FOR_ZONES =
  ' If the two places keep different clocks, give each its placeId from search_places so their time zones are known.';
export const PICK_FOR_ZONES =
  ' If the two places keep different clocks, pick each one from the place search so its time zone is known.';

export function arrivalProblem(
  transit: {
    departsAt: string;
    arrivesAt: string | null;
    from: { timeZone?: string };
    to: { timeZone?: string };
  },
  unknownZonesHint: string,
): string | null {
  const { departsAt, arrivesAt } = transit;
  if (!arrivesAt) return null;
  const zones = endpointZonesOf(transit);
  const departs = { at: departsAt, zone: zones.from };
  const arrives = { at: arrivesAt, zone: zones.to };
  if (endsAfter(departs, arrives)) return null;
  const zonesKnown = isKnownZone(zones.from) && isKnownZone(zones.to);
  return `Arrives ${arrivesAt}, not after it departs ${departsAt}.${zonesKnown ? '' : unknownZonesHint}`;
}

// What's wrong with a stay's times, for every path that sets them: it checks out
// after it checks in, and each port call's times are date-times, inside the stay,
// and leave after they arrive. Leaving after arriving is read on the port's own
// clock; check-in and check-out each on their own place's (stayZone). Inside the
// stay is by wall clock on the port's, with the stay's times restated there when it
// states its own clock. `outsideHint` follows an outside-the-stay problem.
export function stayTimingProblems(
  stay: Pick<Stay, 'checkInAt' | 'checkOutAt' | 'lodging' | 'onboard' | 'clockZone' | 'portCalls'>,
  outsideHint = '',
): string[] {
  const problems: string[] = [];
  if (
    !endsAfter(
      { at: stay.checkInAt, zone: stayZone(stay) },
      { at: stay.checkOutAt, zone: stayZone(stay, 'Check out') },
    )
  ) {
    problems.push(`Checks out ${stay.checkOutAt}, not after check-in ${stay.checkInAt}.`);
  }
  const closes = stay.onboard?.boardingEndsAt;
  if (closes && (closes < stay.checkInAt || closes > stay.checkOutAt)) {
    problems.push(
      `Boarding closes ${closes}, outside the cruise (${stay.checkInAt} to ${stay.checkOutAt}).`,
    );
  }
  for (const call of stay.portCalls ?? []) {
    const where = call.place?.label || 'A port call';
    const zone = call.place?.timeZone ?? null;
    const times = [call.arrivesAt, call.departsAt].filter((at) => at);
    if (times.some((at) => !isDateTime(at))) {
      problems.push(`${where}: times look like 2027-07-21T06:30.`);
      continue;
    }
    // The stay's times restated on the port's clock, only when it states its
    // own (clockZone): a lodging zone is just the embarkation port's.
    const own = bookingZone(stay.clockZone, null);
    const boards = onPlaceClock(stay.checkInAt, own, zone);
    const leaves = onPlaceClock(stay.checkOutAt, own, zone);
    for (const at of times as string[]) {
      if (at < boards || at > leaves) {
        problems.push(
          `${where} at ${at} is outside the cruise (${stay.checkInAt} to ${stay.checkOutAt}).${outsideHint}`,
        );
      }
    }
    if (
      call.arrivesAt &&
      call.departsAt &&
      !endsAfter({ at: call.arrivesAt, zone }, { at: call.departsAt, zone })
    ) {
      problems.push(`${where}: leaves ${call.departsAt}, not after it arrives ${call.arrivesAt}.`);
    }
  }
  return problems;
}

// The earliest of a set of times by when they happen, or null when empty.
export function earliestTime(times: ZonedTime[], clock: TripClock): ZonedTime | null {
  let best: ZonedTime | null = null;
  let bestAt = Infinity;
  for (const time of times) {
    const at = orderInstant(time, clock);
    if (at < bestAt) [best, bestAt] = [time, at];
  }
  return best;
}

// ---------- Note.concerns matching — see docs/data-model.html's Ref type.
// Notes are bucketed to exactly one drill-down level by which kind of ref they
// carry: entity:leg -> the Leg dialog, entity:stay/entity:transit -> that
// Stay/Transit's own day-list row (a Transit's notes attach at its Depart
// row, never Arrive), entity:scenario -> the top of that scenario's own tab
// panel, entity:activity -> that Activity's own day-list card, entity:mealOption -> one specific MealOption candidate, shown only
// while the row's chip group has that candidate selected (unlike every other
// kind here, which always renders — a mealOption note is conditional on live
// UI selection state, not just a resolved Day). A bare date/dateRange ref
// with no entity has no row of its own to attach to, so it's the only kind
// notesForDay still pools at the whole day. A note with several refs (e.g.
// one leg ref plus a dateRange) naturally surfaces at more than one level.
// ----------

function refMatchesDate(ref: Ref, date: string): boolean {
  if ('date' in ref) return ref.date === date;
  if ('dateRange' in ref) return date >= ref.dateRange[0] && date <= ref.dateRange[1];
  return false;
}

// Notes bucketed by the entity they directly name, built once per
// buildTripView so each enriched Activity/MealOption/Stay/Transit/Leg/
// Scenario looks its own notes up in O(1) instead of rescanning every note's
// refs. `notes` keeps the original list for notesForDay's date-ref matching.
interface NoteIndex {
  notes: Note[];
  byEntity: Map<string, Note[]>;
}

const noteEntityKey = (entity: RefEntityKind, id: string): string => `${entity}:${id}`;

function buildNoteIndex(notes: Note[]): NoteIndex {
  const byEntity = new Map<string, Note[]>();
  for (const note of notes) {
    // A note naming the same entity through more than one ref still counts
    // once for it, same as the filter-based lookup this replaced.
    const keys = new Set(
      note.concerns.flatMap((r) => ('entity' in r ? [noteEntityKey(r.entity, r.id)] : [])),
    );
    for (const key of keys) {
      const bucket = byEntity.get(key);
      if (bucket) bucket.push(note);
      else byEntity.set(key, [note]);
    }
  }
  return { notes, byEntity };
}

// One bucket per RefEntityKind a note can name directly (leg/stay/transit/
// scenario/activity) — each rendered right at that entity's own spot in the
// UI (its day-list card, its tab section, its dialog) rather
// than pooled at the day level. Only a bare date/dateRange ref (no entity)
// has nowhere more specific to attach than the day itself — that's all
// notesForDay matches now.
function notesForEntity(index: NoteIndex, entity: RefEntityKind, id: string): Note[] {
  return index.byEntity.get(noteEntityKey(entity, id)) ?? [];
}

function notesForDay(index: NoteIndex, date: string): Note[] {
  return index.notes.filter((n) => n.concerns.some((r) => refMatchesDate(r, date)));
}

function entityHasWarning(index: NoteIndex, entity: RefEntityKind, id: string): boolean {
  return notesForEntity(index, entity, id).some((n) => n.kind === 'warning');
}

// ---------- filter tags — the token vocabulary the trip page's filter nav
// reads to show or hide each Stay/Transit/Activity row. Every row always
// carries at least a leg:<id> token; the booking/attr tokens only get added
// when the entity actually has something to say on that axis. filters logic
// groups tokens by their `prefix:` (OR within a group, AND across groups), so
// this is the entire vocabulary a new filter option would need to plug into.

// Deliberately never rolls a Leg's own bundle-level booking (e.g. leg_cruise's
// paid-in-full booking) down onto a child with no booking of its own: a
// bundled leg being booked doesn't mean everything inside it is settled —
// shore excursions and specialty-dining reservations are booked (or not)
// independently of the cruise fare, and already carry their own `booking`
// (Activity) / MealOption.booking accordingly. A child with no booking at all
// (an included/onboard activity that was never a separately bookable thing)
// stays untagged rather than being labeled either "Booked" or "Needs
// booking".
//
// A still-open meal Activity has no single booking of its own — each
// candidate books (or doesn't) independently, and more than one can carry a
// real reservation at once (e.g. backup tables held at two restaurants while
// still deciding). Rather than guessing which candidate "counts" (that's a
// live UI selection this pure tag function has no access to), both tags can
// apply at once here: a meal with one booked candidate and one still-unbooked
// one matches *both* "Booked" and "Needs booking" — each true of some part of
// this row, and the filter nav already ORs multiple tokens within a group.
function resolveBookingTags(entity: {
  booking: Booking | null;
  options?: { booking: Booking | null }[] | null;
}): string[] {
  const statuses = new Set(
    [entity.booking, ...(entity.options ?? []).map((o) => o.booking)].map((b) => b?.status),
  );
  const tags: string[] = [];
  if (statuses.has('booked')) tags.push('booking:booked');
  if (statuses.has('planning')) tags.push('booking:needs');
  if (statuses.has('requested')) tags.push('booking:requested');
  return tags;
}

// The `leg:` tag always comes from the entity's own legId, not the day's
// (day.leg) — on a same-day leg handoff, a day's sequence mixes entities
// from more than one leg, and each still needs to filter under its own.
export function filterTagsFor(entity: {
  legId: string;
  booking: Booking | null;
  options?: { booking: Booking | null }[] | null;
  hasWarningNote?: boolean;
  warnings?: string[];
}): string[] {
  const tags = [`leg:${entity.legId}`, ...resolveBookingTags(entity)];
  // 'Needs attention' is exactly the warnings a row shows (transit overlaps,
  // activity overlaps, port-call timing), so the filter and the row agree.
  if (entity.hasWarningNote || entity.warnings?.length) {
    tags.push('attr:attention');
  }
  return tags;
}

// ---------- building the computed Day view ----------

export function stayOverlapsDay(stay: Stay, dayStart: string, dayEnd: string): boolean {
  return stay.checkInAt < dayEnd && stay.checkOutAt > dayStart;
}

// A Transit *belongs* to the single day it departs — this is what dedupes
// it (its own day.transits entry, leg attribution, etc.) rather than
// double-counting it across every calendar date its [departsAt, arrivesAt)
// span touches. That's a separate question from which day each of its
// rendered sequence items lands on, though: a stage or the Arrive boundary
// past midnight still renders under the next day's block — see
// transitItemsOnDate, which is what actually decides that.
function transitDepartsOnDay(transit: Transit, date: string): boolean {
  return dateOnly(transit.departsAt) === date;
}

// Every calendar date any part of a Transit lands on — its depart, its own
// arrival, and every route variant's stages and arrival (not just the selected
// variant's: a scenario's tab must exist on each date ANY variant reaches).
export function transitTouchedDates(
  transit: { departsAt: string; arrivesAt: string | null },
  routeInfo: ResolvedRouteInfo | null,
): Set<string> {
  const dates = new Set([dateOnly(transit.departsAt)]);
  if (transit.arrivesAt) dates.add(dateOnly(transit.arrivesAt));
  for (const variant of routeInfo?.variants ?? []) {
    dates.add(dateOnly(variant.arrivesAt));
    for (const stage of variant.stages) dates.add(dateOnly(stage.key));
  }
  return dates;
}

// Which of today's two boundary events (if either) this Stay is part of.
// Exported because both the timeline sort below and the renderer's label
// text need the same classification.
export function stayRelation(
  stay: Pick<Stay, 'checkInAt' | 'checkOutAt'>,
  date: string,
): StayRelation {
  const inToday = dateOnly(stay.checkInAt) === date;
  const outToday = dateOnly(stay.checkOutAt) === date;
  if (inToday && outToday) return 'Overnight';
  if (inToday) return 'Check in';
  if (outToday) return 'Check out';
  return 'Staying';
}

// ---------- day rows (the common backbone) + scenario tracks (one parallel
// set of rows per branch) — built by layoutDay (dayLayout.ts) ----------
//
// A changeover day can have activities before checkout, an early check-in
// followed by an evening activity, or a transit sandwiched between the two —
// there's no single "stays first, everything else second, stays last" bucket
// order that holds in general. Per Guiding principle 03 ("sort order comes
// from a timestamp when one exists" — see docs/data-model.html), a day's rows
// and each scenario track's rows are in real timestamp order.
//
// Activity, Transit, and Stay can all carry scenarioId (see data-model.html's
// Transit entity for why scenarioId was added there, and Stay's own entry
// for why it followed — a branching day can need two different overnights,
// not just two different events). day.rows holds everything *without* a
// scenarioId — Stay/Transit/Activity events every branch shares — so it's the
// material that's true regardless of which branch happens; a scenario box
// row lists one tab per scenario present that day, with only the active
// branch's own rows filled in.
//
// A Stay with no check-in/check-out event today (already occupied, or
// occupied for the rest of the day) has no instant to sort by — it's
// standing context for the whole day, not a scheduled event — so it's
// anchored to the start of the day. Fuzzy-timed activities (timeLabel only,
// no startAt) have no real timestamp either, but timeLabel is a closed
// vocabulary (TIME_LABEL_ANCHORS below) rather than free text, so per
// Guiding principle 03 each one gets a real anchor time straight from that
// table — validateActivityTiming (below) enforces every Activity has one of
// startAt or a table entry, so there's never a timeLabel left over with no
// anchor to fall back on.

// The only anchors this trip's days actually need — deliberately coarse,
// since a fuzzy label like "Morning" was never claiming more precision than
// this in the first place. Each maps to an HH:MM used only to compute a sort
// key; activityTimeLabel (above) still shows the label text itself, never
// this clock time. "All day" is for a whole-day banner activity (e.g. a
// cruise sea day) that has no time of its own and belongs before the day's
// other, real-timed activities — hence the earliest possible anchor.
// Sunrise/Sunset get a fixed anchor here, same as every other label, and
// that is deliberate rather than a gap waiting to be closed. weather.ts's
// getDayWeather does resolve a real sunrise/sunset per Day (from its
// sunrisePlace/sunsetPlace), and the row's own overline shows that real
// time via useSunAnchoredTime — so a Sunset row can read "Sunset (11:47 PM)"
// while still sorting at 19:00, ahead of an 8pm Evening activity. That
// mismatch is accepted on purpose: threading the live value into the sort
// key would make the day list's order shift as remote data loads or
// changes, and a stable, predictable order is worth more to a reader than a
// more accurate one that reshuffles underneath them. Anchor times are a
// fixed, static ordering decision; don't replace them with a dynamically
// resolved value, and don't re-tune the constants as a drive-by cleanup
// (that's a content call, not a refactor).
const TIME_LABEL_ANCHORS: Record<string, string> = {
  'All day': '00:00',
  Sunrise: '05:00',
  Morning: '09:00',
  Midday: '12:00',
  Afternoon: '13:00',
  Sunset: '19:00',
  Evening: '20:00',
  Night: '22:00',
  Midnight: '23:59',
};

// Where a part-of-day label's window ends: the next later anchor's time, as
// 'HH:mm', or null for the last one (it runs to the end of the day). 'All day'
// has no window.
export function timeLabelWindowEnd(label: string): string | null {
  const start = TIME_LABEL_ANCHORS[label];
  if (!start || label === 'All day') return null;
  const later = Object.entries(TIME_LABEL_ANCHORS)
    .filter(([name, time]) => name !== 'All day' && time > start)
    .map(([, time]) => time)
    .sort();
  return later[0] ?? null;
}

// Every Activity must resolve to both a real sort position and a real date:
// startAt, or a `date` paired with a timeLabel drawn from TIME_LABEL_ANCHORS
// above. A timeLabel outside that closed vocabulary (a one-off conditional
// string) doesn't count — it has no anchor time of its own — and neither
// does a timeLabel with no `date`, since resolveActivityDate would have
// nowhere left to place it. Checked once at load time so a bad entry fails
// loudly here rather than sorting on an undefined key, or silently
// vanishing from the day list, downstream — this is what lets
// activitySortKey (below) always return a real value instead of needing its
// own null-handling fallback.
function validateActivityTiming(activities: Activity[]): void {
  const untimed = activities.filter(
    (a) => !a.startAt && !(a.date && a.timeLabel && TIME_LABEL_ANCHORS[a.timeLabel]),
  );
  if (untimed.length) {
    throw new Error(
      `Activity(s) missing startAt or a date+timeLabel pair: ${untimed.map((a) => a._id).join(', ')}`,
    );
  }
}

export function activitySortKey(
  activity: Pick<Activity, 'startAt' | 'timeLabel'>,
  dayStart: string,
): string {
  if (activity.startAt) return activity.startAt;
  return `${dateOnly(dayStart)}T${TIME_LABEL_ANCHORS[activity.timeLabel as string]}`;
}

export function stayEventKey(stay: Stay, relation: StayRelation, dayStart: string): string {
  if (relation === 'Check out') return stay.checkOutAt;
  if (relation === 'Staying') return dayStart;
  return stay.checkInAt; // 'Check in' or 'Overnight' both anchor on arrival
}

// A stage carries no timestamp of its own — routes.json's places[] is
// dateless reference geography — but each entry does carry its own
// calculated travel (the drive time to reach it from whichever place, or
// Depart, came before) plus, for a waypoint, a stop time, so a stage's place
// in the day's real chronological order is computed by walking that
// variant's places[] and accumulating those minutes from the Transit's
// departsAt (see stageTimesForVariant, below, called from
// resolveTransitRoute where the Transit's real in-transit Activities are
// available to fold in). That's what lets a real, timed Activity reached
// partway through the drive (a lunch stop) both land in its own true
// position in the day's rows AND push every later stage's estimated time back
// by however long that stop actually took — rather than the stage times
// drifting out of sync with a plan that includes a real stop, the way even
// spacing across the whole departsAt–arrivesAt span would. It's still only
// an estimate (no live traffic/pace data backs it), just a better-informed
// one than guessing — acceptable for a plan, not actuals.
export function wallClockMs(iso: string): number {
  const [datePart, timePart] = iso.split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  return Date.UTC(y, m - 1, d, hh, mm);
}

// One formatter per zone (building one is far slower than using it); null for a
// zone this browser doesn't know.
const zoneFormatters = new Map<string, Intl.DateTimeFormat | null>();
function zoneFormatter(zone: string): Intl.DateTimeFormat | null {
  if (!zoneFormatters.has(zone)) {
    let formatter: Intl.DateTimeFormat | null = null;
    try {
      formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        timeZoneName: 'short', // for zoneShortName
      });
    } catch {
      // An unknown zone reads as no zone.
    }
    zoneFormatters.set(zone, formatter);
  }
  return zoneFormatters.get(zone) ?? null;
}

// A clock's short name at an instant ('MST', 'AKDT'), as the browser says it;
// the zone's own name for one it doesn't know.
export function zoneShortName(zone: string, instant: number): string {
  const parts = zoneFormatter(zone)?.formatToParts(instant);
  return parts?.find((p) => p.type === 'timeZoneName')?.value ?? zone;
}

// Whether this browser can read clocks in `zone` (an IANA name).
export const isKnownZone = (zone: string | null): zone is string =>
  zone !== null && zoneFormatter(zone) !== null;

// A zone name as stored: the canonical IANA name for any spelling the browser
// knows ('america/phoenix', 'US/Arizona' → 'America/Phoenix'); null for
// anything else, a fixed offset like '+05:00' included, since not every
// browser reads one.
export function canonicalZone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const zone = zoneFormatter(value)?.resolvedOptions().timeZone;
  return zone && (zone.includes('/') || zone === 'UTC') ? zone : null;
}

// How far `zone` (an IANA name) is ahead of UTC at `instant`, in ms; null when the
// browser can't say.
export function zoneOffsetMs(zone: string, instant: number): number | null {
  const parts = zoneFormatter(zone)?.formatToParts(instant);
  const part = (type: string) => parts?.find((p) => p.type === type)?.value;
  const shown = `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(shown)) return null;
  return wallClockMs(shown) - Math.floor(instant / 60_000) * 60_000;
}

// The IANA zones a Transit's two ends keep their clocks in; null when unknown.
export interface EndpointZones {
  from: string | null;
  to: string | null;
}
// A Transit's two ends' zones, as their places store them.
export function endpointZonesOf(transit: {
  from: { timeZone?: string };
  to: { timeZone?: string };
}): EndpointZones {
  return { from: transit.from.timeZone ?? null, to: transit.to.timeZone ?? null };
}

// zonedInstant, but null when the zone isn't known, so a rule built on it never
// depends on the reader's own clock.
export function instantOf(wall: string, zone: string | null | undefined): number | null {
  const known = zone ?? null;
  return isKnownZone(known) ? zonedInstant(wall, known) : null;
}

// The instant a wall clock ('YYYY-MM-DDTHH:MM') shows in `zone`, on that date's own
// offset (daylight saving included). With no zone, or one the browser doesn't know,
// it's read in the reader's own zone.
// Each (zone, wall clock) pair's instant, so rebuilding a trip's timeline on every
// pick doesn't redo the same Intl work; reset if it grows past a trip's worth.
const zonedInstants = new Map<string, number>();
export function zonedInstant(wall: string, zone: string | null): number {
  if (!zone) return zonedInstantUncached(wall, zone);
  const key = `${zone}|${wall}`;
  let instant = zonedInstants.get(key);
  if (instant === undefined) {
    if (zonedInstants.size > 20_000) zonedInstants.clear();
    zonedInstants.set(key, (instant = zonedInstantUncached(wall, zone)));
  }
  return instant;
}

// The wall clock `zone` shows at `instant`: zonedInstant's inverse.
export function wallClockIn(instant: number, zone: string): string {
  return formatWallClock(instant + (zoneOffsetMs(zone, instant) ?? 0));
}

// orderInstant's inverse: the wall clock `zone` shows at `instant`. A time with
// no known zone reads on the trip's clock at its own wall time, so it's the wall
// time whose clock zone shows `instant`. Where the trip's clock moves back over
// `instant`, no wall time reads back exactly, so it's the later one tried.
export function wallClockAt(
  instant: number,
  zone: string | null | undefined,
  clock: TripClock,
): string {
  if (isKnownZone(zone ?? null)) return wallClockIn(instant, zone as string);
  const tried: string[] = [];
  let read = tripZoneAt(clock, formatWallClock(instant));
  while (read) {
    const wall = wallClockIn(instant, read);
    if (tried.includes(wall)) break;
    tried.push(wall);
    const next = tripZoneAt(clock, wall);
    if (next === read) return wall;
    read = next;
  }
  return tried.length ? tried.reduce((a, b) => (b > a ? b : a)) : formatWallClock(instant);
}

// `time`'s moment as a wall clock on `zone`'s clock, each read as orderInstant does.
export const onClockOf = (time: ZonedTime, zone: string | null | undefined, clock: TripClock) =>
  wallClockAt(orderInstant(time, clock), zone, clock);

// `time` moved `minutes` of real time later (earlier when negative), on its own
// clock, so a move across a daylight-saving change keeps its real length.
export const movedBy = (time: ZonedTime, minutes: number, clock: TripClock) =>
  wallClockAt(orderInstant(time, clock) + minutes * 60_000, time.zone, clock);

// Real minutes from `from` to `to`, each read as orderInstant does.
export const minutesBetween = (from: ZonedTime, to: ZonedTime, clock: TripClock) =>
  (orderInstant(to, clock) - orderInstant(from, clock)) / 60_000;

// An Activity's start on its own clock (activityZone), and a Transit's departure on its
// origin's; read the way the day list orders them (orderInstant), they're what
// the route walk, the overlap warnings and drag-reorder compare.
export const activityStart = (
  activity: Pick<Activity, 'startAt' | 'place' | 'clockZone'>,
): ZonedTime => ({
  at: activity.startAt as string,
  zone: activityZone(activity),
});
export const departure = (transit: Pick<Transit, 'departsAt' | 'from'>): ZonedTime => ({
  at: transit.departsAt,
  zone: transit.from.timeZone ?? null,
});
const startInstant = (activity: Activity, clock: TripClock) =>
  orderInstant(activityStart(activity), clock);
const departInstant = (transit: Pick<Transit, 'departsAt' | 'from'>, clock: TripClock) =>
  orderInstant(departure(transit), clock);

// The clock a drive is walked on (stageTimesForVariant): starts and the
// departure read as above, and each stage and the arrival shown on its place's
// own clock, else the drive's: its departure's zone, or the trip's at that time.
// A trip with no zones at all walks plain wall clocks.
interface DriveClock {
  departsMs: number;
  startOf: (activity: Activity) => number; // an Activity's start, on its own clock
  wallAt: (instant: number, zone: string | null | undefined) => ZonedTime;
}

function driveClock(transit: Pick<Transit, 'from' | 'departsAt'>, trip: TripClock): DriveClock {
  const own = transit.from.timeZone ?? null;
  const zone = isKnownZone(own) ? own : tripZoneAt(trip, transit.departsAt);
  return {
    departsMs: departInstant(transit, trip),
    startOf: (activity) => startInstant(activity, trip),
    wallAt: (instant, z) => {
      // With no drive zone the instants are wall clocks, so no place zone applies.
      const shown = zone ? (isKnownZone(z ?? null) ? (z as string) : zone) : null;
      return shown
        ? { at: wallClockIn(instant, shown), zone: shown }
        : { at: formatWallClock(instant), zone: null };
    },
  };
}

function zonedInstantUncached(wall: string, zone: string | null): number {
  const guess = wallClockMs(wall);
  const firstOffset = zone ? zoneOffsetMs(zone, guess) : null;
  if (firstOffset === null) return new Date(wall).getTime();
  // Near a daylight-saving change the guess's offset can be the other side's.
  return guess - (zoneOffsetMs(zone as string, guess - firstOffset) ?? firstOffset);
}

export function formatWallClock(ms: number): string {
  const dt = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}:${pad(dt.getUTCMinutes())}`;
}

export function addMinutesIso(iso: string, minutes: number): string {
  return formatWallClock(wallClockMs(iso) + minutes * 60000);
}

export function diffMinutesIso(a: string, b: string): number {
  return (wallClockMs(b) - wallClockMs(a)) / 60000;
}

// A meal Activity reached mid-drive is exempt from the transit-overlap
// warning (see transitOverlapFor, below) — eating during a long drive is
// normal, not a modeling mistake — but it still genuinely takes time, and a
// meal with no authored durationMinutes (a still-undecided "choosing
// where", or a self-catered packed lunch that was never given a real
// duration) used to fold into the walk below as zero minutes, silently
// understating how long the stop actually took. These are rough,
// diningFormat-shaped guesses — grab-and-go/drivethru barely slow the
// drive, a sit-down meal genuinely does — used only when a real
// durationMinutes isn't already on record. A still-open meal
// (activity.options set, diningFormat null) borrows its first candidate's
// format as the best available guess.
// 'included-with-activity'/'included-with-transit' both get 0: the meal
// happens inside whatever Activity/Transit it's bundled into (includedIn),
// which already owns that stretch of the day — giving it its own nonzero
// estimate here would double-count the time.
const DEFAULT_MEAL_DURATION_MINUTES: Record<string, number> = {
  included: 30,
  package: 45,
  'included-with-activity': 0,
  'included-with-transit': 0,
  'sit-down': 60,
  'grab-and-go': 15,
  drivethru: 10,
  'self-catered': 20,
};
const FALLBACK_MEAL_DURATION_MINUTES = 30;

// The one canonical "how long does this Activity take" answer — an
// explicit durationMinutes, or a meal-format estimate when there's none,
// or null (point-in-time/unknown) otherwise. Everything that used to read
// endAt now reads this instead: the drive-time walk below, reorder.ts's
// drag-and-drop anchor/shift math, and the transit-overlap check.
//
// selectedMeals (activityId -> the selected MealOption) lets a caller stand in
// whichever candidate's diningFormat is actually live-selected in the day view
// right now — the meal row's own tabs — in place of the model's own stored
// default (activity.diningFormat, or its first still-open option). Empty for
// the one-time build at page load (buildTripView), when nothing's been
// picked yet; populated whenever a meal row's own tabs change, so a lunch
// stop's picked format (sit-down vs. drive-thru) actually reaches the
// drive-time walk below instead of only changing that row's own display.
// Typed against just the fields it reads (rather than EnrichedActivity)
// so a raw, not-yet-enriched Activity — e.g. reorder.ts's own drag-and-drop
// duration recalculation, working straight off TripData — can call this too.
export function activityDurationMinutes(
  activity: Pick<Activity, '_id' | 'durationMinutes' | 'mealType' | 'diningFormat' | 'options'>,
  selectedMeals?: ReadonlyMap<string, MealOption>,
): number | null {
  if (activity.durationMinutes != null) return activity.durationMinutes;
  if (!activity.mealType) return null;
  const format =
    selectedMeals?.get(activity._id)?.diningFormat ??
    activity.diningFormat ??
    activity.options?.[0]?.diningFormat ??
    null;
  return (format && DEFAULT_MEAL_DURATION_MINUTES[format]) ?? FALLBACK_MEAL_DURATION_MINUTES;
}

// A waypoint is a real stop, so reaching one costs time beyond the drive to
// it: its own authored durationMinutes, or this default when it has none. A
// via is a pass-through that steers routing onto the right road — no stop.
export const DEFAULT_WAYPOINT_DURATION_MINUTES = 15;

export function routePlaceStopMinutes(
  place: Pick<RoutePlaceEntry, 'kind' | 'durationMinutes'>,
): number {
  if (place.kind !== 'waypoint') return 0;
  return place.durationMinutes ?? DEFAULT_WAYPOINT_DURATION_MINUTES;
}

// Every variant gets its own independent walk — even though only one
// variant's stages are visible at a time (the route-variant tabs), the
// hidden one still needs its own correct times ready for when it's switched
// to. The walk advances a clock from departsAt through each place's
// calculated travel time, then its stop time (routePlaceStopMinutes), then
// the variant's finalTravel to the route's own destination — so the final
// clock position is the Transit's real arrival given everything along the
// way, which buildTripView reads back as the Transit's resolved arrivesAt
// (a routed drive never authors one; see resolveTransitRoute, below).
//
// The walk runs on the drive's clock (driveClock): each stage's key and the
// arrival are shown on that place's own clock and carry its zone.
//
// candidateActivities is every Activity that could fall inside the drive —
// same leg and branch, starting after departsAt — in the order they start. The walk
// itself decides which actually do: one whose startAt comes before the clock
// runs out is folded in (the clock drives up to its start, jumps to its
// effective end — a real durationMinutes, or the meal-format estimate above —
// and the rest of that stretch keeps going from there); one starting after
// the arrival the walk reaches is simply never consumed. So a lunch stop's
// real time and the calculated drive time both elapse, instead of one
// silently swallowing the other. Whether such an Activity also gets flagged
// is transitOverlapFor's call, not this walk's.
function stageTimesForVariant(
  variant: Pick<RouteVariant, 'places' | 'finalTravel'>,
  transit: Transit,
  candidateActivities: Activity[],
  clock: DriveClock,
  selectedMeals?: ReadonlyMap<string, MealOption>,
): { stages: RouteStage[]; arrivesAt: string; arrivesZone: string | null } {
  let clockMs = clock.departsMs;
  const queue = [...candidateActivities];
  const { startOf } = clock;
  // Spends `minutes` of drive or stop time, folding in every queued Activity
  // that starts before that time runs out. One that started while an earlier
  // folded Activity was still running (its start is already behind the
  // clock) just extends the clock to its own end, if later.
  const spend = (minutes: number) => {
    let remainingMs = minutes * 60000;
    while (queue.length && startOf(queue[0]) < clockMs + remainingMs) {
      const next = queue.shift() as Activity;
      const startMs = startOf(next);
      if (startMs > clockMs) {
        remainingMs -= startMs - clockMs;
        clockMs = startMs;
      }
      const endMs = startMs + (activityDurationMinutes(next, selectedMeals) ?? 0) * 60000;
      clockMs = Math.max(clockMs, endMs);
    }
    clockMs += remainingMs;
  };
  const stages: RouteStage[] = [];
  for (const seg of variant.places) {
    spend(seg.travel?.minutes ?? 0);
    // Carries the stage's own already-resolved image through — without
    // this, a route waypoint/via has no `images`, even though it was
    // resolved (firstImage(seg.place)) from this exact same place moments
    // earlier.
    const image = firstImage(seg.place);
    // The arrival at this place, on its own clock, else the departure's (or
    // plain wall-clock arithmetic when the departure has no zone either).
    const reached = clock.wallAt(clockMs, seg.place?.timeZone);
    spend(routePlaceStopMinutes(seg));
    stages.push({
      leavesAt: clock.wallAt(clockMs, seg.place?.timeZone).at,
      kind: seg.kind,
      key: reached.at,
      zone: reached.zone,
      placeId: seg.place?.id ?? null,
      place: {
        id: seg.routeBy === undefined ? (seg.place?.id ?? null) : seg.routeBy,
        label: seg.label ?? (seg.place?.label as string),
        images: image ? [image] : undefined,
      },
    });
  }
  spend(variant.finalTravel?.minutes ?? 0);
  const arrival = clock.wallAt(clockMs, transit.to.timeZone);
  return { stages, arrivesAt: arrival.at, arrivesZone: arrival.zone };
}

function truncateSummary(text: string): string {
  return text.length > 140 ? `${text.slice(0, 137)}…` : text;
}

// Which scenario is on screen is decided once, upstream — resolveActiveScenarios
// (scenarioGroups.ts) turns the reader's picks into an active scenario per
// group, and layoutDay marks that track `active`. This is the one reader of
// "the branch showing" out of a set of tracks (an inactive track carries no
// rows, so there is nothing to fall back to).
export function activeTrackOf(tracks: ScenarioTrack[]): ScenarioTrack | null {
  return tracks.find((t) => t.active) ?? null;
}

export function isResolved(place: Place | null | undefined): place is ResolvedPlace {
  return Boolean(place?.id);
}

// The place a row is at, as the timeline resolved it (a still-open meal's is its
// selected candidate's), or a stay in progress's lodging.
export function rowPlace(row: DayRow): Place | null {
  if (row.type === 'box') return null;
  return row.event?.place ?? (row.type === 'stay' ? stayRowPlace(row.stay, row.relation) : null);
}

// A container's rows as its cards show, top to bottom: the morning card of each
// stay in progress, then check-outs, the day as it happens, and check-ins. A
// stay in progress shows at both ends.
export function shownRows(rows: DayRow[]): DayRow[] {
  const listed = flattenStayBoundaries(rows);
  const mornings = listed.filter((row) => row.type === 'stay' && row.relation === 'Staying');
  return [...mornings, ...listed];
}

// Every place with a resolvable id on a day's cards, in the order they show
// (shownRows), so its first and last are the places the day starts and ends at.
// A scenario box is read the same way, each branch on screen in turn. A routed
// drive's general from/to counts too: it's a fine sunrise/sunset location though
// it's kept off the map.
export function orderedPlaces(rows: DayRow[]): ResolvedPlace[] {
  return shownRows(rows).flatMap((row): ResolvedPlace[] => {
    if (row.type === 'box') {
      return row.tracks.flatMap((track) => (track.active ? orderedPlaces(track.rows) : []));
    }
    const place = rowPlace(row);
    return isResolved(place) ? [place] : [];
  });
}

// `stay` is where the day is spent (liveHeader's primary stay).
export function deriveSummary(
  day: Pick<Day, 'scenarioTracks' | 'rows' | 'location'> & { stay: EnrichedStay | null },
): string {
  const activeTrack = activeTrackOf(day.scenarioTracks);
  const first =
    activitiesOf(day.rows)[0] ?? (activeTrack && activitiesOf(activeTrack.rows)[0]) ?? null;
  if (first) return truncateSummary(activityHeadline(first));
  if (day.stay) return `Staying at ${stayName(day.stay) ?? day.location}`;
  return day.location;
}

// ---------- Activities of a day's rows ----------

// A day's rows with each scenario box replaced by the rows of its open tabs.
export function openRows(rows: DayRow[]): Exclude<DayRow, { type: 'box' }>[] {
  return rows.flatMap((row) => {
    if (row.type !== 'box') return [row];
    return row.tracks.flatMap((track) => (track.active ? openRows(track.rows) : []));
  });
}

function activitiesOf(rows: DayRow[]): EnrichedActivity[] {
  return rows.flatMap((row) => (row.type === 'activity' ? [row.activity] : []));
}

// Same as activitiesOf, but also recurses into every scenario box's own tracks
// (unlike activitiesOf, which reads only the day's own rows) — for
// callers that need every Activity a day currently renders, e.g.
// mealOptions.ts's overlap-warning pool.
export function activitiesDeep(rows: DayRow[]): EnrichedActivity[] {
  return rows.flatMap((row) => {
    if (row.type === 'activity') return [row.activity];
    if (row.type === 'box') return row.tracks.flatMap((track) => activitiesDeep(track.rows));
    return [];
  });
}

// ---------- day map — a computed Google Maps embed for the day-list header's
// map button. Built from the same places already in day.rows/
// scenarioTracks, in that same chronological order, rather than a stored
// per-day map field (there's nowhere in the data model that would belong —
// it's entirely derivable from the Stay/Transit/Activity places already on
// the day, same as everything else buildDay computes). Uses the classic
// maps.google.com/maps?...&output=embed iframe form rather than the official
// (paid, key-gated) Maps Embed API — every stop here is plain text a person
// could type into Maps' own search box, and this trip's places.ts Places API
// key is deliberately restricted to Places API calls only, so this avoids
// both a second API to enable and a second key restriction to maintain. ----------

// The one place a Stay relation is classed as a day-edge boundary — shared by
// DayTimeline's row split and dayMap.ts's visit split so the two can't drift.
export function stayRowBoundary(
  row: Pick<StayRow, 'stay' | 'relation'>,
): 'checkout' | 'checkin' | null {
  const { relation } = row;
  // Boarding and getting off are moments among the day's plans, at their own
  // place; only the nights between are the day's edge.
  if (isOnboard(row.stay) && relation !== 'Staying') return null;
  if (relation === 'Check out') return 'checkout';
  if (relation === 'Check in' || relation === 'Staying') return 'checkin';
  return null; // 'Overnight'
}

// 'checkout'/'checkin' only when every entry agrees on it, else null.
function uniformBoundary(
  kinds: Array<'checkout' | 'checkin' | null>,
): 'checkout' | 'checkin' | null {
  if (kinds.every((kind) => kind === 'checkout')) return 'checkout';
  if (kinds.every((kind) => kind === 'checkin')) return 'checkin';
  return null;
}

function trackBoundaryKind(track: ScenarioTrack): 'checkout' | 'checkin' | null {
  if (!track.rows.length) return null;
  return uniformBoundary(
    track.rows.map((row) => (row.type === 'stay' ? stayRowBoundary(row) : null)),
  );
}

// A box is a stay boundary when the branch actually showing (its active track)
// is nothing but stay boundaries — the inactive tabs carry no rows at all, so
// they can't disagree.
function scenarioGroupBoundary(box: BoxRow): 'checkout' | 'checkin' | null {
  const active = box.tracks.filter((t) => t.active);
  if (!active.length) return null;
  return uniformBoundary(active.map(trackBoundaryKind));
}

function stayBoundaryKind(row: DayRow): 'checkout' | 'checkin' | null {
  if (row.type === 'stay') return stayRowBoundary(row);
  if (row.type === 'box') return scenarioGroupBoundary(row);
  return null;
}

// A Stay's check-in/check-out events are keyed to their own clock time (see
// stayEventKey above) so they sort into the day's rows wherever that falls —
// but rather than let an 11am formal checkout land after a 6:30am departure,
// or a mid-afternoon check-in land ahead of an 8am breakfast, checkout always
// sorts first and check-in always last: each reads as "leaving here"/"staying
// here tonight" context for the day rather than a scheduled event competing
// with the timeline between them. A 'Staying' night (no check-in/check-out
// event today) reads the same way as check-in — "this is where tonight ends
// up" — so it groups with check-in rather than sitting wherever its
// synthetic dayStart anchor (stayEventKey) would otherwise sort it, which
// was always the very top of the day. Shared by the visible day list
// (DayTimeline) and the map queries (dayMap.ts's bookendedRuns — so the
// computed map's last stop is always tonight's actual lodging, not wherever
// check-in's raw timestamp happened to sort).
//
// A scenario-tabs group whose every candidate track's own same-day content
// is nothing but a Stay boundary (e.g. a night whose lodging itself differs
// per scenario — Denali Princess Wilderness Lodge vs. Talkeetna Alaskan
// Lodge, both checking out the same morning) carries no real per-scenario
// *activity* content for this date at all; it exists purely to answer "which
// hotel did you wake up in / go to sleep in," so it deserves this same
// treatment too. The map queries in dayMap.ts (buildDayVisits) read the day's
// laid-out rows through this same split, so the map agrees with the list.
export function splitOutStayBoundaries(rows: DayRow[]): {
  checkOuts: DayRow[];
  rest: DayRow[];
  checkIns: DayRow[];
} {
  const checkOuts = rows.filter((row) => stayBoundaryKind(row) === 'checkout');
  const checkIns = rows.filter((row) => stayBoundaryKind(row) === 'checkin');
  const rest = rows.filter((row) => !checkOuts.includes(row) && !checkIns.includes(row));
  return { checkOuts, rest, checkIns };
}

// A container's rows in the order the timeline lays them out: stay check-outs
// first, check-ins last.
export function flattenStayBoundaries(rows: DayRow[]): DayRow[] {
  const { checkOuts, rest, checkIns } = splitOutStayBoundaries(rows);
  return [...checkOuts, ...rest, ...checkIns];
}

// Google caps this URL at 9 waypoints — a hard ceiling on this URL scheme,
// not a raisable quota (the paid Directions/Routes API allows more, but
// costs a second billed API and a key that can't stay Places-only, the same
// trade-off already rejected for the map embed, mapEmbedUrls in dayMap.ts). Confirmed by hand: a
// 10th waypoint gets silently dropped rather than rejected, so exceeding
// this is a real, silent content bug, not just a theoretical one. Google's
// own docs describe a lower 3-waypoint ceiling specific to mobile browsers,
// but that tier doesn't apply here in practice — tapping this link on a
// phone launches the native Maps app by default (verified by hand), which
// gets the same 9-waypoint allowance as desktop.
export const MAX_ROUTE_WAYPOINTS = 9;

export interface RouteStop {
  label: string;
  // Only a place with a resolved id is ever a stop (a bare label goes to
  // Google's text search, which can resolve it anywhere — see dayMap.ts's
  // `resolved`).
  placeId: string;
}

// A stop's routable identity: its label (a Directions URL's origin/
// destination/waypoints are text, with the id supplementing each via the
// matching *_place_id parameter) plus its id. Null for a place with no
// resolved id.
export function routeStop(place: Place): RouteStop | null {
  if (!place.id) return null;
  // A city via steered by a road point goes to Google Maps as that spot, with no id.
  const point = parseRoadPoint(place.id);
  return point
    ? { label: `${point.lat},${point.lng}`, placeId: '' }
    : { label: place.label, placeId: place.id };
}

// Whether a transit row/event of this phase belongs on the map — the one
// gate transitRowPlace and dayMap.ts's visits both read. A route stage always
// does. A routed drive's own from/to are usually general places (a whole city
// or park — "Anchorage", "Denali National Park"), not a point worth routing
// or pinning, so every map-shaped reader — the day's visits (dayMap.ts: the
// map embed, directions links, sidebar markers/route line)
// and DayTimeline's per-row travel lines — leaves its Depart/Arrive out
// unless the Transit opts in via showEndpointsOnMap (e.g. a loop that starts
// and ends at one specific depot). The selected variant's waypoints/vias and
// the real places around the drive carry the map instead. An unrouted
// Transit (a flight, a shuttle) keeps its endpoints: those name one exact
// point.
export function transitPhaseOnMap(
  transit: Pick<Transit, 'routeId' | 'showEndpointsOnMap'>,
  phase: 'depart' | 'arrive' | 'stage',
): boolean {
  return phase === 'stage' || !transit.routeId || Boolean(transit.showEndpointsOnMap);
}

// A row the map doesn't number is a flat line, and a flat line never opens, so it can't
// hold what only an open card shows: a booking, packages, or a traveler list. Flat are a
// routed drive without showEndpointsOnMap, an activity with no place and no candidates,
// and a meal candidate with no place. The one check every way of saving an entry
// (edit forms, import, chat edit, day plans) goes through; null when it's fine.
export function flatRowProblem(entry: Activity | Transit): string | null {
  const ways = ' Remove them, or give the row a place on the map.';
  const holds = (e: Pick<Activity, 'bookingId' | 'packages' | 'travelers'>) =>
    Boolean(e.bookingId || e.packages?.length || e.travelers?.length);
  if ('departsAt' in entry) {
    return !transitPhaseOnMap(entry, 'depart') && holds(entry)
      ? `${entry._id} is a routed drive shown as a flat row, which can't hold a booking, packages or travelers. Remove them, or turn on showEndpointsOnMap so its ends sit on the map.`
      : null;
  }
  if (entry.options?.length) {
    const bare = entry.options.find((o) => !o.place && o.bookingId);
    return bare
      ? `${entry._id}: a meal option with no place is a flat row, which can't hold a booking.${ways}`
      : null;
  }
  return !entry.place && holds(entry)
    ? `${entry._id} has no place, so it's a flat row, which can't hold a booking, packages or travelers.${ways}`
    : null;
}

// The real-world place a transit row's own stop names: a Depart's from, an
// Arrive's to, or a route stage's own Place. A stage's Place (stage.place) is
// built once, in stageTimesForVariant, alongside the stage itself — so it's
// already reference-stable across renders here, with no per-call synthesis or
// caching needed. Consumers like DayTimeline's TravelInfoControl rely on that
// stability to skip unnecessary re-renders. (A live day only carries the
// selected route variant's stages — see layoutDay.)
// transitRowStop is that place unconditionally; transitRowPlace is null for
// a routed drive's Depart/Arrive unless the Transit opts in
// (transitPhaseOnMap), so the travel lines, and the day total made from them,
// skip past it the same way the day's map does.
function transitRowStop(row: TransitRow): Place {
  if (row.phase === 'stage') return row.stage.place;
  return row.phase === 'depart' ? row.transit.from : row.transit.to;
}

export function transitRowPlace(row: TransitRow): Place | null {
  return transitPhaseOnMap(row.transit, row.phase) ? transitRowStop(row) : null;
}

// A day's stops/rows are frequently interspersed with ones that resolve to
// no real Google place id — e.g. a routed drive's own Depart/Arrive, which
// transitRowPlace leaves out unless the Transit opts in. The day list's
// travel lines (rowHop) walk past rows like that to find the next one
// that DOES name a real place, so a placeless row never dead-ends the
// pairing of its real neighbors. `isStop` says which rows it stops at: the
// resolvable ones, and any the walk mustn't pass.
export function findNextResolvableStop<T>(
  items: T[],
  fromIndex: number,
  isStop: (item: T) => boolean,
): T | undefined {
  for (let j = fromIndex + 1; j < items.length; j++) {
    if (isStop(items[j])) return items[j];
  }
  return undefined;
}

const MAPS_TRAVEL_MODE: Record<TravelMode, string> = {
  DRIVE: 'driving',
  WALK: 'walking',
  BICYCLE: 'bicycling',
  TRANSIT: 'transit',
};

export function buildDirectionsUrl(
  // Null starts from wherever the reader is.
  origin: RouteStop | null,
  destination: RouteStop,
  waypoints: RouteStop[],
  mode: TravelMode = 'DRIVE',
): string {
  const params = new URLSearchParams({
    api: '1',
    destination: destination.label,
    travelmode: MAPS_TRAVEL_MODE[mode],
  });
  if (origin) {
    params.set('origin', origin.label);
    if (origin.placeId) params.set('origin_place_id', origin.placeId);
  }
  if (destination.placeId) params.set('destination_place_id', destination.placeId);
  if (waypoints.length) {
    params.set('waypoints', waypoints.map((stop) => stop.label).join('|'));
    // Google matches the ids to the waypoints by position, so they go only when
    // every waypoint has one.
    if (waypoints.every((stop) => stop.placeId))
      params.set('waypoint_place_ids', waypoints.map((stop) => stop.placeId).join('|'));
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

// ---------- day map markers — every real-world place resolvable for a day,
// one entry per unique Google Place id, each carrying every Stay/Transit/
// Activity entity that names it (so a marker click can open the right
// card(s)), plus a routed Transit's own via/waypoint stages — unlike
// mapEmbedUrls/routeUrls (dayMap.ts), which skip stages (that keyless
// embed can't route through waypoints reliably), DayMapSidebar draws a real
// Polyline through each place's own resolved coordinates, so the actual
// route stages belong on it. `rowKey` on the stay/transit/transit-stage
// variants is the day-list row's own `key`. A place with no real Google Place id (a Transit's
// bare city-level from/to, a cruise ship mid-voyage, an unresolved via) is
// dropped: a marker needs real coordinates (placeCoordinates.ts resolves
// those from the id), unlike a Directions URL, which can still route
// through a bare label. ----------

export type DayMapPlaceRef =
  | { kind: 'stay'; entity: EnrichedStay; relation: StayRelation; rowKey: string }
  | { kind: 'transit'; entity: EnrichedTransit; phase: 'depart' | 'arrive'; rowKey: string }
  | {
      kind: 'transit-stage';
      entity: EnrichedTransit;
      stage: RouteStage;
      stageIndex: number;
      rowKey: string;
    }
  | {
      kind: 'port';
      entity: EnrichedStay;
      call: PortCall;
      phase: 'arrive' | 'depart';
      rowKey: string;
    }
  | { kind: 'activity'; entity: EnrichedActivity };

export interface DayMapPlaceStop {
  place: Place;
  refs: DayMapPlaceRef[];
}

// A single chronological occurrence of a place — unlike DayMapPlaceStop,
// never deduped against another occurrence of the same place. See
// mapRouteNodes (dayMap.ts) for why the route line needs this instead of
// dedupeDayMapPlaceStops' deduped stops.
export interface DayMapRouteNode {
  place: Place;
  ref: DayMapPlaceRef;
  order: number; // when the visit happens (orderInstant, ms)
  at: string; // the visit's wall-clock time, on the place's own clock
  offDay?: boolean; // no row on this day (see dayMap.ts's OffDay)
}

// Collapses mapRouteNodes' own chronological node list down to one stop per
// place id — a separate function because DayMapSidebar also needs the undeduped
// list for its route line.
export function dedupeDayMapPlaceStops(nodes: readonly DayMapRouteNode[]): DayMapPlaceStop[] {
  const byPlaceId = new Map<string, DayMapPlaceStop>();
  for (const { place, ref } of nodes) {
    // mapRouteNodes only ever pushes a node once place.id is truthy.
    const placeId = place.id as string;
    const existing = byPlaceId.get(placeId);
    if (existing) existing.refs.push(ref);
    else byPlaceId.set(placeId, { place, refs: [ref] });
  }
  return [...byPlaceId.values()];
}

// The row-identity scheme for a day-list row: its drag id, the ends of its
// travel-mode override's segmentKey (see reorder.ts's buildDragMeta, which
// DayTimeline.tsx must match exactly), and what its card and map pin are called
// (dayMap.ts's mapRefRowId).
export function stayNodeKey(stayId: string, date: string): string {
  return `stay-${stayId}-${date}`;
}

export function transitBoundaryKey(transitId: string, phase: 'depart' | 'arrive'): string {
  return `transit-${transitId}-${phase}`;
}

export function activityNodeKey(activityId: string): string {
  return `activity-${activityId}`;
}

// A route stage is keyed by its Transit and its position among the selected
// variant's stages, so any walk of the day's refs can reproduce it.
export function stageNodeKey(transitId: string, stageIndex: number): string {
  return `stage-${transitId}-${stageIndex}`;
}

// A ship call's row: one per end of the call, by which end and when, so a call
// ending the minute the next begins keeps both rows apart.
export function portCallNodeKey(stayId: string, phase: 'arrive' | 'depart', at: string): string {
  return `port-${stayId}-${phase}-${at}`;
}

// A TravelModeOverride's own segmentKey: two adjacent rows' own node keys
// (see stayNodeKey/transitBoundaryKey/activityNodeKey above), joined so
// listHops.ts, which names every leg, and whoever reads a choice back always
// agree on the same string.
export function segmentKey(fromKey: string, toKey: string): string {
  return `segment:${fromKey}->${toKey}`;
}

// A day's data-only frame — see DayFrame. Everything about what the day
// CONTAINS (its rows, scenario tabs, header, map) is derived per selection by
// buildLiveDays.
function buildDayFrame(
  date: string,
  legs: Leg[],
  legDateRanges: Map<string, DateRange | null>,
  stays: EnrichedStay[],
  transits: EnrichedTransit[],
  notes: NoteIndex,
): DayFrame | null {
  // A date that falls inside two legs' computed ranges at once (e.g. a
  // same-day handoff, one leg's checkout and the next leg's departure both
  // landing on it) still carries every entity from every leg that claims the
  // date — nothing here is dropped. Only the day's own *identity* (its
  // `leg`, used for LegDialog's day list and default location) resolves to
  // whichever leg sorts first in legs' own authored order — there's no
  // boundary field left to disambiguate that with.
  const legsForDate = legs.filter((l) => {
    const range = legDateRanges.get(l._id);
    return range && range.startDate <= date && date <= range.endDate;
  });
  const leg = legsForDate[0];
  if (!leg) return null;
  const legIds = new Set(legsForDate.map((l) => l._id));

  const dayStart = `${date}T00:00`;
  const dayEnd = `${addDaysStr(date, 1)}T00:00`;

  return {
    date,
    dateLabel: formatDateLabel(date),
    leg,
    legIds: [...legIds],
    stays: stays.filter((s) => legIds.has(s.legId) && stayOverlapsDay(s, dayStart, dayEnd)),
    // A Transit belongs to the single day it departs (transitDepartsOnDay).
    transits: transits.filter((t) => legIds.has(t.legId) && transitDepartsOnDay(t, date)),
    earlierTransits: transits.filter(
      (t) =>
        legIds.has(t.legId) &&
        dateOnly(t.departsAt) < date &&
        !!t.arrivesAt &&
        dateOnly(t.arrivesAt) >= date,
    ),
    nextDayTransits: transits.filter(
      (t) => legIds.has(t.legId) && transitDepartsOnDay(t, addDaysStr(date, 1)),
    ),
    notes: notesForDay(notes, date),
  };
}

// ---------- Route resolution — Route (public/data/routes.json) is reference
// data a Transit merely points at via routeId/routeVariant (see
// data-model.html); nothing here is stored back onto the Transit itself.
// A variant's places[] is a real, physically-ordered sequence — unlike
// Activity, nothing about a place entry has (or could have) its own
// timestamp, so array order is the correct and only encoding of "which
// place comes before which"; each entry's own calculated travel.minutes (the
// drive time from whichever place came before it) plus a waypoint's stop
// time is what turns that order into actual estimated clock times, in
// stageTimesForVariant (above). Every
// entry always resolves to a real geo-point (place.id, or coordinates as
// the fallback — see validateRoutes, below) and carries a kind of
// 'waypoint' (a real, individually-resolvable stop) or 'via' (a
// pass-through/steering point, no stop). stages keeps every entry, in that
// same sequence, reduced to label/note/key.
//
// A Route with only one variant ("the only practical route") is never a real
// choice, so resolveTransitRoute still exposes every variant (never just the
// one transit.routeVariant names) — the route-variant tabs are what decide
// whether that's worth a tab group (2+ variants, e.g. the New vs. Old Glenn
// Highway) or nothing at all (1, its stages just render plain).
//
// Which Activities a drive passes is a fact about this trip's timing, not
// something Route (reusable, dateless reference data) should ever point back
// at — so it's found by time, never by a stored link. An Activity starting
// exactly at departsAt happens before leaving (it sorts ahead of Depart, see
// timeline.ts's tieBreak), so startsAfterDeparture below is strictly after departsAt.
//
// A routed drive's arrivesAt is null until buildTripView fills in the walk's
// resolved arrival, so activityFallsWithinTransit needs an enriched Transit; the
// walk's own candidates can't depend on an arrival it hasn't computed yet, so
// they're everything after departsAt and the walk stops consuming them once it
// arrives. Both read times the way the day list orders them (orderInstant), so
// the walk and the "during transit" warning agree on what's after leaving.
const sameBranch = (activity: Activity, other: Pick<Activity, 'legId' | 'scenarioId'>) =>
  activity.legId === other.legId && activity.scenarioId === other.scenarioId;

function startsAfterDeparture(activity: Activity, transit: Transit, clock: DriveClock): boolean {
  return (
    sameBranch(activity, transit) && !!activity.startAt && clock.startOf(activity) > clock.departsMs
  );
}

// The times the overlap checks compare: an arrival on the zone it was reached on,
// read the way the drive clock above reads a start and a departure.
const arriveInstant = (transit: EnrichedTransit, clock: TripClock) =>
  transit.arrivesAt
    ? orderInstant({ at: transit.arrivesAt, zone: transit.arrivesZone }, clock)
    : null;

// An Activity's [start, end] as instants: its start plus how long it runs.
function spanInstants(
  activity: Activity,
  clock: TripClock,
  selectedMeals?: ReadonlyMap<string, MealOption>,
): [number, number] {
  const start = startInstant(activity, clock);
  return [start, start + (activityDurationMinutes(activity, selectedMeals) ?? 0) * 60_000];
}

function activityFallsWithinTransit(
  activity: Activity,
  transit: EnrichedTransit,
  clock: TripClock,
): boolean {
  if (!activity.startAt || !sameBranch(activity, transit)) return false;
  const start = startInstant(activity, clock);
  const arrives = arriveInstant(transit, clock);
  return start > departInstant(transit, clock) && arrives !== null && start < arrives;
}

function routeWalkCandidates(transit: Transit, activities: Activity[], clock: DriveClock) {
  return activities
    .filter((a) => startsAfterDeparture(a, transit, clock))
    .map((a) => ({ a, start: clock.startOf(a) }))
    .sort((x, y) => x.start - y.start)
    .map(({ a }) => a);
}

// The reverse direction from activityFallsWithinTransit: a Transit's own
// departsAt lands inside the Activity's own startAt–(startAt+duration)
// range, meaning the transit is scheduled to leave partway through the
// activity rather than the activity starting mid-drive — e.g. a
// drag-and-drop reorder (see reorder.ts) landing an Activity's block on top
// of an already-fixed departure time. Unlike activityFallsWithinTransit,
// this isn't exempted for meals at this function's own call site below: a
// meal reached mid-drive is a normal stop, but a departure scheduled
// mid-meal is a real risk of missing it, not something to wave off the same
// way — so this uses activityDurationMinutes' meal-format estimate too, not
// just an explicit durationMinutes.
function transitDepartsDuringActivity(
  activity: Activity,
  [startMs, endsMs]: [number, number],
  transit: Transit,
  clock: TripClock,
): boolean {
  if (!sameBranch(activity, transit)) return false;
  const departs = departInstant(transit, clock);
  return departs >= startMs && departs < endsMs;
}

// An Activity may land inside a Transit's own span — events happen along a
// route, even though they usually cluster before departure or after arrival
// — but it's unusual enough to be flagged: the route walk folds its time in
// (stageTimesForVariant), and this surfaces it as a visible warning on the
// row, so it's seen rather than silently absorbed. For a routed drive the
// span ends at the walk's resolved arrival, so this needs enriched Transits.
// Checks both overlap directions; only the "activity starts mid-drive" one
// is exempted for meals (its own call site, below). `departsMidActivity`
// tells the call site which direction matched, since the two read very
// differently as a warning message ("happening during this drive" vs.
// "this transit leaves before you're done").
function transitOverlapFor(
  activity: Activity,
  transits: EnrichedTransit[],
  exemptMealFromMidDrive: boolean,
  clock: TripClock,
  selectedMeals?: ReadonlyMap<string, MealOption>,
): { transit: EnrichedTransit; departsMidActivity: boolean } | null {
  // The Activity's own span is the same for every Transit compared against
  // it, so it's worked out once here rather than per pair. No startAt or no
  // duration means there's no span for a departure to land inside.
  const minutes = activity.startAt ? activityDurationMinutes(activity, selectedMeals) : null;
  const span = minutes != null ? spanInstants(activity, clock, selectedMeals) : null;
  const departing = span
    ? transits.find((t) => transitDepartsDuringActivity(activity, span, t, clock))
    : undefined;
  if (departing) return { transit: departing, departsMidActivity: true };
  if (exemptMealFromMidDrive) return null;
  const containing = transits.find((t) => activityFallsWithinTransit(activity, t, clock));
  return containing ? { transit: containing, departsMidActivity: false } : null;
}

// The port-call check's "startAt plus its own (possibly zero) length" moment,
// on the wall clock its all-aboard test compares.
function spanEnd(
  startAt: string,
  activity: Pick<Activity, '_id' | 'durationMinutes' | 'mealType' | 'diningFormat' | 'options'>,
  selectedMeals?: ReadonlyMap<string, MealOption>,
): string {
  return addMinutesIso(startAt, activityDurationMinutes(activity, selectedMeals) ?? 0);
}

// diningFormat 'included-with-activity' is the explicit "this overlap is
// correct, not a scheduling mistake" signal — includedIn names exactly
// which Activity it's bundled into, so only that specific pairing is
// exempted, not every overlap this Activity happens to have.
// The id of the activity a Ref points at, or null when it points at anything else.
export function activityRefId(ref: Ref | null | undefined): string | null {
  return ref && 'entity' in ref && ref.entity === 'activity' ? ref.id : null;
}

function isIncludedWithActivity(activity: Activity, other: Activity): boolean {
  return (
    activity.diningFormat === 'included-with-activity' &&
    activityRefId(activity.includedIn) === other._id
  );
}

// Two Activities aren't supposed to occupy the same moment on the same
// leg/scenario branch at all — most often a meal authored as its own
// Activity that actually happens during another one (a packed lunch eaten
// mid-hike), which belongs modeled as diningFormat 'included-with-activity'
// + includedIn pointing at that Activity instead of quietly overlapping it.
// Only real-timed Activities can be compared — a fuzzy timeLabel-only one
// has no span to check. Spans are instants (spanInstants), so two Activities
// on different clocks compare by real time. A null-duration side
// (activityDurationMinutes' own "point-in-time" case) is treated as zero-width,
// so it still flags landing inside the other's span without a made-up length.
function activityOverlapFor(
  activity: Activity,
  activities: Activity[],
  clock: TripClock,
  selectedMeals?: ReadonlyMap<string, MealOption>,
): Activity | null {
  if (!activity.startAt) return null;
  // Worked out once for `activity`; a candidate's only once it's comparable
  // (timed, same leg/scenario branch).
  const [start, end] = spanInstants(activity, clock, selectedMeals);
  return (
    activities.find((other) => {
      if (other._id === activity._id || !other.startAt || !sameBranch(activity, other)) {
        return false;
      }
      const [otherStart, otherEnd] = spanInstants(other, clock, selectedMeals);
      return (
        start < otherEnd &&
        otherStart < end &&
        !isIncludedWithActivity(activity, other) &&
        !isIncludedWithActivity(other, activity)
      );
    }) ?? null
  );
}

// Overlaps only ever exist within one leg + scenario branch (every check
// above requires matching legId and scenarioId), so buildTripView compares
// each Activity against just its own branch's Activities/Transits instead of
// the whole trip's — turning an every-activity-against-everything scan into
// one over small per-branch buckets.
const overlapBranchKey = (e: { legId: string; scenarioId: string | null }): string =>
  `${e.legId}\u0000${e.scenarioId ?? ''}`;

function overlapPoolsByBranch(
  activities: Activity[],
  transits: EnrichedTransit[],
): (activity: Activity) => { activities: Activity[]; transits: EnrichedTransit[] } {
  const pools = new Map<string, { activities: Activity[]; transits: EnrichedTransit[] }>();
  const poolFor = (key: string) => {
    let pool = pools.get(key);
    if (!pool) pools.set(key, (pool = { activities: [], transits: [] }));
    return pool;
  };
  for (const a of activities) poolFor(overlapBranchKey(a)).activities.push(a);
  for (const t of transits) poolFor(overlapBranchKey(t)).transits.push(t);
  return (activity) => poolFor(overlapBranchKey(activity));
}

// The two overlap-warning strings shown on an Activity's row — computed once
// per Activity at page load (buildTripView, no overrides: each still-open
// meal reads as its first candidate's format) and recomputable later against
// whichever MealOption candidates are actually live-selected right now (the
// meal row's own tabs), the same "live" pattern resolveTransitRoute already
// uses for route-variant tabs. A meal's picked format changes how long it
// runs, which can flip whether it actually overlaps a nearby Transit/Activity.
export function overlapWarningsFor(
  activity: Activity,
  activities: Activity[],
  transits: EnrichedTransit[],
  clock: TripClock,
  selectedMeals?: ReadonlyMap<string, MealOption>,
): string[] {
  const overlappingTransit = transitOverlapFor(
    activity,
    transits,
    Boolean(activity.mealType),
    clock,
    selectedMeals,
  );
  const overlappingActivity = activityOverlapFor(activity, activities, clock, selectedMeals);
  return [
    overlappingTransit
      ? overlappingTransit.departsMidActivity
        ? `${overlappingTransit.transit.from.label} departs before this ends.`
        : `During transit: ${transitRouteLabel(overlappingTransit.transit)}`
      : null,
    overlappingActivity ? `Overlaps with "${activityHeadline(overlappingActivity)}".` : null,
  ].filter((warning): warning is string => warning !== null);
}

// Everything an Activity's row warns about: overlapping a transit or another
// activity, or being ashore outside the ship's time in port. One list, so a
// new kind of warning is added here once and every reader (the row, the
// "needs attention" filter) picks it up.
export function activityWarnings(
  activity: Activity,
  activities: Activity[],
  transits: EnrichedTransit[],
  stays: Pick<Stay, 'portCalls' | 'checkInAt' | 'checkOutAt'>[],
  clock: TripClock,
  selectedMeals?: ReadonlyMap<string, MealOption>,
): string[] {
  const portCall = portCallWarningFor(activity, stays, selectedMeals);
  return [
    ...overlapWarningsFor(activity, activities, transits, clock, selectedMeals),
    ...(portCall ? [portCall] : []),
  ];
}

export const portCallAt = (call: PortCall) => call.arrivesAt ?? call.departsAt ?? '';

// The stays an activity can be judged against: a stay that belongs to another
// scenario branch isn't where it happens.
export function staysInScope<S extends Pick<Stay, 'scenarioId'>>(
  stays: S[],
  activity: Pick<Activity, 'scenarioId'>,
): S[] {
  return stays.filter(
    (s) => !activity.scenarioId || !s.scenarioId || s.scenarioId === activity.scenarioId,
  );
}

// The stops a cruise makes on `date`: any port call that arrives or leaves
// that day — or is under way across it (an overnight stop) — from whichever
// stay holds it, in the order the ship reaches them.
export function portCallsOn(stays: Pick<Stay, 'portCalls'>[], date: string): PortCall[] {
  return stays
    .flatMap((s) => s.portCalls ?? [])
    .filter((call) => {
      const days = [call.arrivesAt, call.departsAt].flatMap((at) => (at ? [dateOnly(at)] : []));
      return days.includes(date) || (days.length === 2 && days[0] < date && date < days[1]);
    })
    .sort((a, b) => portCallAt(a).localeCompare(portCallAt(b)));
}

// The port the ship lies at, `at` (a wall-clock time) falling inside its
// call: ashore is possible then, from its dock. null at sea, or at a call
// without both ends printed (no time says how long it lies there).
export function portCallUnderway(stay: Pick<Stay, 'portCalls'>, at: string): PortCall | null {
  return (
    (stay.portCalls ?? []).find(
      (c) =>
        c.kind === 'port' && !!c.arrivesAt && !!c.departsAt && c.arrivesAt < at && at < c.departsAt,
    ) ?? null
  );
}

// An activity ashore — one at a real, resolved place — has to fit the ship's
// time at the stop it happens during: not before the ship arrives, not past
// all aboard, and not at all at a stop the ship only cruises past. The stop
// is the one under way when the activity starts, else the last to arrive
// before it, else the day's first one ashore is possible at (before the ship gets anywhere).
// Only while aboard: ashore before boarding or after leaving the ship is the
// day's own. An activity with no place is aboard (dinner onboard), and one at
// a scenic stop's own place is seen from the deck (glacier viewing), so
// neither is checked; one at a port's own place is ashore at that port. A
// meal still choosing is where, and as long as, its selected candidate is.
// A ship venue that has a real place id must set `onboard` on its Place to be
// skipped — a place id alone means ashore, by design (no trip data has one yet).
// Likewise a resolved place that isn't the day's stop is judged against the
// stop it happens during, not matched to a port by place: an activity ashore
// during a call is in that port, so naming it is deliberate, not a mix-up.
// Times compare by wall clock, as stayTimingProblems' inside-the-stay check
// does: an activity ashore is on its port's clock (restated there when its
// booking states another), and a cruise starts and ends at different ports
// while only one lodging zone is stored.
export function portCallWarningFor(
  activity: Pick<
    Activity,
    | '_id'
    | 'startAt'
    | 'place'
    | 'clockZone'
    | 'durationMinutes'
    | 'mealType'
    | 'diningFormat'
    | 'options'
  >,
  stays: (Pick<Stay, 'portCalls' | 'checkInAt' | 'checkOutAt'> &
    Partial<Pick<Stay, 'lodging' | 'onboard' | 'clockZone'>>)[],
  selectedMeals?: ReadonlyMap<string, MealOption>,
): string | null {
  const place = activity.place ?? selectedMeals?.get(activity._id)?.place;
  if (!activity.startAt || !place?.id || place.onboard) return null;
  // On the port's clock even when the booking states another (clockZone).
  const start = onPlaceClock(activity.startAt, activityZone(activity), place.timeZone);
  const placeId = place.id;
  for (const stay of stays) {
    // Inside the cruise in real time when the stay states its own clock
    // (clockZone); by wall clock otherwise, as stayTimingProblems reads it.
    const ashore = { at: start, zone: place.timeZone ?? null };
    const zone = bookingZone(stay.clockZone, null);
    if (
      !stay.portCalls?.length ||
      compareTimes(ashore, { at: stay.checkInAt, zone }) < 0 ||
      compareTimes(ashore, { at: stay.checkOutAt, zone }) > 0
    ) {
      continue;
    }
    const calls = portCallsOn([stay], dateOnly(start));
    if (!calls.length) continue;
    // Of several calls at this place on the day, the one the activity falls in,
    // else the latest to have arrived, else the earliest.
    const here = calls.filter((c) => c.place.id === placeId);
    const atStop =
      here.find(
        (c) => (!c.arrivesAt || c.arrivesAt <= start) && (!c.departsAt || start < c.departsAt),
      ) ??
      here.filter((c) => portCallAt(c) <= start).at(-1) ??
      here[0];
    if (atStop?.kind === 'scenic') continue;
    // Before the ship reaches any stop, the first one it can be ashore at —
    // a scenic first stop isn't, so it can't make an earlier activity wrong.
    const call =
      atStop ??
      calls.filter((c) => portCallAt(c) <= start).at(-1) ??
      calls.find((c) => c.kind !== 'scenic');
    if (!call) continue;
    // Past this stop's all-aboard with another still to come, the ship is at
    // sea between the two: nothing says where this activity is, so say nothing.
    if (
      !atStop &&
      call.departsAt &&
      start >= call.departsAt &&
      calls.some((c) => portCallAt(c) > start)
    ) {
      continue;
    }
    const where = call.place.label;
    // A scenic stop that's already over (and the last of the day) leaves the
    // ship somewhere unnamed at sea: it isn't "cruising past" it any more.
    if (call.kind === 'scenic' && call.departsAt && start >= call.departsAt) continue;
    if (call.kind === 'scenic') return `The ship is cruising past ${where} — no going ashore.`;
    if (call.arrivesAt && start < call.arrivesAt) {
      return `Starts before the ship arrives in ${where} at ${formatTime(call.arrivesAt)}.`;
    }
    if (call.departsAt && start >= call.departsAt) {
      return `Starts after all aboard in ${where} at ${formatTime(call.departsAt)}.`;
    }
    if (call.departsAt && spanEnd(start, activity, selectedMeals) > call.departsAt) {
      return `Ends after all aboard in ${where} at ${formatTime(call.departsAt)}.`;
    }
  }
  return null;
}

// Every place entry must carry a kind of 'waypoint' or 'via' (never a bare
// "you're now on Highway X" placeholder — that belongs in the variant's own
// label), resolve to a real geo-point: place.id, or coordinates only as the
// fallback for the rare point Google's Places index has no entry for — never
// a bare label with neither (see data-model.html's Route entity) — and carry
// a non-negative travel.minutes (plus, when set, a non-negative stop
// durationMinutes). This isn't a style rule: this trip's data
// once reused the same whole-highway Place ID as a place entry on two Route
// documents covering different 100+-mile stretches of the same highway, and
// because a place entry's place feeds straight into a live geocoder/
// Directions URL (mapEmbedUrls, routeUrls in dayMap.ts), that silently sent a
// real "open in Google Maps" link on an 8-hour detour. The non-negative
// minutes checks guard a second, subtler way order could break: a
// route is an ordered list — stageTimesForVariant (above) always walks it in
// that authored order — but each stage's own
// computed key still gets sorted alongside every other event in the day by
// buildTimeline. That sort only ever preserves the places list's authored
// order because non-negative minutes keep stageTimesForVariant's running
// clock non-decreasing as it walks places[] (every stage is read on the
// departure's zone, so their instants rise with it); a negative value
// would make a stage's key land earlier than the one before it, and the
// sort would then actually reorder it out of its authored position. Checked
// once at load time, same reasoning as validateActivityTiming above: a bad
// place entry should fail loudly here, not silently mis-route — or
// misorder — someone in the field.
const PLACE_KINDS = new Set(['waypoint', 'via']);

// The default variant for any routed Transit — the one it follows when it
// names no valid variant, and the one the edit UI picks when a route is first
// chosen.
export const DEFAULT_ROUTE_TONE = 'direct';

// Every Route has exactly one direct variant, and it has no vias: the direct
// variant IS the default path, and a via exists only to steer routing off
// that default (an Old Glenn Highway, say) — so vias belong on the other
// variants. Waypoints (real stops) are fine on it. Shared by validateRoutes
// (load time) and the route editor's applyRouteForm, so both enforce the
// same rule; null when the route satisfies it.
export function directVariantProblem(route: Pick<Route, 'variants'>): string | null {
  const direct = route.variants.filter((v) => v.tone === DEFAULT_ROUTE_TONE);
  if (direct.length !== 1) {
    return `Needs exactly one '${DEFAULT_ROUTE_TONE}' variant (has ${direct.length}).`;
  }
  if (direct[0].places.some((p) => p.kind === 'via')) {
    return `The '${DEFAULT_ROUTE_TONE}' variant can't have vias — put them on another variant.`;
  }
  return null;
}

// Every variant has an id, and no two in a route share one: a Transit points at a
// variant by it. Shared by validateRoutes (load time) and applyRouteForm, like
// directVariantProblem; null when the route satisfies it.
export function variantIdProblem(route: Pick<Route, 'variants'>): string | null {
  const seen = new Set<string>();
  for (const v of route.variants) {
    if (typeof v.id !== 'string' || !v.id) return 'Every variant needs an id.';
    if (seen.has(v.id)) return `Two variants share the id '${v.id}'.`;
    seen.add(v.id);
  }
  return null;
}

// The variant a drive follows: the one with this id, else the route's direct one
// (every Route has exactly one), never whichever happens to be first.
export function pickVariant<V extends { id: string; tone: string }>(
  variants: V[],
  id: string | null | undefined,
): V | undefined {
  return variants.find((v) => v.id === id) ?? variants.find((v) => v.tone === DEFAULT_ROUTE_TONE);
}

// The id of a route's direct variant — what a drive on the route defaults to.
export function directVariantId(route: Pick<Route, 'variants'> | null | undefined): string | null {
  return route?.variants.find((v) => v.tone === DEFAULT_ROUTE_TONE)?.id ?? null;
}

// Whether any of these variants is already the direct one — what the route
// editor checks before offering 'direct' to another variant.
export function hasDirectVariant(variants: Pick<RouteVariant, 'tone'>[]): boolean {
  return variants.some((v) => v.tone === DEFAULT_ROUTE_TONE);
}

export const isNonNegativeNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

function validateRoutes(routes: Route[]): void {
  const problems: string[] = [];
  for (const route of routes ?? []) {
    const directProblem = directVariantProblem({ variants: route.variants ?? [] });
    if (directProblem) problems.push(`${route._id}: ${directProblem}`);
    const idProblem = variantIdProblem({ variants: route.variants ?? [] });
    if (idProblem) problems.push(`${route._id}: ${idProblem}`);
    for (const variant of route.variants ?? []) {
      for (const place of variant.places ?? []) {
        const where = `${route._id} (${variant.tone}) place ${place.place?.label ?? place.label ?? '?'}`;
        if (!PLACE_KINDS.has(place.kind))
          problems.push(
            `${where}: kind must be 'waypoint' or 'via', got ${JSON.stringify(place.kind)}`,
          );
        if (!place.place?.id && !place.coordinates)
          problems.push(`${where}: no resolvable place.id or coordinates`);
        if (!isNonNegativeNumber(place.travel?.minutes)) {
          problems.push(
            `${where}: travel.minutes must be a non-negative number, got ${JSON.stringify(place.travel?.minutes)}`,
          );
        }
        if (place.durationMinutes !== undefined && !isNonNegativeNumber(place.durationMinutes)) {
          problems.push(
            `${where}: durationMinutes must be a non-negative number when set, got ${JSON.stringify(place.durationMinutes)}`,
          );
        }
      }
      if (!isNonNegativeNumber(variant.finalTravel?.minutes)) {
        problems.push(
          `${route._id} (${variant.tone}): finalTravel.minutes must be a non-negative number, got ${JSON.stringify(variant.finalTravel?.minutes)}`,
        );
      }
    }
  }
  if (problems.length) throw new Error(`Invalid Routes:\n${problems.join('\n')}`);
}

// A routed drive's own arrivesAt is resolved here per variant (see
// stageTimesForVariant) rather than trusted from the Transit's authored
// field — a real stop along the way (a lunch break with no fixed duration
// of its own, say) means the true arrival isn't known until the walk
// actually accounts for it. selectedId picks which variant's resolved
// arrival is read back as the Transit's own arrivesAt.
//
// `live`, when given, is what makes this callable a second way: not just
// once at page load (buildTripView, with no overrides — the model's own
// authored routeVariant and every meal's own stored/first-option format),
// but again at any later moment against whatever's actually selected in the
// live day view right now (a per-transit recompute driven by
// TripSelectionsContext) — a route tab switched to Scenic, a meal row
// switched to a slower sit-down format. Same walk either way; only which
// inputs it reads differ.
export function resolveTransitRoute(
  transit: Transit,
  routesById: Map<string, Route>,
  activities: Activity[],
  trip: TripClock,
  live: LiveRouteOverrides = {},
): ResolvedRouteInfo | null {
  if (!transit.routeId) return null;
  const route = routesById.get(transit.routeId);
  if (!route) return null;
  const clock = driveClock(transit, trip);
  const candidates = routeWalkCandidates(transit, activities, clock);
  // A drive that runs the route backwards walks each variant the other way.
  const reversed = isReverseDrive(route, transit);
  const variants: ResolvedRouteVariant[] = route.variants.map((v) => {
    const walked = stageTimesForVariant(
      reversed ? reverseVariant(v) : v,
      transit,
      candidates,
      clock,
      live.selectedMeals,
    );
    // Tabs read "Direct" / "Scenic"; a route with two of a tone tells them apart by label.
    const shared = route.variants.filter((o) => o.tone === v.tone).length > 1;
    const label = shared ? v.label : `${v.tone[0].toUpperCase()}${v.tone.slice(1)}`;
    return { id: v.id, tone: v.tone, label, ...walked };
  });
  if (!variants.length) return null;
  // A reader's pick that no longer names a variant (it was saved before an edit)
  // falls back to the transit's own variant.
  const livePick = variants.some((v) => v.id === live.routeVariant) ? live.routeVariant : undefined;
  const requestedId = livePick ?? transit.routeVariant;
  // Falls back to the direct variant (every Route has exactly one —
  // validateRoutes/applyRouteForm enforce directVariantProblem), never to
  // whichever variant is first in the array.
  const selected = pickVariant(variants, requestedId) as ResolvedRouteVariant;
  const selectedId = selected.id;
  return {
    variants,
    selectedId,
    resolvedArrivesAt: selected.arrivesAt,
    resolvedArrivesZone: selected.arrivesZone,
  };
}

// ---------- Budget — a computed view over every booking already in the
// model (Leg/Stay/Transit/Activity), sliced by Leg, Day, and Traveler.
// Nothing new is stored: every number below is derived from booking.status/
// pricing plus, for the spent/pending split, each price line's own payable
// (see data-model.html).

// The reader's local calendar date. Model code takes `today` as an argument; the app's
// edges call this, and isTodayOn for a trip with no zones.
export function todayDateStr(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// How long until this device's clock reaches its next local midnight, when
// todayDateStr turns over. Counted on the local calendar, so a daylight-saving
// night is 23 or 25 hours long, not 24.
export function msUntilNextMidnight(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime();
}

// Each priced line of a booking sorts into one bucket:
//  - 'spent'     — booked and paid: no payable (paid when booked — a
//                  campsite fee, a ferry ticket), a due date that's passed,
//                  or an at-the-property charge whose day has come (even on
//                  a requested or planning booking, unless cancelled).
//  - 'pending'   — booked, but still owed: due at the property on a day
//                  still ahead, or by a date still ahead.
//  - 'estimated' — not booked yet, but carries a real cost guess.
// A requested booking (sent, not yet confirmed) is all 'pending': the money
// is committed, but nothing is settled until the confirmation arrives.
// A booking with no price is 'unplanned' — nothing to sum, just a count of
// "still needs a number" — and a cancelled one contributes nothing.
export function lineBucket(
  payable: Payable | undefined,
  booking: Pick<Booking, 'status'>,
  date: string | null,
  today: string,
): BudgetLine['bucket'] {
  // Charged at the property: once check-in day has come it has been paid,
  // whatever the booking's status (a cancelled one never gets this far). This
  // is deliberate even for a 'planning' booking: the fee is settled in person
  // on arrival, so being unreserved doesn't make it any less spent by then.
  if (payable === 'atProperty' && date && date <= today) return 'spent';
  // A payment the booking records as received (a deposit) is spent whatever
  // the booking's status: the money has already left, even if the rest of the
  // booking is still only planned or requested.
  if (typeof payable === 'object' && 'paidAt' in payable) return 'spent';
  if (booking.status === 'requested') return 'pending';
  if (booking.status !== 'booked') return 'estimated';
  if (payable === 'atProperty') return 'pending';
  // Paid (with or without a recorded date) or due by a date already gone by.
  const dueBy = payableDueBy(payable);
  return dueBy && dueBy > today ? 'pending' : 'spent';
}

function budgetLines(booking: Booking, date: string | null, today: string): BudgetLine[] {
  if (booking.status === 'cancelled' || !booking.pricing) return [];
  const { perTraveler, fixed } = booking.pricing;
  return [
    ...perTraveler.map((f) => ({
      bucket: lineBucket(f.payable, booking, date, today),
      amount: f.fare,
      basis: 'perTraveler' as const,
      travelerId: f.travelerId,
    })),
    ...fixed.map((c) => ({
      bucket: lineBucket(c.payable, booking, date, today),
      amount: c.amount,
      basis: 'fixed' as const,
    })),
  ];
}

// When a still-owed amount is due: by a date, at the property, or (a
// requested booking with no schedule) just owed.
export type DueWhen = { dueBy: string } | 'atProperty' | null;

export interface BookingPaymentSummary {
  spent: Money | null;
  estimated: Money | null;
  // What's still owed, one entry per due date (earliest first), then what's
  // due at the property, then anything owed with no schedule.
  due: { when: DueWhen; amount: Money }[];
}

// A booking's priced lines summed by budget bucket, through the budget's own
// lineBucket, so a card's "paid / due" can't disagree with the budget
// view. `date` is the day the booked entity starts (an at-the-property charge
// is settled then). A cancelled booking sums to nothing, as in the budget.
export function bookingPaymentSummary(
  booking: Booking,
  date: string | null,
  today: string,
): BookingPaymentSummary {
  if (booking.status === 'cancelled') return { spent: null, estimated: null, due: [] };
  const spent: Money[] = [];
  const estimated: Money[] = [];
  const due = new Map<string, { when: DueWhen; amounts: Money[] }>();
  for (const { amount, payable } of payableLines(booking)) {
    const bucket = lineBucket(payable, booking, date, today);
    if (bucket === 'spent') spent.push(amount);
    else if (bucket === 'estimated') estimated.push(amount);
    else {
      const dueBy = payableDueBy(payable);
      const when: DueWhen = dueBy ? { dueBy } : payable === 'atProperty' ? 'atProperty' : null;
      const key = dueBy ?? String(when);
      const entry = due.get(key) ?? { when, amounts: [] };
      entry.amounts.push(amount);
      due.set(key, entry);
    }
  }
  // Dated amounts by date, then at the property, then unscheduled.
  const rank = ({ when }: { when: DueWhen }) => (when === null ? 2 : when === 'atProperty' ? 1 : 0);
  const dueByOf = ({ when }: { when: DueWhen }) =>
    typeof when === 'object' && when ? when.dueBy : '';
  return {
    spent: sumMoney(spent),
    estimated: sumMoney(estimated),
    due: [...due.values()]
      .sort((a, b) => rank(a) - rank(b) || dueByOf(a).localeCompare(dueByOf(b)))
      .map(({ when, amounts }) => ({ when, amount: sumMoney(amounts)! })),
  };
}

function rowBucket(booking: Booking, lines: BudgetLine[]): BudgetBucket {
  if (!lines.length) return booking.status === 'booked' ? 'spent' : 'unplanned';
  // By precedence, never line order: anything still owed makes the row
  // pending, else anything unbooked makes it estimated, else it's spent.
  for (const bucket of ['pending', 'estimated'] as const) {
    if (lines.some((l) => l.bucket === bucket)) return bucket;
  }
  return 'spent';
}

function emptyBudgetTotals(): BudgetTotals {
  return { spent: 0, pending: 0, estimated: 0, unplannedCount: 0, currency: null };
}

function addLine(totals: BudgetTotals, line: BudgetLine): void {
  totals[line.bucket] += line.amount.amount;
  totals.currency = totals.currency ?? line.amount.currency;
}

// Every Leg/Stay/Transit/Activity that carries a booking, flattened to one
// shape budget grouping can work with uniformly. `date` is the single day a
// Stay/Transit/Activity's cost is attributed to (check-in date for a Stay,
// departure date for a Transit, its own resolved date for an Activity) —
// `null` for a Leg's own bundled booking (the cruise fare), since a
// week-long bundle has no single day it belongs to; the by-day grouping
// below simply skips those, and the Leg grouping is where they show up.
// Reads the `booking` buildTripView already resolved onto each entity rather
// than resolving bookingIds again.
function bookingLineItems(
  legs: LegSummary[],
  stays: EnrichedStay[],
  transits: EnrichedTransit[],
  activities: EnrichedActivity[],
): BudgetLineItem[] {
  const items: BudgetLineItem[] = [];
  const push = (
    entity: BudgetLineItem['entity'],
    id: string,
    legId: string,
    label: string,
    date: string | null,
    booking: Booking | null,
  ) => {
    if (booking) items.push({ entity, id, legId, label, date, booking });
  };
  // A Package (a resort fee, a meal plan, a tour's add-on) is its own cost on
  // top of its holder's booking — every one gets its own row here so it's
  // counted in the Budget view's totals, not just visible on its holder.
  // `nights` is the holding Stay's, for a nightly rate (Package.per); null on
  // a Transit or Activity, where every package is charged once.
  const pushPackages = (
    packages: Package[] | null | undefined,
    legId: string,
    date: string | null,
    nights: number | null = null,
  ) => {
    for (const pkg of packages ?? []) {
      const units = packageUnits(pkg, nights);
      items.push({
        entity: 'package',
        id: pkg._id,
        legId,
        label:
          units > 1 && pkg.cost
            ? `${pkg.name} (${units} nights × ${formatMoney(pkg.cost)})`
            : pkg.name,
        date,
        booking: {
          _id: pkg._id,
          status: pkg.status,
          pricing: packagePricing(pkg, units),
          confirmationNumber: pkg.confirmationNumber,
        },
      });
    }
  };
  for (const { leg, booking, dateRange } of legs) {
    if (booking) {
      items.push({
        entity: 'leg',
        id: leg._id,
        legId: leg._id,
        label: leg.name,
        date: null,
        dueOn: dateRange?.startDate ?? null,
        booking,
      });
    }
  }
  for (const stay of stays) {
    push(
      'stay',
      stay._id,
      stay.legId,
      entityLabel('stay', stay),
      dateOnly(stay.checkInAt),
      stay.booking,
    );
    pushPackages(stay.packages, stay.legId, dateOnly(stay.checkInAt), stayNights(stay));
  }
  for (const transit of transits) {
    push(
      'transit',
      transit._id,
      transit.legId,
      entityLabel('transit', transit),
      dateOnly(transit.departsAt),
      transit.booking,
    );
    pushPackages(transit.packages, transit.legId, dateOnly(transit.departsAt));
  }
  for (const activity of activities) {
    push(
      'activity',
      activity._id,
      activity.legId,
      entityLabel('activity', activity),
      // The enriched activity's date is already resolved from startAt (see
      // resolveActivityDate in buildTripView), so a timed activity is never
      // undated here (a reviewed false positive).
      activity.date,
      activity.booking,
    );
    pushPackages(activity.packages, activity.legId, activity.date);
    // A still-open meal's own candidates can each carry their own
    // reservation (see resolveBookingTags above) — every priced/booked one
    // gets its own row here too, rather than being silently dropped once
    // options is set and the activity's own bookingId stays null.
    for (const option of activity.options ?? []) {
      push(
        'mealOption',
        option._id,
        activity.legId,
        mealOptionLabel(activity, option),
        activity.date,
        option.booking,
      );
    }
  }
  return onePerBooking(items);
}

// A Package's whole cost on its holder: its cost charged `units` times (see
// packageUnits), to the cent. null when unpriced.
export function packageTotal(pkg: Pick<Package, 'cost'>, units: number): Money | null {
  if (!pkg.cost) return null;
  return { amount: (Math.round(pkg.cost.amount * 100) * units) / 100, currency: pkg.cost.currency };
}

// A Package bought for named travelers (a dining add-on for two of the four)
// is a per-traveler cost, split evenly among them; one for the whole stay (a
// resort fee, parking) is a fixed charge.
function packagePricing(pkg: Package, units: number): Pricing | null {
  const total = packageTotal(pkg, units);
  if (!total) return null;
  const travelers = pkg.travelers ?? [];
  const payable = pkg.payable ? { payable: pkg.payable } : {};
  const { currency } = total;
  const cents = Math.round(total.amount * 100);
  if (!travelers.length) {
    const amount = { amount: cents / 100, currency };
    return { perTraveler: [], fixed: [{ label: pkg.name, amount, ...payable }] };
  }
  const share = Math.floor(cents / travelers.length);
  return {
    perTraveler: travelers.map((travelerId, i) => ({
      travelerId,
      fare: { amount: (share + (i < cents % travelers.length ? 1 : 0)) / 100, currency },
      ...payable,
    })),
    fixed: [],
  };
}

// One booking can pay for several entities — a round-trip ticket covers two
// Transits, a cruise fare covers both its Leg and the cabin Stay — so the
// budget gets one row per booking document, never one per referrer, or the
// same fare would be summed twice. A Leg referrer wins outright (it's the
// bundle the booking was bought as, and keeps the row's date null); otherwise
// the row takes the earliest-dated referrer's date and lists every referrer's
// label, so a round trip reads "ANC → OTZ + OTZ → ANC" on its first day.
function onePerBooking(items: BudgetLineItem[]): BudgetLineItem[] {
  const groups = new Map<string, BudgetLineItem[]>();
  for (const item of items) {
    const group = groups.get(item.booking._id);
    if (group) group.push(item);
    else groups.set(item.booking._id, [item]);
  }
  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0];
    const leg = group.find((i) => i.entity === 'leg');
    if (leg) return leg;
    const sorted = [...group].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
    return { ...sorted[0], label: sorted.map((i) => i.label).join(' + ') };
  });
}

// A booked row with no price (data-model.html documents booking: { status:
// 'booked', pricing: null } as valid — a confirmed reservation whose price
// isn't tracked) still shows as its own row, adding nothing to the totals.
// An item with no date at all (a Leg without a dateRange, an undated Activity
// package) falls back to `lastDay`, the trip's last day, so an at-the-property
// charge on it counts as spent once the trip is over rather than staying
// pending forever.
function bucketedRows(items: BudgetLineItem[], today: string, lastDay: string | null): BudgetRow[] {
  return items
    .filter((item) => item.booking.status !== 'cancelled')
    .map((item) => {
      const lines = budgetLines(item.booking, item.date ?? item.dueOn ?? lastDay, today);
      return { ...item, lines, bucket: rowBucket(item.booking, lines) };
    });
}

function totalsFor(
  rows: BudgetRow[],
  keep: (line: BudgetLine) => boolean = () => true,
): BudgetTotals {
  const totals = emptyBudgetTotals();
  for (const row of rows) {
    if (row.bucket === 'unplanned') totals.unplannedCount += 1;
    for (const line of row.lines) if (keep(line)) addLine(totals, line);
  }
  return totals;
}

// The trip's costs by what they scale with: the per-traveler part grows with
// every added traveler, the fixed part doesn't. Not-yet-costed rows have
// neither, so they're counted only in the overall totals.
function totalsByBasis(rows: BudgetRow[]): BudgetView['byBasis'] {
  const costed = rows.filter((r) => r.bucket !== 'unplanned');
  return {
    perTraveler: totalsFor(costed, (l) => l.basis === 'perTraveler'),
    fixed: totalsFor(costed, (l) => l.basis === 'fixed'),
  };
}

function groupRowsBy<K>(rows: BudgetRow[], keyOf: (row: BudgetRow) => K): Map<K, BudgetRow[]> {
  const byKey = new Map<K, BudgetRow[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const list = byKey.get(key);
    if (list) list.push(row);
    else byKey.set(key, [row]);
  }
  return byKey;
}

function groupBudgetByLeg(legs: Leg[], rows: BudgetRow[]): BudgetLegGroup[] {
  const rowsByLeg = groupRowsBy(rows, (r) => r.legId);
  return legs
    .map((leg) => {
      const legRows = rowsByLeg.get(leg._id) ?? [];
      return { leg, totals: totalsFor(legRows), rows: legRows };
    })
    .filter((g) => g.rows.length);
}

function groupBudgetByDay(days: DayFrame[], rows: BudgetRow[]): BudgetDayGroup[] {
  const rowsByDate = groupRowsBy(
    rows.filter((r) => r.date),
    (r) => r.date as string,
  );
  return days
    .map((day) => {
      const dayRows = rowsByDate.get(day.date) ?? [];
      return { day, totals: totalsFor(dayRows), rows: dayRows };
    })
    .filter((g) => g.rows.length);
}

// Each traveler's own per-traveler costs (fares, a dining package bought for
// them). Fixed charges aren't anyone's share — dividing a room rate or a
// resort fee across the party would make it look like it grows with each
// traveler, which is exactly what it doesn't do — so they're left to the
// budget's own fixed total (see totalsByBasis) rather than split here.
function groupBudgetByTraveler(travelers: Traveler[], rows: BudgetRow[]): BudgetTravelerGroup[] {
  const nameById = travelersById(travelers);
  const totalsByName = new Map<string, BudgetTotals>(
    travelers.map((t) => [t.name, emptyBudgetTotals()]),
  );
  const totalsFor = (name: string) => {
    let totals = totalsByName.get(name);
    if (!totals) totalsByName.set(name, (totals = emptyBudgetTotals()));
    return totals;
  };
  for (const row of rows) {
    for (const line of row.lines)
      if (line.travelerId)
        addLine(totalsFor(nameById.get(line.travelerId) ?? line.travelerId), line);
  }
  return [...totalsByName.entries()].map(([name, totals]) => ({ name, totals }));
}

export function buildBudgetView(
  trip: Trip,
  legs: LegSummary[],
  days: DayFrame[],
  stays: EnrichedStay[],
  transits: EnrichedTransit[],
  activities: EnrichedActivity[],
  today: string,
): BudgetView {
  const lastDay = days.reduce<string | null>((l, d) => (l && l > d.date ? l : d.date), null);
  const rows = bucketedRows(bookingLineItems(legs, stays, transits, activities), today, lastDay);
  return {
    today,
    totals: totalsFor(rows),
    byBasis: totalsByBasis(rows),
    byLeg: groupBudgetByLeg(
      legs.map((s) => s.leg),
      rows,
    ),
    byDay: groupBudgetByDay(days, rows),
    byTraveler: groupBudgetByTraveler(trip.travelers, rows),
  };
}

// ---------- Traveler scope — who's actually part of a committed Activity,
// one still-open MealOption candidate, or an excursion. Two independent
// sources, by kind:
//
//  - A meal (Activity.mealType set) only resolves an attendee chip when
//    diningFormat is 'package' — i.e. includedIn points at a Package, a
//    separately purchased add-on that can genuinely differ per traveler
//    (Princess Premier's specialty dining vs. the Standard-tier travelers
//    left on the ship's ordinary included dining). A plain 'included' meal
//    (covered by the booking itself, no separate purchase in play — the
//    main dining room, a hotel's breakfast, a lodge's meal plan) has no
//    such decision to report, so it renders no chip at all, the same as
//    'sit-down'/'grab-and-go'/'drivethru'/'self-catered' — ordinary
//    à-la-carte food choices nobody's coverage was ever gated on.
//  - Anything else — an excursion: a tour, hike, or shore activity someone
//    plans or books individually — has no such derivation to lean on.
//    Different travelers can do different excursions (one family member
//    skips the zipline, say), so Activity.travelers is authored directly
//    (data-model.html's Activity entity), the same Trip.travelers[].id link
//    Package.travelers uses. null (the default on every activity today) means
//    either everyone's doing it or it just isn't decided — either way,
//    nothing to flag, so no traveler chips render at all.
//
// Resolved once here rather than re-derived per render, per Guiding
// principle 03 — the same "derive, don't store" reasoning
// notesForActivity/hasWarningNote (below) already follow. Package.travelers
// holds ids, not names (every other cross-entity pointer on this page links
// by id), so a restricted package's ids are turned back into display names
// here, the one place that translation needs to happen.
export function travelersById(tripTravelers: Traveler[]): Map<string, string> {
  return new Map(tripTravelers.map((t) => [t.id, t.name]));
}

function resolveMealTravelers(
  tripTravelers: Traveler[],
  nameById: Map<string, string>,
  includedIn: Ref | null | undefined,
  packagesById: Map<string, Package>,
): string[] | null {
  if (!includedIn || !('entity' in includedIn) || includedIn.entity !== 'package') return null;
  const everyone = tripTravelers.map((t) => t.name);
  const pkg = packagesById.get(includedIn.id);
  if (!pkg?.travelers?.length) return everyone;
  const names = pkg.travelers.map((id) => nameById.get(id)).filter((n): n is string => Boolean(n));
  return names.length ? names : everyone;
}

function resolveExcursionTravelers(
  nameById: Map<string, string>,
  travelerIds: string[] | null | undefined,
): string[] | null {
  if (!travelerIds?.length) return null;
  const names = travelerIds.map((id) => nameById.get(id)).filter((n): n is string => Boolean(n));
  return names.length ? names : null;
}

// Entries sharing one booking (connecting flights, a round trip, a cruise
// cabin and its transfers) show it once in the day list: its chip and every
// sharer's notes go on the first of them, as the day list shows them: by the
// date `start` falls on, then when it happens in real time (orderInstant; an
// activity's is its place on the day's timeline), then id, never by array
// position. A reader's picks only re-time arrivals, never a start, so this is
// the live order too. Sets bookingShare on the freshly enriched entries in place.
interface ShareCandidate {
  entry: SharesBooking & { bookingId?: string | null };
  start: { date: string; order: number };
  scenarioId: string | null;
  mealId?: string;
  notes: Note[];
}

function withSharedBookings(entries: ShareCandidate[]): void {
  const byBooking = new Map<string, typeof entries>();
  for (const e of entries) {
    if (!e.entry.bookingId) continue;
    const sharers = byBooking.get(e.entry.bookingId);
    if (sharers) sharers.push(e);
    else byBooking.set(e.entry.bookingId, [e]);
  }
  for (const sharers of byBooking.values()) {
    if (sharers.length < 2) continue;
    sharers.sort(
      (a, b) =>
        a.start.date.localeCompare(b.start.date) ||
        a.start.order - b.start.order ||
        a.entry._id.localeCompare(b.entry._id),
    );
    const ordered = sharers.map((e) => ({
      id: e.entry._id,
      scenarioId: e.scenarioId,
      ...(e.mealId && { mealId: e.mealId }),
      notes: e.notes,
    }));
    // One note naming two sharers shows once.
    const share = {
      firstId: ordered[0].id,
      sharers: ordered,
      notes: uniqueById(sharers.flatMap((e) => e.notes)),
    };
    for (const e of sharers) e.entry.bookingShare = share;
  }
}

const SHOWS_NOTHING: { booking: Booking | null; notes: Note[] } = { booking: null, notes: [] };

// A day-list row's own booking and notes — the rows (which show the alerts among
// the notes) and the filters both read it, so they agree on what belongs to a row.
// Each entry shows them once, on its own row for them: a transit's Depart, a
// stay's Check in or its one Overnight (not every night after), an
// activity's row. An entry sharing its booking (bookingShare) shows them only
// if it's the first sharer, and then with every sharer's notes.
export function rowShows(
  row:
    | Pick<ActivityRow, 'type' | 'activity'>
    | Pick<StayRow, 'type' | 'stay' | 'relation'>
    | Pick<TransitRow, 'type' | 'transit' | 'phase'>,
): { booking: Booking | null; notes: Note[] } {
  const entry =
    row.type === 'stay' ? row.stay : row.type === 'transit' ? row.transit : row.activity;
  const own =
    row.type === 'stay'
      ? row.relation === 'Check in' || row.relation === 'Overnight'
      : row.type === 'transit'
        ? row.phase === 'depart'
        : true;
  if (!own || !showsOwnShare(entry)) return SHOWS_NOTHING;
  return { booking: entry.booking, notes: entryNotes(entry) };
}

// Whether an entry (or meal candidate) shows its booking: unless another
// entry sharing it is the one that does.
function showsOwnShare(entry: SharesBooking): boolean {
  return !entry.bookingShare || entry.bookingShare.firstId === entry._id;
}

// The notes an entry's open card shows: its row's (rowShows), or its own
// when another sharer's row shows them.
export function entryNotes(entry: EnrichedTransit | EnrichedActivity | EnrichedStay): Note[] {
  return entry.bookingShare && showsOwnShare(entry) ? entry.bookingShare.notes : entry.notes;
}

// What belongs to a meal row for its selected candidate: its own
// notes, and its booking's chip with the other sharers' notes unless another
// sharer shows them (showsOwnShare). A candidate shares a booking without its
// own notes, so the two never overlap.
export function optionShows(option: EnrichedMealOption): {
  booking: Booking | null;
  notes: Note[];
} {
  if (!showsOwnShare(option)) return { booking: null, notes: option.notes };
  return {
    booking: option.booking,
    notes: [...option.notes, ...(option.bookingShare?.notes ?? [])],
  };
}

export function buildTripView(data: TripData, today: string): TripView {
  const { trip, legs, stays, transits, activities, scenarios, notes, routes } = data;
  validateActivityTiming(activities);
  validateRoutes(routes);
  const scenariosById = new Map(scenarios.map((s) => [s._id, s]));
  const routesById = new Map((routes ?? []).map((r) => [r._id, r]));
  const packagesById = new Map(allPackages(data).map((p) => [p._id, p]));
  const travelerNameById = travelersById(trip.travelers);
  const noteIndex = buildNoteIndex(notes);

  // arrivesAt is overridden with the route walk's own resolved arrival for
  // any Transit with a route (see resolveTransitRoute) — every downstream
  // reader of transit.arrivesAt (sorting, day placement, rendering, the
  // overlap warnings just below) picks this up for free without knowing it
  // was ever derived. It stays the flatly authored fact only when there's no
  // route to walk: a genuine external schedule (flight, ferry) or a Transit
  // with no routeId at all. Resolved before the Activities are enriched,
  // because a routed drive's raw arrivesAt is null and the "during transit"
  // warning needs its real span.
  const clock = tripClock(data);
  const routedTransits: EnrichedTransit[] = transits.map((t) => {
    const routeInfo = resolveTransitRoute(t, routesById, activities, clock);
    return {
      ...t,
      booking: bookingOf(data, t),
      routeInfo,
      arrivesAt: routeInfo ? routeInfo.resolvedArrivesAt : t.arrivesAt,
      arrivesZone: routeInfo ? routeInfo.resolvedArrivesZone : (t.to.timeZone ?? null),
      notes: notesForEntity(noteIndex, 'transit', t._id),
      hasWarningNote: entityHasWarning(noteIndex, 'transit', t._id),
    };
  });

  const overlapPool = overlapPoolsByBranch(activities, routedTransits);
  const enrichedActivities: EnrichedActivity[] = activities.map((a) => {
    // A meal starting mid-drive is exempt — see DEFAULT_MEAL_DURATION_MINUTES
    // above for why that's normal, not a modeling mistake. A departure
    // scheduled mid-meal still isn't exempt (transitOverlapFor's own note).
    const pool = overlapPool(a);
    const warnings = activityWarnings(
      a,
      pool.activities,
      pool.transits,
      staysInScope(stays, a),
      clock,
    );
    return {
      ...a,
      booking: bookingOf(data, a),
      date: resolveActivityDate(a),
      notes: notesForEntity(noteIndex, 'activity', a._id),
      hasWarningNote: entityHasWarning(noteIndex, 'activity', a._id),
      warnings,
      travelers: a.mealType
        ? resolveMealTravelers(trip.travelers, travelerNameById, a.includedIn, packagesById)
        : resolveExcursionTravelers(travelerNameById, a.travelers),
      options: a.options
        ? a.options.map((o): EnrichedMealOption => ({
            ...o,
            booking: bookingOf(data, o),
            travelers: resolveMealTravelers(
              trip.travelers,
              travelerNameById,
              o.includedIn,
              packagesById,
            ),
            notes: notesForEntity(noteIndex, 'mealOption', o._id),
          }))
        : a.options,
    };
  });

  const enrichedStays: EnrichedStay[] = stays.map((s) => ({
    ...s,
    booking: bookingOf(data, s),
    notes: notesForEntity(noteIndex, 'stay', s._id),
    hasWarningNote: entityHasWarning(noteIndex, 'stay', s._id),
  }));

  const startOf = (time: ZonedTime) => ({
    date: dateOnly(time.at),
    order: orderInstant(time, clock),
  });
  const sharing = (
    entry: EnrichedTransit | EnrichedActivity | EnrichedStay,
    start: ShareCandidate['start'],
  ): ShareCandidate => ({
    entry,
    start,
    scenarioId: entry.scenarioId,
    notes: entry.notes,
  });
  withSharedBookings([
    ...routedTransits.map((t) => sharing(t, startOf(departure(t)))),
    ...enrichedActivities.flatMap((a) => {
      // Every activity has a date by now: validateActivityTiming refuses one without.
      const start = startOf(activityTimelineStart(a)!);
      // A meal candidate's notes stay its own.
      const options = (a.options ?? []).map((o): ShareCandidate => ({
        entry: o,
        start,
        scenarioId: a.scenarioId,
        mealId: a._id,
        notes: [],
      }));
      return [sharing(a, start), ...options];
    }),
    ...enrichedStays.map((s) => sharing(s, startOf({ at: s.checkInAt, zone: stayZone(s) }))),
  ]);

  const activitiesByDate = new Map<string, EnrichedActivity[]>();
  for (const a of enrichedActivities) {
    if (!a.date) continue;
    if (!activitiesByDate.has(a.date)) activitiesByDate.set(a.date, []);
    (activitiesByDate.get(a.date) as EnrichedActivity[]).push(a);
  }

  const legDateRanges = new Map(
    legs.map(
      (leg) =>
        [
          leg._id,
          legDateRange(leg._id, enrichedStays, routedTransits, enrichedActivities),
        ] as const,
    ),
  );
  const dateRange = tripDateRange(enrichedStays, routedTransits, enrichedActivities);
  const days = (dateRange ? dateRangeArray(dateRange.startDate, dateRange.endDate) : [])
    .map((date) =>
      buildDayFrame(date, legs, legDateRanges, enrichedStays, routedTransits, noteIndex),
    )
    .filter((d): d is DayFrame => d !== null);

  // Legs carry no authored sequence of their own — display order is the
  // computed legDateRanges start date, undated legs (nothing attached yet)
  // sorted last. This only reorders the UI-facing lists below; buildDay's
  // own overlapping-range tie-break above still walks the raw legs array.
  const sortedLegs = [...legs].sort((a, b) => {
    const aStart = legDateRanges.get(a._id)?.startDate;
    const bStart = legDateRanges.get(b._id)?.startDate;
    if (aStart && bStart) return aStart.localeCompare(bStart);
    if (aStart) return -1;
    if (bStart) return 1;
    return 0;
  });

  const daysByLegId = new Map<string, DayFrame[]>();
  for (const day of days) {
    const list = daysByLegId.get(day.leg._id);
    if (list) list.push(day);
    else daysByLegId.set(day.leg._id, [day]);
  }

  const legSummaries: LegSummary[] = sortedLegs.map((leg) => {
    const { progress, percent } = legBookingSummary(leg, data);
    return {
      leg,
      dateRange: legDateRanges.get(leg._id) ?? null,
      days: daysByLegId.get(leg._id) ?? [],
      notes: notesForEntity(noteIndex, 'leg', leg._id),
      booking: bookingOf(data, leg),
      bookingProgress: progress,
      bookingPercent: percent,
    };
  });

  const budget = buildBudgetView(
    trip,
    legSummaries,
    days,
    enrichedStays,
    routedTransits,
    enrichedActivities,
    today,
  );

  // The three by-id indexes are built from the enriched collections rather
  // than by walking `days`, so they cover every entity the trip holds —
  // including any Stay/Transit whose dates don't land on a rendered Day.
  const activitiesById = new Map(enrichedActivities.map((a) => [a._id, a]));
  const staysById = new Map(enrichedStays.map((s) => [s._id, s]));
  const transitsById = new Map(routedTransits.map((t) => [t._id, t]));

  const { progress: bookingProgress, percent: bookingPercent } = tripBookingSummary(legs, data);

  // routesById is exposed alongside the rest of the computed view so a live
  // recompute (TripSelectionsContext-driven) can call resolveTransitRoute
  // again later, the same way buildTripView itself just did above — see
  // that function's own note on `live`.
  return {
    trip,
    dateRange,
    days,
    legSummaries,
    activitiesById,
    staysById,
    transitsById,
    scenariosById,
    scenarioNotes: new Map(
      scenarios.map((sc) => [sc._id, notesForEntity(noteIndex, 'scenario', sc._id)]),
    ),
    routesById,
    today,
    clock,
    budget,
    bookingProgress,
    bookingPercent,
  };
}
