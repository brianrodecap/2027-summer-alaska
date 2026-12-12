import {
  activityCardLines,
  activityExtras,
  activityPlace,
  activityPlaceInfo,
} from '../../model/activityCard';
import { activityZone, resolveActivityDate } from '../../model/tripModel';
import type { EnrichedActivity, EnrichedMealOption, Place } from '../../model/types';
import { useHeroImageSelect } from '../../state/useHeroImageSelect';
import { useActivityPlaceImagePersist } from '../../state/usePlaceImagePersist';
import { useTravelerNames } from '../../state/useTravelerNames';
import { useTripData } from '../../state/useTripData';
import { BookingClockNote } from '../day/BookingClockNote';
import { BookingDetails } from '../shared/BookingDetails';
import { CardLine, GoogleBox, TravelerList } from './CardParts';
import { PackagesSection } from './DetailSections';
import { PlacePanel } from './PlacePanel';

// What an activity's card, or a meal's with its selected candidate, adds when it
// opens.

interface Props {
  activity: EnrichedActivity;
  // A meal's selected candidate.
  option?: EnrichedMealOption;
}

export function ActivityLines(props: Props & { title: string; formatShown?: boolean }) {
  const { activity } = props;
  const { data } = useTripData();
  const place = activityPlace(props.activity, props.option);
  const { namedPlace, mealLine } = activityCardLines({ ...props, data });
  return (
    <>
      <BookingClockNote
        at={activity.startAt}
        bookingZone={activityZone(activity)}
        placeZone={place?.timeZone}
      />
      {namedPlace && <CardLine>{namedPlace}</CardLine>}
      {mealLine && <CardLine quiet>{mealLine}</CardLine>}
    </>
  );
}

export function ActivityExtras({ activity, option }: Props) {
  const names = useTravelerNames();
  const { travelers, booking, bookingHolderId, packages } = activityExtras({
    activity,
    option,
    names,
  });
  const date = resolveActivityDate(activity);
  return (
    <>
      <TravelerList travelers={travelers} />
      {booking && <BookingDetails booking={booking} date={date} entityId={bookingHolderId} />}
      <PackagesSection packages={packages} date={date} />
    </>
  );
}

function ActivityPlace({ activity, option, place }: Props & { place: Place }) {
  const onSelectImage = useHeroImageSelect('activity', activity._id);
  const onAutoImage = useActivityPlaceImagePersist(activity, option);
  return (
    <GoogleBox fromGoogle={Boolean(place.id)}>
      <PlacePanel
        place={place}
        date={resolveActivityDate(activity) ?? undefined}
        onSelectImage={onSelectImage}
        onAutoImage={onAutoImage}
      />
    </GoogleBox>
  );
}

export function ActivityGoogle(props: Props) {
  const place = activityPlaceInfo(props.activity, props.option);
  return place ? <ActivityPlace {...props} place={place} /> : null;
}
