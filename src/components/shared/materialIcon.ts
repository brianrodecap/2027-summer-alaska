import AddIcon from '@mui/icons-material/Add';
import AirIcon from '@mui/icons-material/Air';
import AltRouteIcon from '@mui/icons-material/AltRoute';
import AnchorIcon from '@mui/icons-material/Anchor';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AttractionsIcon from '@mui/icons-material/Attractions';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import BakeryDiningIcon from '@mui/icons-material/BakeryDining';
import CabinIcon from '@mui/icons-material/Cabin';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import CallIcon from '@mui/icons-material/Call';
import CallMergeIcon from '@mui/icons-material/CallMerge';
import CelebrationIcon from '@mui/icons-material/Celebration';
import CheckIcon from '@mui/icons-material/Check';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CloseIcon from '@mui/icons-material/Close';
import CloudIcon from '@mui/icons-material/Cloud';
import CloudQueueIcon from '@mui/icons-material/CloudQueue';
import CommuteIcon from '@mui/icons-material/Commute';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteIcon from '@mui/icons-material/Delete';
import DirectionsIcon from '@mui/icons-material/Directions';
import DirectionsBikeIcon from '@mui/icons-material/DirectionsBike';
import DirectionsBusIcon from '@mui/icons-material/DirectionsBus';
import DirectionsCarIcon from '@mui/icons-material/DirectionsCar';
import DirectionsWalkIcon from '@mui/icons-material/DirectionsWalk';
import DownloadIcon from '@mui/icons-material/Download';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import EditIcon from '@mui/icons-material/Edit';
import EventIcon from '@mui/icons-material/Event';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import FilterListIcon from '@mui/icons-material/FilterList';
import FitScreenIcon from '@mui/icons-material/FitScreen';
import FlightIcon from '@mui/icons-material/Flight';
import FlightTakeoffIcon from '@mui/icons-material/FlightTakeoff';
import GrainIcon from '@mui/icons-material/Grain';
import GroupIcon from '@mui/icons-material/Group';
import HelpOutlineIcon from '@mui/icons-material/Help';
import HikingIcon from '@mui/icons-material/Hiking';
import HotelIcon from '@mui/icons-material/Hotel';
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty';
import IndeterminateCheckBoxIcon from '@mui/icons-material/IndeterminateCheckBox';
import InfoIcon from '@mui/icons-material/Info';
import KitchenIcon from '@mui/icons-material/Kitchen';
import LandscapeIcon from '@mui/icons-material/Landscape';
import LightModeIcon from '@mui/icons-material/LightMode';
import LinkIcon from '@mui/icons-material/Link';
import LocalBarIcon from '@mui/icons-material/LocalBar';
import LocalCafeIcon from '@mui/icons-material/LocalCafe';
import LocalGasStationIcon from '@mui/icons-material/LocalGasStation';
import LocalGroceryStoreIcon from '@mui/icons-material/LocalGroceryStore';
import LocalOfferIcon from '@mui/icons-material/LocalOffer';
import LuggageIcon from '@mui/icons-material/Luggage';
import MapIcon from '@mui/icons-material/Map';
import MenuIcon from '@mui/icons-material/Menu';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import MuseumIcon from '@mui/icons-material/Museum';
import NearMeIcon from '@mui/icons-material/NearMe';
import NoteAddIcon from '@mui/icons-material/NoteAdd';
import PaidIcon from '@mui/icons-material/Paid';
import PaletteIcon from '@mui/icons-material/Palette';
import ParkIcon from '@mui/icons-material/Park';
import PauseIcon from '@mui/icons-material/Pause';
import PetsIcon from '@mui/icons-material/Pets';
import PlaceIcon from '@mui/icons-material/Place';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import RedeemIcon from '@mui/icons-material/Redeem';
import RemoveIcon from '@mui/icons-material/Remove';
import RequestQuoteIcon from '@mui/icons-material/RequestQuote';
import RestaurantIcon from '@mui/icons-material/Restaurant';
import RouteIcon from '@mui/icons-material/Route';
import RvHookupIcon from '@mui/icons-material/RvHookup';
import ScheduleIcon from '@mui/icons-material/Schedule';
import SearchIcon from '@mui/icons-material/Search';
import SettingsIcon from '@mui/icons-material/Settings';
import SignpostIcon from '@mui/icons-material/Signpost';
import SportsBarIcon from '@mui/icons-material/SportsBar';
import StarIcon from '@mui/icons-material/Star';
import StorefrontIcon from '@mui/icons-material/Storefront';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import TakeoutDiningIcon from '@mui/icons-material/TakeoutDining';
import TerrainIcon from '@mui/icons-material/Terrain';
import ThermostatIcon from '@mui/icons-material/Thermostat';
import TodayIcon from '@mui/icons-material/Today';
import TrendingFlatIcon from '@mui/icons-material/TrendingFlat';
import UndoIcon from '@mui/icons-material/Undo';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import WarningIcon from '@mui/icons-material/Warning';
import WaterIcon from '@mui/icons-material/Water';
import WaterDropIcon from '@mui/icons-material/WaterDrop';
import WavesIcon from '@mui/icons-material/Waves';
import type { SvgIconProps } from '@mui/material/SvgIcon';
import { type ComponentType, createElement, type ReactElement } from 'react';

import type { Activity, DiningFormat, Transit, TravelMode } from '../../model/types';

// Every Material Symbols icon *name string* used in the trip data or ported
// from the old app's render code (Scenario.icon, Route variant tones, dining
// formats, day-list row fallbacks) mapped to its @mui/icons-material
// component — one central registry instead of a per-file lookup each place
// that used to render `<md-icon>${name}</md-icon>` needs.
type IconComponent = ComponentType<SvgIconProps>;

const ICONS: Record<string, IconComponent> = {
  note_add: NoteAddIcon,
  air: AirIcon,
  cloud_queue: CloudQueueIcon,
  directions: DirectionsIcon,
  grain: GrainIcon,
  light_mode: LightModeIcon,
  thermostat: ThermostatIcon,
  water_drop: WaterDropIcon,
  waves: WavesIcon,
  hotel: HotelIcon,
  expand_more: ExpandMoreIcon,
  delete: DeleteIcon,
  directions_car: DirectionsCarIcon,
  directions_walk: DirectionsWalkIcon,
  directions_bike: DirectionsBikeIcon,
  directions_bus: DirectionsBusIcon,
  flight: FlightIcon,
  flight_takeoff: FlightTakeoffIcon,
  cloud: CloudIcon,
  redeem: RedeemIcon,
  local_offer: LocalOfferIcon,
  restaurant: RestaurantIcon,
  takeout_dining: TakeoutDiningIcon,
  kitchen: KitchenIcon,
  signpost: SignpostIcon,
  event: EventIcon,
  more_vert: MoreVertIcon,
  place: PlaceIcon,
  trending_flat: TrendingFlatIcon,
  landscape: LandscapeIcon,
  route: RouteIcon,
  alt_route: AltRouteIcon,
  museum: MuseumIcon,
  palette: PaletteIcon,
  attractions: AttractionsIcon,
  info: InfoIcon,
  park: ParkIcon,
  hiking: HikingIcon,
  cabin: CabinIcon,
  rv_hookup: RvHookupIcon,
  local_cafe: LocalCafeIcon,
  bakery_dining: BakeryDiningIcon,
  local_bar: LocalBarIcon,
  sports_bar: SportsBarIcon,
  local_grocery_store: LocalGroceryStoreIcon,
  local_gas_station: LocalGasStationIcon,
  pets: PetsIcon,
  water: WaterIcon,
  terrain: TerrainIcon,
  storefront: StorefrontIcon,
  schedule: ScheduleIcon,
  hourglass_empty: HourglassEmptyIcon,
  anchor: AnchorIcon,
  paid: PaidIcon,
  request_quote: RequestQuoteIcon,
  group: GroupIcon,
  call: CallIcon,
  call_merge: CallMergeIcon,
  calendar_month: CalendarMonthIcon,
  help_outline: HelpOutlineIcon,
  check_circle: CheckCircleIcon,
  indeterminate_check_box: IndeterminateCheckBoxIcon,
  star: StarIcon,
  warning: WarningIcon,
  filter_list: FilterListIcon,
  link: LinkIcon,
  commute: CommuteIcon,
  content_copy: ContentCopyIcon,
  check: CheckIcon,
  celebration: CelebrationIcon,
  add: AddIcon,
  close: CloseIcon,
  swap_horiz: SwapHorizIcon,
  play_arrow: PlayArrowIcon,
  auto_awesome: AutoAwesomeIcon,
  visibility: VisibilityIcon,
  visibility_off: VisibilityOffIcon,
  search: SearchIcon,
  remove: RemoveIcon,
  pause: PauseIcon,
  near_me: NearMeIcon,
  fit_screen: FitScreenIcon,
  edit: EditIcon,
  drag_indicator: DragIndicatorIcon,
  arrow_back: ArrowBackIcon,
  auto_fix_high: AutoFixHighIcon,
  today: TodayIcon,
  undo: UndoIcon,
  download: DownloadIcon,
  luggage: LuggageIcon,
  map: MapIcon,
  settings: SettingsIcon,
  menu: MenuIcon,
};

export function materialIcon(name: string | null | undefined): IconComponent {
  return (name && ICONS[name]) || HelpOutlineIcon;
}

// Every icon name this registry can render, alphabetized for the Scenario
// edit form's icon picker — there's no domain-specific order for an icon
// list the way chronological order fits a date-based dropdown.
export const ICON_NAMES = Object.keys(ICONS).sort();

// Picking an icon *component* based on render-time data (a name string that
// varies by row/scenario/dining format) and then rendering it as a JSX tag
// (`<Icon .../>`) trips react-hooks/static-components — React can't tell the
// selection is a stable lookup rather than a component freshly defined on
// every render. Building the element with createElement instead of JSX
// sidesteps that, and keeps this lookup function (not a component itself) out
// of RowLeadingDot.tsx's Fast-Refresh-sensitive component file.
export function renderMaterialIcon(
  name: string | null | undefined,
  props?: SvgIconProps,
): ReactElement {
  return createElement(materialIcon(name), props);
}

const DEFAULT_PLACE_ICON = 'place';

export const DINING_FORMAT_ICON: Record<DiningFormat, string> = {
  included: 'redeem',
  package: 'local_offer',
  'included-with-activity': 'link',
  'included-with-transit': 'commute',
  'sit-down': 'restaurant',
  'grab-and-go': 'takeout_dining',
  drivethru: 'directions_car',
  'self-catered': 'kitchen',
};

// Activities don't carry an explicit category field — a committed meal's
// diningFormat is the only synchronous signal richer than "does this
// activity name a place at all". Shared by the day list's card
// (ActivityRow) and DayMapSidebar's markers, so both agree on which icon represents a given activity.
export function activityRowIconName(activity: Pick<Activity, 'diningFormat' | 'place'>): string {
  if (activity.diningFormat) return DINING_FORMAT_ICON[activity.diningFormat];
  if (activity.place) return DEFAULT_PLACE_ICON;
  return 'event';
}

// Shared by the day list's transit card (DayTimeline's
// TransitBoundaryNode) and DayMapSidebar's markers, so both agree on which
// icon represents a given Transit.
export function transitModeIconName(transit: Pick<Transit, 'mode'>): string {
  return transit.mode === 'flight' ? 'flight' : 'directions_car';
}

export const ROUTE_TONE_ICON: Record<string, string> = {
  direct: 'trending_flat',
  scenic: 'landscape',
};

export const TRAVEL_MODE_ICON: Record<TravelMode, string> = {
  DRIVE: 'directions_car',
  WALK: 'directions_walk',
  BICYCLE: 'directions_bike',
  TRANSIT: 'directions_bus',
};
