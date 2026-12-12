import { cardTravelers } from './cardTravelers';
import { bookingClockNote } from './dayClocks';
import { DINING_FORMAT_LABEL, hasPlaceInfo } from './formatting';
import { bookingHolder, includedInLabel, includedInOf } from './mealOptions';
import { activityZone } from './tripModel';
import type { Booking, EnrichedActivity, EnrichedMealOption, Note, Place, TripData } from './types';

// What an activity's card, or a meal's with its selected candidate, can add when it
// opens: the one rule for what it shows, and so for whether it opens at all.

export interface ActivityCardInput {
  data: Pick<TripData, 'stays' | 'transits' | 'activities'> | null;
  activity: EnrichedActivity;
  // A meal's selected candidate.
  option?: EnrichedMealOption;
  // The card's title, which no added line repeats.
  title: string;
  // The card's candidate chips already say each candidate's kind of meal.
  formatShown?: boolean;
}

// The row details under the title.
export function activityCardLines({
  data,
  activity,
  option,
  title,
  formatShown,
}: ActivityCardInput): { namedPlace: string | null; mealLine: string | null } {
  const place = activityPlace(activity, option);
  // The card is titled by the activity's own text when it has some; the place it
  // happens at is then named too.
  const namedPlace = !option && place && place.label !== title ? place.label : null;
  const includedIn = data ? includedInLabel(data, includedInOf(activity, option)) : null;
  // A candidate with a place is named by it, so say what kind of meal it is.
  const dining = option?.place && !formatShown ? DINING_FORMAT_LABEL[option.diningFormat] : null;
  const mealLine = includedIn ?? dining;
  return { namedPlace, mealLine: mealLine === title ? null : mealLine };
}

// The place a card is about: a meal's is its selected candidate's.
export const activityPlace = (
  activity: EnrichedActivity,
  option?: EnrichedMealOption,
): Place | null => (option ? option.place : activity.place);

// The place an opened card tells more about, when Google has any.
export function activityPlaceInfo(
  activity: EnrichedActivity,
  option?: EnrichedMealOption,
): Place | null {
  const place = activityPlace(activity, option);
  return place && hasPlaceInfo(place) ? place : null;
}

// What an opened card adds under its lines, besides the notes: ActivityExtras shows
// each, and activityCardAdds counts each, so a new one is added here only.
export function activityExtras({
  activity,
  option,
  names,
}: Pick<ActivityCardInput, 'activity' | 'option'> & { names: ReadonlyMap<string, string> }) {
  const holder = bookingHolder<{ _id: string; booking: Booking | null }>(activity, option);
  return {
    travelers: cardTravelers({ going: option ? option.travelers : activity.travelers, names }),
    booking: holder.booking,
    bookingHolderId: holder._id,
    packages: activity.packages,
  };
}

// Whether opening the card shows anything a closed one doesn't. `notes` are all the
// open card's; a closed one already shows the warnings.
export function activityCardAdds(
  input: ActivityCardInput & {
    notes: Note[];
    names: ReadonlyMap<string, string>;
  },
): boolean {
  const { activity, option, notes, names } = input;
  const place = activityPlace(activity, option);
  const { namedPlace, mealLine } = activityCardLines(input);
  const { travelers, booking, packages } = activityExtras({ activity, option, names });
  return Boolean(
    namedPlace ||
    mealLine ||
    activityPlaceInfo(activity, option) ||
    booking ||
    packages?.length ||
    // null when no one is worth listing
    travelers ||
    // the line saying the booking's clock differs from the place's
    (activity.startAt &&
      bookingClockNote(activity.startAt, activityZone(activity), place?.timeZone)) ||
    notes.some((note) => note.kind !== 'warning'),
  );
}
