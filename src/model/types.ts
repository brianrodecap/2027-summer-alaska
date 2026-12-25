// TypeScript re-expression of docs/data-model.html's schema. The schema itself is not
// redesigned here — every shape below mirrors that document's own field lists exactly.
import type { DayKind } from './dayKind';
import type { DayVisits } from './dayMap';
import type { TimelineEvent } from './timeline';
import type { TripClock, ZonedTime } from './tripModel';

// 'requested': the seller has the order but hasn't confirmed it yet ("booking
// request received, payment to be processed") — committed money, not a
// confirmed booking.
export type BookingStatus = 'planning' | 'requested' | 'booked' | 'cancelled';

// Trip and Leg carry no status of their own — it's computed by rolling up
// the booking.status (and Package.status) of every leaf entity underneath
// them (see tripModel.ts's legBookingProgress/tripBookingProgress): 'booked'
// once every leaf with a booking is booked, 'unplanned' when none are,
// 'partial' otherwise. A Leg with its own booking (a whole-leg bundle like a
// cruise fare) is judged on that booking alone, rather than diluted by
// unbooked odds and ends (shore excursions, included meals) underneath it.
export type BookingProgress = 'booked' | 'partial' | 'unplanned';

// A Google Places photo, stored by its place id — the one Places value
// Google's terms let us keep. Google's photo *names* expire (a stored media
// URL eventually 400s), so none is ever stored: the link is built when the
// image renders, from a freshly fetched name (see placePhotos.ts). A photo a
// viewer picked keeps its author and size so the same photo can be found
// again; with neither, it's the place's primary (first-listed) photo.
export interface PlacePhotoRef {
  placeId: string;
  author?: string;
  widthPx?: number;
  heightPx?: number;
  // Which of several photos sharing that author and size (0 = the first
  // listed); absent when it was the only one.
  nth?: number;
}

// Either a plain web image or a Google Places photo. A place photo's credit is
// null when stored: its author comes back from Google with the photo itself.
export type Image = { credit: string | null; caption: string | null } & (
  { uri: string } | { placePhoto: PlacePhotoRef }
);

export interface Money {
  amount: number;
  currency: string;
}

// When a price line is paid: at the property (a hotel that charges on
// arrival, a resort fee due at check-in), by a due date (a balance owed
// before departure), or on a date it already was (a deposit paid on the day
// the cruise was booked). Absent means paid when booked, with no date worth
// recording — the common case. { paidAt } is the same "paid", plus the date,
// for a payment made apart from the booking itself.
export type Payable = 'atProperty' | { dueBy: string } | { paidAt: string };

// One traveler's share of a booking that the document itemizes per person
// (an airline ticket, a cruise fare). Seats aren't here: a seat belongs to one
// flight, not to the whole booking, so it lives on Transit.seats instead.
export interface PassengerFare {
  travelerId: string; // Trip.travelers[].id
  fare: Money;
  ticketNumber?: string;
  payable?: Payable;
}

// A charge that doesn't change with how many travelers come along — a room
// or cabin rate, a resort fee, a booking's transportation fee. Labeled as the
// document prints it, so the budget can say what the fixed part is made of.
export interface FixedCharge {
  label: string;
  amount: Money;
  payable?: Payable;
}

// A booking's price, split by what it scales with: the per-traveler fares
// (grow with each added traveler) and the fixed charges (don't). Either part
// may be empty. The total is always their sum (bookingCost in bookings.ts),
// never stored alongside them, so it can't drift. The split is what lets the
// budget answer "what would another traveler, or another family, cost?" —
// a hotel room is fixed per booking, so another family is another booking.
export interface Pricing {
  perTraveler: PassengerFare[];
  fixed: FixedCharge[];
}

export interface BookedThrough {
  name: string;
  confirmationNumber: string | null;
}

// Its own collection (bookings.json), referenced by bookingId from every
// Leg/Stay/Transit/Activity/MealOption it pays for — one booking can cover
// several entities (a round-trip ticket covers two Transits), so it's stored
// once and never embedded. See bookings.ts for the readers' accessors.
export interface Booking {
  _id: string;
  status: BookingStatus;
  pricing: Pricing | null;
  confirmationNumber: string | null;
  bookedThrough?: string | BookedThrough;
}

export interface Traveler {
  id: string;
  name: string;
  age?: number;
}

export interface Trip {
  _id: string;
  name: string;
  summary?: string | null;
  travelers: Traveler[];
  // Whether the party brings pets along — absent means no. Decides whether a
  // booking's pet policies (a ban, a cleaning fee) matter to this trip.
  pets?: boolean;
  images: Image[];
}

// A trip's date span isn't authored on Trip itself — it's computed as the
// outer bound of its own Legs (see tripModel.ts's tripDateRange), the same
// "computed, not duplicated" treatment as the Day view. null for a trip
// with no Legs yet.
export interface DateRange {
  startDate: string;
  endDate: string;
}

// No startDate/endDate — a Leg's own date span is computed as the outer
// bound of whichever Stay/Transit/Activity documents carry its _id as their
// legId (tripModel.ts's legDateRange), the same "computed, not duplicated"
// treatment Trip's own span already gets from its Legs. A brand-new Leg with
// nothing attached to it yet simply has no span until its first Stay/
// Transit/Activity is added.
export interface Leg {
  _id: string;
  tripId: string;
  name: string;
  skeletonAuthority: 'self' | 'operator';
  bookingId?: string | null;
  images: Image[];
}

// A pinned Google Place ID (or null for a named-but-unresolvable point) plus a display
// label. Reused verbatim for Activity.place, Stay.lodging, Route places[].place,
// and Transit from/to.
// showWeather/showElevation are opt-in per occurrence, not per physical place — the
// same real-world place named on two different entities (or on Transit's two distinct
// endpoints) can show conditions on one and not the other, so each Place value carries
// its own pair rather than the toggle living once on some shared/canonical place record.
// Only meaningful once id/label actually name a resolvable place — see PlaceConditionsLine.
export interface Place {
  id: string | null;
  label: string;
  // The IANA zone the place keeps its clocks in ("America/Anchorage"), as Google
  // reported it when the place was picked or searched. Absent when not known.
  timeZone?: string;
  images?: Image[];
  showWeather?: boolean;
  showElevation?: boolean;
  // On a cruise, a venue aboard the ship (dining room, theater) that has a real
  // place id: it's never ashore, so the port-call warnings skip it.
  onboard?: boolean;
  // Fallback contact details for a place that hasn't been resolved to a real
  // Google Place id yet (or never will be) — once a real id exists, the
  // Places API lookup is the live source of truth for phone/website (see
  // PlaceDetails.phone/websiteUri in model/places.ts) and
  // these two fields are unnecessary, same "known but not yet resolved" role
  // Ref-less coordinates play elsewhere for a place with no id. `email` has
  // no Places API equivalent at all (Google doesn't expose one), so it's
  // shown from here regardless of whether the place ever gets a real id.
  phone?: string;
  website?: string;
  email?: string;
}

// Route's own from/to endpoints. Resolved against the Places API and
// persisted the same way Place is — the route planner relies on the stored id to
// auto-hydrate each variant's first and final leg's drive time (see
// recomputeVariant) without requiring a re-pick every time the route is
// reopened. Kept as its own type rather than reused Place, though, because a
// route's endpoint is frequently a whole city or highway junction
// ('Anchorage', 'Coldfoot') rather than one specific point — fine as a
// Directions-API duration lookup, but the wrong id to hand to a map/embed
// URL that plots one exact pin (see mapEmbedUrls/routeUrls in
// dayMap.ts, which draw only from Transit.from/to and
// variants[].places[].place, never from a Route's own from/to). This type
// exists so that boundary has to be crossed on purpose.
export interface RouteEndpoint {
  id: string | null;
  label: string;
  timeZone?: string; // as on Place: a city or junction keeps one clock
}

export interface Lodging {
  place: Place;
  roomType?: string | null;
  roomNumber?: string | null;
  campsite?: string | null;
  bedConfiguration?: string;
  // reserved-campsite-only extensions
  partySize?: number;
  equipment?: string;
  vehicleCount?: number;
}

export interface Package {
  _id: string;
  name: string;
  status: BookingStatus;
  cost: Money | null;
  confirmationNumber: string | null;
  benefits: string[] | null;
  travelers: string[] | null; // Trip.travelers[].id; null = whole party
  payable?: Payable;
  // 'night': cost is a nightly rate (a hotel's parking per day) on a Stay, and
  // the total is cost × the Stay's nights — computed, never stored, so it
  // follows the Stay's dates. Absent: cost is charged once.
  per?: 'night';
}

// What every Stay carries, whether it is a room that stays put or a berth that
// moves.
interface StayBase {
  _id: string;
  legId: string;
  scenarioId: string | null;
  checkInAt: string;
  checkOutAt: string;
  // The IANA zone checkInAt/checkOutAt are stated on when the booking's clock
  // isn't its place's; absent or null reads them on the place's (stayZone).
  clockZone?: string | null;
  bookingId: string | null;
  packages?: Package[] | null;
  images: Image[];
}

// A stay at a fixed place: a hotel room, a cabin, a campsite. Where you sleep
// is where you are, so Check in, Staying and Check out all sit at its place.
export interface LodgingStay extends StayBase {
  lodging: Lodging | null;
  onboard?: undefined;
  portCalls?: undefined;
}

// What an onboard stay rides on.
export type OnboardKind = 'ship' | 'train';

// A berth that travels: a cruise cabin or a sleeper car. The vessel moves, so
// it has a name, never a Place. Guests get on and off at fixed places, which
// are where Check in and Check out sit; Staying, in between, has no place.
export interface Onboard {
  kind: OnboardKind;
  vessel: string;
  boardAt: Place;
  leaveAt: Place;
  // When boarding closes (all aboard), on the boarding place's clock: Check in
  // is a window from checkInAt to here.
  boardingEndsAt?: string;
  roomType?: string | null;
  roomNumber?: string | null;
  bedConfiguration?: string;
  // a ship's stateroom
  deckGroup?: string;
  shipZone?: string;
}

export interface OnboardStay extends StayBase {
  onboard: Onboard;
  lodging?: undefined;
  // A cruise's stops between embarking (checkInAt) and disembarking
  // (checkOutAt): each port, or a glacier the ship cruises past, with when
  // the ship arrives and when it leaves — all aboard. Shore plans have to fit
  // inside a port's window (see portCallWarningFor in tripModel.ts).
  portCalls?: PortCall[] | null;
}

export type Stay = LodgingStay | OnboardStay;

export interface PortCall {
  // 'port': the ship docks or anchors and guests go ashore; 'scenic': it
  // cruises past (Hubbard Glacier) and nobody leaves the ship.
  kind: 'port' | 'scenic';
  // A port's dock or cruise terminal, where its Ashore and All aboard rows
  // sit; a scenic stop's own place (the glacier, the park).
  place: Place;
  arrivesAt: string | null; // local date-time; null when not printed
  departsAt: string | null; // all aboard; null when not printed
}

export type TransitMode = 'drive' | 'flight' | 'ferry' | (string & {});

export interface Transit {
  _id: string;
  legId: string;
  journeyId: string | null;
  scenarioId: string | null;
  mode: TransitMode;
  carrier?: string;
  flightNumber?: string;
  operatedBy?: string; // codeshare operator, e.g. 'Horizon Air' for AS 2000 / QX 2000
  aircraft?: string;
  travelers: string[] | null; // Trip.travelers[].id; null = whole party
  seats?: SeatAssignment[];
  from: Place;
  to: Place;
  departsAt: string;
  arrivesAt: string | null; // null whenever routeId is set — never authored for a routed drive
  routeId: string | null;
  routeVariant: string | null;
  // A routed drive's from/to are usually general places (a whole city or
  // park), so maps, directions links and drive totals leave them out unless
  // this is set — e.g. a loop that starts and ends at one specific depot.
  showEndpointsOnMap?: boolean;
  // Routed drives only: the weather and elevation at the route's waypoints and at its
  // vias, on this drive's rows. Kept here, not on the Route, which drives share.
  showWaypointWeather?: boolean;
  showWaypointElevation?: boolean;
  showViaWeather?: boolean;
  showViaElevation?: boolean;
  bookingId: string | null;
  packages?: Package[] | null; // what the fare includes or adds (see Package)
  images: Image[];
}

// One traveler's seat on one specific Transit — per flight, not per booking,
// since the same ticket can seat a traveler differently on each leg.
export interface SeatAssignment {
  travelerId: string; // Trip.travelers[].id
  seat: string; // e.g. '22A'
  cabin?: string; // e.g. 'Coach'
  fareClass?: string; // booking class letter, e.g. 'N'
}

export type RoutePlaceKind = 'waypoint' | 'via';

// Calculated drive time/distance for one stretch of a route (from the
// previous place, or Depart, to this one; or, as a variant's finalTravel,
// from the last place to the route's own `to`). Never hand-typed —
// the route planner recomputes it from Google Directions whenever the stop
// sequence or endpoints change; stored only so the timeline can be built
// without an API call. miles is informational only — never fed into any
// time math.
export interface RouteTravel {
  minutes: number;
  miles?: number;
}

export interface RoutePlaceEntry {
  kind: RoutePlaceKind;
  place?: Place;
  coordinates?: { lat: number; lng: number }; // fallback only when place has no resolvable id
  label?: string; // used together with coordinates, when place is absent
  travel: RouteTravel;
  // Set while showing, never saved: what a city via is routed by in place of its
  // center (areaVias.ts) — a road point, or null where the road passes through anyway.
  routeBy?: string | null;
  // Authored time spent stopped here — a waypoint only (a via is a
  // pass-through with no stop). Absent = DEFAULT_WAYPOINT_DURATION_MINUTES.
  durationMinutes?: number;
}

export interface RouteVariant {
  // Names this variant within its route, for good: a Transit's routeVariant points at it,
  // so it never changes when the variant is relabeled, retoned or moved.
  id: string;
  tone: string; // e.g. 'scenic' | 'direct' — a route choice, not a go/no-go branch
  label: string;
  places: RoutePlaceEntry[];
  finalTravel: RouteTravel;
}

export interface Route {
  _id: string;
  from: RouteEndpoint;
  to: RouteEndpoint;
  variants: RouteVariant[];
  images: Image[];
}

export interface Scenario {
  _id: string;
  legId: string;
  tone: 'ideal' | 'alternate';
  label: string;
  icon: string;
  // Placement hint for a scenario with no Activity/Transit of its own yet —
  // consulted only while that's true (scenarioGroups.ts),
  // so the day list has somewhere to show its (empty, droppable) tab. Once a
  // real Activity/Transit points its scenarioId here, that content's own
  // date takes over as the real anchor and this is ignored, same as
  // Activity.date is superseded the moment a real startAt exists.
  date?: string;
  requiresScenarioId?: string[];
  parentScenarioId?: string;
  // The day's title while this scenario is selected; replaces the date's title.
  title?: string;
  images: Image[];
}

export type RefEntityKind =
  | 'trip'
  | 'leg'
  | 'stay'
  | 'transit'
  | 'route'
  | 'activity'
  | 'scenario'
  | 'package'
  | 'mealOption';

export type Ref =
  { entity: RefEntityKind; id: string } | { date: string } | { dateRange: [string, string] };

export type NoteKind = 'warning' | 'footnote' | 'info';

export interface Note {
  _id: string;
  kind: NoteKind;
  text: string;
  concerns: Ref[];
  images: Image[];
}

export type DiningFormat =
  | 'included'
  | 'package'
  | 'included-with-activity'
  | 'included-with-transit'
  | 'sit-down'
  | 'grab-and-go'
  | 'drivethru'
  | 'self-catered';

// Candidate shape used only by Activity.options, while a meal choice is genuinely
// undecided — deciding means promoting one candidate's 3 fields onto the Activity itself
// and clearing options back to null; the array never holds decided state. Still carries
// its own `_id` (a `mealOption` Ref target), since a Note can concern one specific
// candidate rather than the Activity as a whole — see notesForEntity in tripModel.ts.
export interface MealOption {
  _id: string;
  diningFormat: DiningFormat;
  place: Place | null;
  includedIn: Ref | null;
  // Whether this specific candidate's reservation has been made — independent of
  // includedIn: a 'package' option can be fully covered by a paid-up package
  // (includedIn.entity === 'package') while its actual table/time slot is still
  // unreserved. null for options where a reservation isn't a thing (walk-in venues).
  bookingId: string | null;
}

export type TimeLabel =
  | 'All day'
  | 'Sunrise'
  | 'Morning'
  | 'Midday'
  | 'Afternoon'
  | 'Sunset'
  | 'Evening'
  | 'Night'
  | 'Midnight'
  | (string & {});
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface Activity {
  _id: string;
  legId: string;
  scenarioId: string | null;
  startAt: string | null;
  durationMinutes: number | null; // null when unknown/point-in-time; see activityDurationMinutes
  timeLabel: TimeLabel | null;
  date: string | null; // set only when startAt is null
  // null when a Place or the meal type already names the row — see
  // activityHeadline (tripModel.ts), which every reader of this field's display
  // text goes through instead of reading .text directly.
  text: string | null;
  place: Place | null;
  // The IANA zone startAt is stated on when the booking's clock isn't its
  // place's (a tour on Arizona time at a canyon on Navajo time); absent or null
  // reads it on the place's (activityZone).
  clockZone?: string | null;
  bookingId: string | null;
  mealType: MealType | null;
  diningFormat: DiningFormat | null;
  includedIn: Ref | null;
  options: MealOption[] | null;
  travelers: string[] | null; // Trip.travelers[].id — excursions only
  packages?: Package[] | null; // what the booking includes or adds (see Package)
  images: Image[];
}

// Mirrors the Google Routes API's own travelMode enum values this site
// offers a picker for in the day timeline's travel line (see
// TravelModeOverride below and DayTimeline.tsx's TravelInfoControl) —
// TWO_WHEELER (mopeds/scooters) is a real fifth value Google supports, but
// nothing in this trip's data calls for it.
export type TravelMode = 'DRIVE' | 'WALK' | 'BICYCLE' | 'TRANSIT';

// A viewer's non-default travel-mode pick for one day-timeline segment (a
// consecutive pair of rows that each name a real Place) — segmentKey is that
// pair's own composite key (see listHops.ts), not a
// reference to any other entity, so this never appears in a Note.concerns
// Ref the way every other real content entity can. DRIVE is the default
// every segment already falls back to without one of these, so this list
// only ever holds a segment actually set to something else — picking DRIVE
// back removes its entry rather than storing it explicitly (see
// applyTravelModeSelection in editForms.ts).
export interface TravelModeOverride {
  segmentKey: string;
  mode: TravelMode;
}

// A title written for one date (dayTitles.json). Keyed by the date itself:
// days are computed, so there is no Day entity to hang it on.
export interface DayTitle {
  _id: string; // YYYY-MM-DD
  title: string;
}

// ---------- raw, as-loaded data ----------

export interface TripData {
  trip: Trip;
  legs: Leg[];
  stays: Stay[];
  transits: Transit[];
  activities: Activity[];
  bookings: Booking[];
  scenarios: Scenario[];
  notes: Note[];
  travelModeOverrides: TravelModeOverride[];
  dayTitles: DayTitle[];
  routes: Route[];
}

export interface TripsIndexEntry {
  slug: string;
  trip: Trip;
  legs: Leg[];
  stays: Stay[];
  transits: Transit[];
  activities: Activity[];
  bookings: Booking[];
  routes: Route[]; // shared by every trip
}

// ---------- enriched entities, as buildTripView produces them ----------

// Every enriched entity carries its resolved `booking` (from bookingId, see
// bookings.ts) alongside the raw id — a read-only convenience computed in
// buildTripView, never written back. Edits go through bookingId and the
// bookings collection.
export interface EnrichedMealOption extends MealOption {
  booking: Booking | null;
  bookingShare?: BookingShare;
  travelers: string[] | null; // resolved display names, not ids
  notes: Note[]; // this candidate's own notes, not the Activity's — only shown while it's the selected option
}

// Set on every entry that shares its booking with others, for the day list
// to show the booking and every sharer's notes once, on the first of them
// (tripModel.ts's withSharedBookings, rowShows).
export interface BookingShare {
  // liveDays.ts's withLiveShare re-picks it from the sharers the reader can
  // see; null when none is.
  firstId: string | null;
  // By start in real time, then id. A meal candidate names its meal (mealId):
  // it counts only while selected.
  sharers: { id: string; scenarioId: string | null; mealId?: string; notes: Note[] }[];
  notes: Note[]; // the sharers' notes, each once
}

// Anything that can hold a share: an entry, or a meal candidate.
export interface SharesBooking {
  _id: string;
  bookingShare?: BookingShare;
}

export interface EnrichedActivity extends Omit<Activity, 'options' | 'travelers'> {
  booking: Booking | null;
  bookingShare?: BookingShare;
  notes: Note[];
  hasWarningNote: boolean;
  warnings: string[]; // what its row flags (tripModel.ts's activityWarnings)
  travelers: string[] | null; // resolved display names, not ids
  options: EnrichedMealOption[] | null;
}

export type EnrichedStay = Stay & {
  booking: Booking | null;
  bookingShare?: BookingShare;
  notes: Note[];
  hasWarningNote: boolean;
};

export interface RouteStage {
  kind: RoutePlaceKind;
  key: string;
  zone: string | null; // the zone `key` is on (see stageTimesForVariant)
  // When the drive goes on from here, on the same clock as `key`: after the stop and
  // any Activity during it. Equal to `key` for a pass-through.
  leavesAt: string;
  place: Place;
  // The stop's own place, for looking things up there: place.id, what gets routed to,
  // differs for a city via (RoutePlaceEntry.routeBy).
  placeId: string | null;
}

export interface ResolvedRouteVariant {
  id: string;
  tone: string;
  label: string;
  stages: RouteStage[];
  arrivesAt: string;
  arrivesZone: string | null; // the zone `arrivesAt` is on
}

export interface ResolvedRouteInfo {
  variants: ResolvedRouteVariant[];
  selectedId: string;
  resolvedArrivesAt: string;
  resolvedArrivesZone: string | null;
}

export interface EnrichedTransit extends Omit<Transit, 'arrivesAt'> {
  booking: Booking | null;
  bookingShare?: BookingShare;
  routeInfo: ResolvedRouteInfo | null;
  arrivesAt: string | null; // overridden with the route walk's resolved arrival, when routed
  arrivesZone: string | null; // the zone arrivesAt is on: the walk's, else the destination's
  notes: Note[];
  hasWarningNote: boolean;
}

// ---------- day rows ----------

export type StayRelation = 'Overnight' | 'Check in' | 'Check out' | 'Staying';

// One row per timeline event — the day list's vocabulary. Only two things on
// the list are NOT events: the stay you are in the middle of ("Staying", a
// StayRow with no event) and a scenario box (BoxRow: its tab strip and the
// active branch's own rows). `key` is the row's sort instant (an event row's
// `event.at`), kept on every row because DayMapSidebar and the drag metas
// identify rows by it.
export interface ActivityRow {
  type: 'activity';
  event: TimelineEvent;
  activity: EnrichedActivity;
  key: string;
}

export interface StayRow {
  type: 'stay';
  // Check in / Check out / Overnight rows carry the stay's own boundary event;
  // a stay in progress has none.
  event: TimelineEvent | null;
  stay: EnrichedStay;
  relation: StayRelation;
  key: string;
  order: number; // when the row happens (orderInstant); event rows take it from their event (rowOrder)
}

export interface TransitBoundaryRow {
  type: 'transit';
  event: TimelineEvent;
  transit: EnrichedTransit;
  phase: 'depart' | 'arrive';
  key: string;
}

// A stop along the selected route variant.
export interface TransitStageRow {
  type: 'transit';
  event: TimelineEvent;
  transit: EnrichedTransit;
  phase: 'stage';
  stage: RouteStage;
  stageIndex: number; // its position in the variant's stages
  key: string;
}

export type TransitRow = TransitBoundaryRow | TransitStageRow;

// One end of a cruise's stop (Stay.portCalls): the ship arriving (Ashore, or
// the start of scenic cruising) or leaving (All aboard), at the call's place.
export interface PortCallRow {
  type: 'port';
  event: TimelineEvent;
  stay: EnrichedStay;
  call: PortCall;
  phase: 'arrive' | 'depart';
  key: string;
}

export interface BoxRow {
  type: 'box';
  key: string; // the box's anchor
  zone: string | null; // the clock its anchor reads on
  order: number; // when the anchor happens (orderInstant)
  // Every tab of the box: the active one carries the branch's rows, the others
  // are just chips. A day's top-level box lists all of its groups' tabs; a
  // nested box (inside a track's rows) lists one group's.
  tracks: ScenarioTrack[];
}

export type DayRow = ActivityRow | StayRow | TransitRow | PortCallRow | BoxRow;

// One tab of a scenario box on one date.
export interface ScenarioTrack {
  scenario: Scenario;
  notes: Note[];
  // The branch's own rows — empty for an inactive member, whose events aren't
  // in the timeline.
  rows: DayRow[];
  groupKey: string; // the scenario group the track belongs to
  active: boolean; // whether it is the group's active member
  // Every Activity/Transit/Stay id the scenario owns on this date (including
  // a nested group's), so a whole-group drag still moves the inactive
  // alternatives along with the active one even though their rows aren't in
  // `rows`.
  members: { activityIds: string[]; transitIds: string[]; stayIds: string[] };
}

// A calendar day's data-only frame: which leg it belongs to, the stays and
// transits that touch it, and its notes. Built once per trip load
// (buildTripView) — everything about what a day CONTAINS is derived per
// selection by buildLiveDays, which turns a frame into a full Day.
export interface DayFrame {
  date: string;
  dateLabel: string;
  leg: Leg;
  // Every leg whose computed range claims this date (`leg` is the first).
  legIds: string[];
  stays: EnrichedStay[]; // the stays overlapping this date
  transits: EnrichedTransit[]; // the transits departing this date
  // Transits that left an earlier day and are still under way on this date, so a
  // check against this day's rows sees them.
  earlierTransits: EnrichedTransit[];
  // Transits that leave the next date, so a check against an activity running
  // past midnight sees them.
  nextDayTransits: EnrichedTransit[];
  notes: Note[];
}

// A day as the reader is looking at it: a frame plus what the reader's current
// selections (scenario picks, route tones, meal choices) make of it — its rows,
// scenario tabs, header and the places its map touches.
// A place with a real Google Place id, so live readings can be looked up for it.
export type ResolvedPlace = Place & { id: string };

export interface Day extends DayFrame {
  location: string;
  // The places behind the header's live readings, each with a real Google id and each answering a
  // different question: sunrise/sunset track wherever the day actually
  // starts/ends (the first and last place with a resolvable id in
  // the day's rows), while every other reading comes from where you sleep, else
  // where the day ends. null wherever nothing resolves to a real geocodable
  // point.
  sunrisePlace: ResolvedPlace | null;
  sunsetPlace: ResolvedPlace | null;
  weatherPlace: ResolvedPlace | null;
  rows: DayRow[];
  // The day's top-level scenario tabs, flat (what the header and the follow
  // lookups read); the same tracks the day's top-level box row carries.
  scenarioTracks: ScenarioTrack[];
  // The places the day touches, which the map and route queries (dayMap.ts)
  // read instead of walking the rows.
  visits: DayVisits;
  // Each still-open meal's selected candidate (the timeline's own
  // selectedMeals): its diningFormat, which the rows' live overlap warnings
  // read so they agree with the route walk's timing, and its place, so the
  // live port-call check knows when the meal is ashore.
  selectedMeals: ReadonlyMap<string, MealOption>;
  // The trip's clock (tripClock), so the live overlap warnings read each time
  // the way the day list orders it.
  clock: TripClock;
  // The Transits/Activities in the live scenario scope that hold Packages on
  // this date (the timeline's own carriersOn), so a meal row lists the same
  // active candidates the timeline picked its selection from.
  mealCarriers: { packages?: Package[] | null; startsAt: ZonedTime }[];
  summary: string;
  // What kind of day it is (dayKind), for the poster's scene and stamp.
  kind: DayKind;
  // Whether a live stay is a cruise cabin, the one day wave height is worth asking for.
  aboard: boolean;
  title: string;
}

export interface LegSummary {
  leg: Leg;
  // The leg's own computed span (tripModel.ts's legDateRange) — not derived
  // from `days` below, since a boundary date shared with another leg is
  // owned by whichever leg sorts first for day-list/header purposes, but
  // still counts toward every leg touching it here.
  dateRange: DateRange | null;
  days: DayFrame[];
  notes: Note[];
  booking: Booking | null; // resolved from leg.bookingId — a whole-leg bundle, e.g. the cruise fare
  bookingProgress: BookingProgress;
  bookingPercent: number; // 0-100, see tripModel.ts's legBookingPercent — feeds BookingProgressBar
}

// ---------- budget ----------

export type BudgetBucket = 'spent' | 'pending' | 'estimated' | 'unplanned';

export interface BudgetTotals {
  spent: number;
  pending: number;
  estimated: number;
  unplannedCount: number;
  currency: string | null;
}

export type BudgetEntityKind = 'leg' | 'stay' | 'transit' | 'activity' | 'mealOption' | 'package';

export interface BudgetLineItem {
  entity: BudgetEntityKind;
  id: string;
  legId: string;
  label: string;
  date: string | null;
  // When an at-the-property charge falls due, when that isn't `date`: a Leg's
  // row has no date of its own (it groups under the Leg), but its onboard
  // charges are due once the Leg starts.
  dueOn?: string | null;
  booking: Booking;
}

// One priced part of a row's booking — a fare or a fixed charge — in the
// bucket its own payment timing puts it in (see Payable).
export interface BudgetLine {
  bucket: Exclude<BudgetBucket, 'unplanned'>;
  amount: Money;
  basis: 'perTraveler' | 'fixed';
  travelerId?: string; // a fare's traveler
}

// `bucket` is the row's overall state: 'pending' while any of its lines is
// still owed, 'unplanned' when it has no price at all.
export interface BudgetRow extends BudgetLineItem {
  bucket: BudgetBucket;
  lines: BudgetLine[];
}

export interface BudgetLegGroup {
  leg: Leg;
  totals: BudgetTotals;
  rows: BudgetRow[];
}

export interface BudgetDayGroup {
  day: DayFrame;
  totals: BudgetTotals;
  rows: BudgetRow[];
}

export interface BudgetTravelerGroup {
  name: string;
  totals: BudgetTotals;
}

export interface BudgetView {
  today: string;
  totals: BudgetTotals;
  // The costed part of `totals`, split by what it scales with (see Pricing).
  byBasis: { perTraveler: BudgetTotals; fixed: BudgetTotals };
  byLeg: BudgetLegGroup[];
  byDay: BudgetDayGroup[];
  byTraveler: BudgetTravelerGroup[];
}

// ---------- the computed trip view ----------

export interface TripView {
  trip: Trip;
  dateRange: DateRange | null;
  days: DayFrame[];
  legSummaries: LegSummary[];
  activitiesById: Map<string, EnrichedActivity>;
  staysById: Map<string, EnrichedStay>;
  transitsById: Map<string, EnrichedTransit>;
  scenariosById: Map<string, Scenario>;
  scenarioNotes: Map<string, Note[]>; // notes concerning each scenario, by scenario id
  routesById: Map<string, Route>;
  // The date the view was built for: what "past" and "ahead" mean in it.
  today: string;
  clock: TripClock; // the trip's (tripClock), built once with the view
  budget: BudgetView;
  bookingProgress: BookingProgress;
  bookingPercent: number;
}

// ---------- live selections — what a React caller feeds back into resolveTransitRoute
// in place of the model's own authored defaults. Today's vanilla-JS app read this off
// rendered DOM tab state; in the React app this is real state (TripSelectionsContext)
// passed in as plain arguments instead (see buildLiveDays for the scenario/route/meal
// picks that shape a whole day). ----------

export interface LiveRouteOverrides {
  selectedMeals?: ReadonlyMap<string, MealOption>;
  routeVariant?: string;
}
