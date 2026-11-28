// Small pure formatting/vocabulary helpers reused across leg cards, the day
// list, activity rows, and the open cards — nothing here is
// scoped to just one of those surfaces (see docs/data-model.html for the
// entity shapes these draw on).
import type { SunTimes } from './sunTimes';
import { activityTimeLabel } from './tripModel';
import type {
  DiningFormat,
  Image,
  Leg,
  Lodging,
  MealOption,
  MealType,
  NoteKind,
  Place,
  RoutePlaceKind,
  TravelMode,
} from './types';

// ---------- enum vocabularies ----------
// Every value of each union, for pickers, AI tool/extraction schemas, and input
// validation — one list per union so those can't drift apart.

export const MEAL_TYPES: readonly MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];
export const NOTE_KINDS: readonly NoteKind[] = ['warning', 'info', 'footnote'];
// Most-to-least-likely-for-this-trip order (pickers show it as-is): almost everything
// is a drive, port-town stops are where walking applies, biking is rarer still, and
// rural Alaska has the least transit service of all.
export const TRAVEL_MODES: readonly TravelMode[] = ['DRIVE', 'WALK', 'BICYCLE', 'TRANSIT'];

// ---------- leg skeleton-authority vocabulary ----------

export const AUTHORITY_OPTIONS: {
  value: Leg['skeletonAuthority'];
  label: string;
  helper: string;
}[] = [
  {
    value: 'self',
    label: 'Self-planned',
    helper: 'You picked these dates/locations — free to shift them later.',
  },
  {
    value: 'operator',
    label: 'Operator-fixed',
    helper: 'An operator (cruise, tour) locked this date/location skeleton in.',
  },
];

// ---------- images: every entity carries images: Image[] — a list rather
// than one field so a hand-sourced reference photo and later personal trip
// photos can coexist. Rendering only ever draws the first entry.
//
// Takes multiple candidates so a caller can express "this entity's own
// image, falling back to its place's" as firstImage(entity, place) rather
// than firstImage(entity) ?? firstImage(place) — the entity-before-place
// priority this whole file's callers rely on lives here once instead of
// being re-derived at each call site. ----------
export function firstImage(
  ...entities: Array<{ images?: Image[] | null } | null | undefined>
): Image | null {
  for (const entity of entities) {
    const image = entity?.images?.[0];
    if (image) return image;
  }
  return null;
}

// Two spellings of one name, ignoring case and surrounding space — how a
// proposal, a package, a traveler or a route variant is matched by name.
export function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
}

// Each document once, by _id, the first copy kept, in first-seen order.
export function uniqueById<T extends { _id: string }>(items: (T | null)[]): T[] {
  const seen = new Map<string, T>();
  for (const item of items) if (item && !seen.has(item._id)) seen.set(item._id, item);
  return [...seen.values()];
}

// What makes two images the same one, for de-duplicating a list of them.
export function imageKey(image: Image): string {
  if ('uri' in image) return image.uri;
  const { placeId, author = '', widthPx = '', heightPx = '', nth = 0 } = image.placePhoto;
  return `place:${placeId}|${author}|${widthPx}x${heightPx}|${nth}`;
}

// Makes `image` the entity's own hero — firstImage's first entry — moving
// it there if it's already stored, prepending it otherwise. This is the
// *entity's* own top-level `images` (Activity/Stay/Transit), not a Place's —
// firstImage always checks that array before ever falling back to a place's
// own images (see the day's cards), so a manual "make this the
// hero" click has to land there to actually change what's shown, regardless
// of which specific place (or, for a meal, which candidate) the photo came
// from.
export function withHeroImage(images: Image[] | null | undefined, image: Image): Image[] {
  const key = imageKey(image);
  return [image, ...(images ?? []).filter((img) => imageKey(img) !== key)];
}

// The parts there are, joined with " · "; null when there are none.
export function dotted(parts: readonly (string | false | null | undefined)[]): string | null {
  return parts.filter(Boolean).join(' · ') || null;
}

// Whether an open card has anything to say about a place: Google knows it, or
// contacts were recorded for it.
export const hasPlaceInfo = (place: Place) =>
  Boolean(place.id || place.phone || place.website || place.email);

// A Stay's own Place, null-safe over a possibly-absent lodging — shared by
// editForms.ts's stayFormFrom and the day-list's own StayNode and StayCardDetails
// rather than each repeating the same optional chain.
export function placeFromLodging(lodging: Lodging | null | undefined): Place | null {
  return lodging?.place ?? null;
}

// Whatever is filled in about a stay's lodging, for its open card: "King · Upper
// deck · Mid-Forward · Party of 4 · Tent · 1 vehicle".
export function lodgingBits(lodging: Lodging | null | undefined): string[] {
  if (!lodging) return [];
  const { roomType, roomNumber, campsite, bedConfiguration } = lodging;
  const { deckGroup, shipZone, partySize, equipment, vehicleCount } = lodging;
  return [
    roomType,
    roomNumber && `Room/cabin ${roomNumber}`,
    campsite,
    bedConfiguration,
    deckGroup && `${deckGroup} deck`,
    shipZone,
    partySize != null && `Party of ${partySize}`,
    equipment,
    vehicleCount != null && countLabel(vehicleCount, 'vehicle'),
  ].filter((bit): bit is string => Boolean(bit));
}

// "84°/65° (avg)", for the day header and a card alike.
export function temperatureLabel(highF: number, lowF: number, isForecast: boolean): string {
  return `${highF}°/${lowF}° (${isForecast ? 'forecast' : 'avg'})`;
}

// "1 night", "7 nights".
export function countLabel(count: number, singular: string): string {
  return `${count} ${count === 1 ? singular : `${singular}s`}`;
}

// ---------- dining-format / meal-slot vocabulary ----------

export const DINING_FORMAT_LABEL: Record<DiningFormat, string> = {
  included: 'Included',
  package: 'Package',
  'included-with-activity': 'Included with activity',
  'included-with-transit': 'Included with travel',
  'sit-down': 'Sit-down',
  'grab-and-go': 'Grab-and-go',
  drivethru: 'Drive-thru',
  'self-catered': 'Self-catered',
};

export const MEAL_TYPE_LABEL: Record<MealType, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
};

// A stage's kind ('waypoint' — a real, callable-out stop — or 'via' — a
// point that exists only to steer routing onto the intended road, no stop).
// Shared by DayTimeline's own TransitStageNode and DayMapSidebar's stop
// labels, so both agree on the same overline word.
export const STAGE_KIND_LABEL: Record<RoutePlaceKind, string> = {
  waypoint: 'Waypoint',
  via: 'Via',
};

// A meal's booking is called a reservation; everything else's is a booking.
// One rule, one place — this previously sat inline at five call sites (the
// two edit forms, the wizard's booking step and its review row, and
// MealOptionList's per-candidate fields) in three different shapes.
export interface BookingNoun {
  noun: 'booking' | 'reservation';
  // Sentence-case for a field label ("Reservation status").
  label: string;
  // Past participle for a review row's value ("Reserved").
  done: string;
}

const MEAL_BOOKING_NOUN: BookingNoun = {
  noun: 'reservation',
  label: 'Reservation',
  done: 'Reserved',
};
const DEFAULT_BOOKING_NOUN: BookingNoun = { noun: 'booking', label: 'Booking', done: 'Booked' };

export function bookingNoun(isMeal: boolean): BookingNoun {
  return isMeal ? MEAL_BOOKING_NOUN : DEFAULT_BOOKING_NOUN;
}

// An Activity timed only as 'Sunrise'/'Sunset' (no real startAt) — the one
// case useSunAnchoredTime resolves a real clock time for. Shared by that
// hook and by ActivityRow/MealRow's own overline text so all three agree on
// exactly which Activities count as sun-anchored.
export function isSunAnchoredActivity(activity: {
  startAt: string | null;
  timeLabel: string | null;
}): boolean {
  return !activity.startAt && (activity.timeLabel === 'Sunrise' || activity.timeLabel === 'Sunset');
}

// A sun-anchored ('Sunrise'/'Sunset' timeLabel, no startAt) Activity's
// overline otherwise just shows the bare label text (activityTimeLabel's
// fallback) — this folds in the real computed clock time once
// useSunAnchoredTime resolves one, without discarding the label itself:
// "Sunrise" is still the meaningful fact (this is tied to the event, not a
// fixed hour someone picked), the clock time is precision layered on top of
// it. Falls back to the bare label when nothing's resolved yet (still
// loading, no place to compute from, API key unconfigured) so this is
// always safe to call.
export function sunAnchoredTimeLabel(timeLabel: string, resolved: SunTimes | null): string {
  const rising = timeLabel === 'Sunrise';
  const time = rising ? resolved?.sunrise : resolved?.sunset;
  const nextDay = !rising && resolved?.sunsetNextDay ? ', next day' : '';
  return time ? `${timeLabel} (${time}${nextDay})` : timeLabel;
}

// A drive-time/leg duration in minutes, formatted for display — plain
// "N min" up to 59, "X hr Y min" (or just "X hr" on an even hour) from 60 on.
// Shared by RouteEditForm's own read-only leg summary, DayTimeline's transit
// stage rows, and DayMapSidebar's marker InfoWindows — all three show the
// same Google-Directions-derived minute count and previously each spelled
// out "N min" unconditionally, which read oddly once a leg passed an hour.
export function formatMinutes(minutes: number): string {
  if (minutes <= 59) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder === 0 ? `${hours} hr` : `${hours} hr ${remainder} min`;
}

// "~1 hr 5 min · 42 mi" (or just the time when miles isn't known) — the one
// spelling of a drive stretch shared by RouteEditForm's read-only leg
// summary, DayTimeline's travel lines and DayMapSidebar's InfoWindows.
export function formatTravel(travel: { minutes: number; miles?: number }): string {
  const time = `~${formatMinutes(travel.minutes)}`;
  return travel.miles != null ? `${time} · ${travel.miles} mi` : time;
}

// Every day-list row leads with "time · type" on its overline — mealType for
// a meal Activity, 'Activity' for a plain one — matching Depart/Via/Waypoint/
// Arrive's own time-plus-type overline and Stay's relation-only one.
// timeOverride lets a caller substitute a more specific computed time in
// place of activityTimeLabel's own fallback text — MealRow's selected
// MealOption candidate span (mealOptionTimeLabel, in mealOptions.ts), or
// ActivityRow/MealRow's own sunAnchoredTimeLabel above for a Sunrise/Sunset
// Activity once its real clock time has resolved.
export function timeAndMealTypeLabel(
  activity: {
    _id: string;
    startAt: string | null;
    durationMinutes: number | null;
    timeLabel: string | null;
    mealType: MealType | null;
    diningFormat: DiningFormat | null;
    options: MealOption[] | null;
  },
  timeOverride?: string,
  clock = '', // the clock to follow the time with (clockSuffix), on a day it moves
  title?: string, // the card's title, which the type never repeats
): string {
  const time = `${timeOverride ?? activityTimeLabel(activity)}${clock}`;
  const type = activity.mealType ? MEAL_TYPE_LABEL[activity.mealType] : 'Activity';
  return type === title ? time : `${time} · ${type}`;
}

// A time zone as the forms show it: 'America/Port of Spain'.
export const zoneLabel = (zone: string) => zone.replace(/_/g, ' ');
