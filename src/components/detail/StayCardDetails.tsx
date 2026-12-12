import { splitAtPropertyFees } from '../../model/bookingDetails';
import { dotted, hasPlaceInfo, lodgingBits } from '../../model/formatting';
import { stayRoom, stayRowPlace } from '../../model/stayPlaces';
import { dateOnly, stayNights, stayZone } from '../../model/tripModel';
import type { EnrichedStay, Place, StayRelation } from '../../model/types';
import { useHeroImageSelect } from '../../state/useHeroImageSelect';
import { useStayPlaceImagePersist } from '../../state/usePlaceImagePersist';
import { BookingClockNote } from '../day/BookingClockNote';
import { BookingDetails } from '../shared/BookingDetails';
import { GoogleBox } from './CardParts';
import { PackagesSection, PortCallsSection } from './DetailSections';
import { PlacePanel } from './PlacePanel';

// What a stay's card adds when it opens.

export function StayLines({ stay }: { stay: EnrichedStay }) {
  return (
    <>
      <BookingClockNote
        at={stay.checkInAt}
        bookingZone={stayZone(stay)}
        placeZone={stayRowPlace(stay, 'Check in')?.timeZone}
        label="Check-in"
      />
      <BookingClockNote
        at={stay.checkOutAt}
        bookingZone={stayZone(stay, 'Check out')}
        placeZone={stayRowPlace(stay, 'Check out')?.timeZone}
        label="Check-out"
      />
    </>
  );
}

export function StayExtras({ stay }: { stay: EnrichedStay }) {
  const date = dateOnly(stay.checkInAt);
  const room = dotted(lodgingBits(stayRoom(stay)));
  const nights = stayNights(stay);
  // Without a booking there are no charges to add a fee to.
  const { fees, rest } = stay.booking
    ? splitAtPropertyFees(stay.packages, nights, stay.booking.status)
    : { fees: [], rest: stay.packages };
  return (
    <>
      {stay.booking && (
        <BookingDetails
          booking={stay.booking}
          date={date}
          entityId={stay._id}
          room={room}
          fees={fees}
        />
      )}
      <PackagesSection packages={rest} nights={nights} date={date} />
      <PortCallsSection calls={stay.portCalls} />
    </>
  );
}

function StayPlace({
  stay,
  place,
  relation,
  date,
}: {
  stay: EnrichedStay;
  place: Place;
  relation: StayRelation;
  date: string;
}) {
  const heroSelect = useHeroImageSelect('stay', stay._id);
  const onAutoImage = useStayPlaceImagePersist(stay, relation);
  // An onboard stay's own photos are the vessel's; a terminal's photo is its place's.
  const onSelectImage = stay.onboard ? onAutoImage : heroSelect;
  return (
    <GoogleBox fromGoogle={Boolean(place.id)}>
      <PlacePanel
        place={place}
        date={date}
        onSelectImage={onSelectImage}
        onAutoImage={onAutoImage}
      />
    </GoogleBox>
  );
}

export function StayGoogle({
  stay,
  relation,
  date,
}: {
  stay: EnrichedStay;
  relation: StayRelation;
  date: string;
}) {
  const place = stayRowPlace(stay, relation);
  return place && hasPlaceInfo(place) ? (
    <StayPlace stay={stay} place={place} relation={relation} date={date} />
  ) : null;
}
