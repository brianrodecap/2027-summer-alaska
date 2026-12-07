import { cardTravelers, travelerName } from '../../model/cardTravelers';
import { transitWhenLabel } from '../../model/entityDetails';
import { dotted } from '../../model/formatting';
import { dateOnly } from '../../model/tripModel';
import type { EnrichedTransit } from '../../model/types';
import { useTravelerNames } from '../../state/useTravelerNames';
import { BookingDetails } from '../shared/BookingDetails';
import { CardLine, TravelerList } from './CardParts';
import { PackagesSection, RouteNotesSection } from './DetailSections';
import { FlightStatusSection } from './FlightStatusSection';

// What a transit's Depart card adds when it opens.

export function TransitLines({ transit }: { transit: EnrichedTransit }) {
  // "AS 273 · Alaska Airlines · operated by Horizon Air · Boeing 737-800",
  // leaving out whatever isn't recorded, and a carrier that an end already names (a
  // flying service's own dock).
  const ends = [transit.from.label, transit.to.label];
  const flight = dotted([
    transit.flightNumber,
    transit.carrier && !ends.includes(transit.carrier) && transit.carrier,
    transit.operatedBy && `operated by ${transit.operatedBy}`,
    transit.aircraft,
  ]);
  return (
    <>
      {/* the card is titled by where it leaves from */}
      <CardLine>
        {transit.to.label === transit.from.label ? 'Round trip' : `To ${transit.to.label}`}
      </CardLine>
      <CardLine>{transitWhenLabel(transit)}</CardLine>
      {flight && <CardLine quiet>{flight}</CardLine>}
      <FlightStatusSection transit={transit} />
    </>
  );
}

export function TransitExtras({ transit }: { transit: EnrichedTransit }) {
  const names = useTravelerNames();
  const date = dateOnly(transit.departsAt);
  return (
    <>
      <TravelerList
        travelers={cardTravelers({
          going: transit.travelers?.map((id) => travelerName(names, id)),
          seats: transit.seats,
          names,
        })}
      />
      {transit.booking && (
        <BookingDetails booking={transit.booking} date={date} entityId={transit._id} />
      )}
      <PackagesSection packages={transit.packages} date={date} />
      <RouteNotesSection routeInfo={transit.routeInfo} />
    </>
  );
}
