import { describe, expect, it } from 'vitest';

import { TEST_TODAY } from '../test/today';
import { attentionFor, type AttentionItem } from './attention';
import { buildLiveDays } from './liveDays';
import type { NwsAlert } from './nwsAlerts';
import { buildTripView, instantOf } from './tripModel';
import type {
  Activity,
  Booking,
  BookingStatus,
  Day,
  Note,
  NoteKind,
  Place,
  Scenario,
  Stay,
  Transit,
  TripData,
} from './types';

const ZONE = 'America/Anchorage';
const DATE = '2027-07-01';

const place = (id: string, label: string): Place => ({ id, label, timeZone: ZONE });
const HOTEL = place('p_hotel', 'Hotel');
const FAR = place('p_far', 'Far Town');
const NONE: ReadonlySet<string> = new Set();

function trip(over: Partial<TripData> = {}): TripData {
  return {
    trip: { _id: 'trip_t', name: 'Trip', travelers: [], images: [] },
    legs: [{ _id: 'leg_t', tripId: 'trip_t', name: 'Leg', skeletonAuthority: 'self', images: [] }],
    stays: [],
    transits: [],
    activities: [],
    scenarios: [],
    notes: [],
    bookings: [],
    travelModeOverrides: [],
    dayTitles: [],
    routes: [],
    ...over,
  };
}

function activity(id: string, time: string | null, over: Partial<Activity> = {}): Activity {
  return {
    _id: id,
    legId: 'leg_t',
    scenarioId: null,
    startAt: time ? `${DATE}T${time}` : null,
    durationMinutes: null,
    timeLabel: null,
    date: time ? null : DATE,
    text: id,
    place: HOTEL,
    bookingId: null,
    mealType: null,
    diningFormat: null,
    includedIn: null,
    options: null,
    travelers: null,
    images: [],
    ...over,
  };
}

const note = (id: string, kind: NoteKind, concerns: Note['concerns']): Note => ({
  _id: id,
  kind,
  text: `Text of ${id}`,
  concerns,
  images: [],
});

const aboutActivity = (id: string, noteId: string, kind: NoteKind = 'warning') =>
  note(noteId, kind, [{ entity: 'activity', id }]);

const booking = (id: string, status: BookingStatus): Booking => ({
  _id: id,
  status,
  pricing: null,
  confirmationNumber: null,
});

const stay = (over: Partial<Pick<Stay, 'checkInAt' | 'checkOutAt' | 'bookingId'>> = {}): Stay => ({
  _id: 's_night',
  legId: 'leg_t',
  scenarioId: null,
  checkInAt: '2027-06-30T16:00',
  checkOutAt: '2027-07-02T11:00',
  lodging: { place: HOTEL },
  bookingId: null,
  images: [],
  ...over,
});

const plan = (id: string, label: string, tone: Scenario['tone']): Scenario => ({
  _id: id,
  legId: 'leg_t',
  tone,
  label,
  icon: 'flight',
  images: [],
});

const alert = (id: string, expires: string): NwsAlert => ({
  id,
  event: `Event ${id}`,
  headline: `Headline ${id}`,
  severity: 'Severe',
  areaDesc: 'Area',
  description: 'Description',
  instruction: null,
  effective: '2027-07-01T00:00:00-08:00',
  expires,
});

const dayOf = (data: TripData): Day => {
  const view = buildTripView(data, TEST_TODAY);
  const live = buildLiveDays(view, data, {
    scenarioPicks: new Map(),
    routeVariantIds: new Map(),
    mealOptionPicks: new Map(),
  }).days;
  return live.find((d) => d.date === DATE)!;
};

// What the list holds at a wall-clock time in Anchorage.
function listAt(
  data: TripData,
  time: string,
  picked: ReadonlySet<string> = NONE,
  alerts: NwsAlert[] = [],
): AttentionItem[] {
  return attentionFor(dayOf(data), instantOf(`${DATE}T${time}`, ZONE) as number, picked, alerts);
}

const titles = (items: AttentionItem[]) => items.map((item) => item.title);

describe('warning notes', () => {
  const fixture = () =>
    trip({
      stays: [stay()],
      activities: [activity('Fuel up', '08:00'), activity('Hike', '14:00')],
      notes: [
        aboutActivity('Fuel up', 'n_fuel'),
        aboutActivity('Hike', 'n_trail'),
        aboutActivity('Hike', 'n_gear', 'info'),
        aboutActivity('Hike', 'n_history', 'footnote'),
      ],
    });

  it('lists only warnings, each with the item it is about', () => {
    expect(listAt(fixture(), '06:00')).toMatchObject([
      { kind: 'warning', title: 'Text of n_fuel', detail: 'Fuel up', time: '8:00am' },
      { kind: 'warning', title: 'Text of n_trail', detail: 'Hike', time: '2:00pm' },
    ]);
  });

  it('drops a warning once what it is about is over', () => {
    expect(titles(listAt(fixture(), '09:00'))).toEqual(['Text of n_trail']);
    expect(listAt(fixture(), '15:00')).toEqual([]);
  });

  it('keeps a warning on an item under way', () => {
    const under = trip({
      stays: [stay()],
      activities: [activity('Hike', '14:00', { durationMinutes: 120 })],
      notes: [aboutActivity('Hike', 'n_trail')],
    });
    expect(titles(listAt(under, '15:00'))).toEqual(['Text of n_trail']);
    expect(listAt(under, '16:01')).toEqual([]);
  });

  it('keeps a drive’s warning until it arrives', () => {
    const drive: Transit = {
      _id: 't_dalton',
      legId: 'leg_t',
      journeyId: null,
      scenarioId: null,
      mode: 'drive',
      travelers: null,
      from: HOTEL,
      to: FAR,
      departsAt: `${DATE}T06:30`,
      arrivesAt: `${DATE}T13:00`,
      routeId: null,
      routeVariant: null,
      bookingId: null,
      images: [],
    };
    const road = trip({
      stays: [stay()],
      transits: [drive],
      notes: [note('n_fuel', 'warning', [{ entity: 'transit', id: 't_dalton' }])],
    });
    expect(titles(listAt(road, '09:00'))).toEqual(['Text of n_fuel']);
    expect(listAt(road, '13:30')).toEqual([]);
  });

  it('lists a day’s own warning first, with nothing it is about', () => {
    const data = trip({
      stays: [stay()],
      activities: [activity('Hike', '14:00')],
      notes: [aboutActivity('Hike', 'n_trail'), note('n_day', 'warning', [{ date: DATE }])],
    });
    expect(listAt(data, '15:00')).toMatchObject([
      { key: 'day:n_day', title: 'Text of n_day', detail: null, time: null },
    ]);
    expect(titles(listAt(data, '06:00'))).toEqual(['Text of n_day', 'Text of n_trail']);
  });

  it('ignores a warning about another day', () => {
    const data = trip({
      stays: [stay()],
      notes: [note('n_other', 'warning', [{ date: '2027-07-09' }])],
    });
    expect(listAt(data, '06:00')).toEqual([]);
  });

  it('lists a warning on a plan shown, not on one that is not', () => {
    const data = trip({
      stays: [stay()],
      scenarios: [plan('c_fly', 'Fly', 'ideal'), plan('c_drive', 'Drive', 'alternate')],
      activities: [
        activity('Flight', '08:00', { scenarioId: 'c_fly' }),
        activity('Road', '08:00', { scenarioId: 'c_drive' }),
      ],
      notes: [aboutActivity('Flight', 'n_flight'), aboutActivity('Road', 'n_road')],
    });
    const shown = titles(listAt(data, '06:00'));
    expect(shown).toContain('Text of n_flight');
    expect(shown).not.toContain('Text of n_road');
  });
});

describe('weather alerts', () => {
  it('lead the list, until they expire', () => {
    const data = trip({
      stays: [stay()],
      activities: [activity('Hike', '14:00')],
      notes: [aboutActivity('Hike', 'n_trail')],
    });
    const alerts = [alert('a1', '2027-07-01T12:00:00-08:00')];
    expect(listAt(data, '10:00', NONE, alerts)).toMatchObject([
      {
        key: 'alert:a1',
        kind: 'alert',
        title: 'Event a1',
        detail: 'Headline a1',
        time: null,
      },
      { kind: 'warning' },
    ]);
    expect(titles(listAt(data, '12:00', NONE, alerts))).toEqual(['Text of n_trail']);
  });
});

describe('a weather alert', () => {
  it('carries its severity and all it says', () => {
    const data = trip({ stays: [stay()] });
    const full = { ...alert('a1', '2027-07-01T12:00:00-08:00'), instruction: 'Secure objects.' };
    expect(listAt(data, '10:00', NONE, [full])).toMatchObject([
      { severity: 'Severe', more: 'Description\n\nSecure objects.\n\nArea' },
    ]);
  });
});

describe('weather alerts without a headline or an end', () => {
  const data = trip({ stays: [stay()] });
  const bare = (id: string, expires: string | null): NwsAlert => ({
    ...alert(id, expires as string),
    headline: null,
  });

  it('say when they end, from the description', () => {
    expect(listAt(data, '10:00', NONE, [bare('a1', '2027-07-01T12:00:00-08:00')])).toMatchObject([
      { detail: 'Description · until 12:00pm' },
    ]);
  });

  it('stay listed when no end is given', () => {
    expect(listAt(data, '10:00', NONE, [bare('a1', null)])).toMatchObject([
      { key: 'alert:a1', detail: 'Description' },
    ]);
  });
});

describe('a plan to choose', () => {
  const fixture = () =>
    trip({
      stays: [stay()],
      scenarios: [plan('c_fly', 'Fly', 'ideal'), plan('c_drive', 'Drive', 'alternate')],
      activities: [
        activity('Flight', '08:00', { scenarioId: 'c_fly' }),
        activity('Road', '09:30', { scenarioId: 'c_drive' }),
      ],
    });

  it('is listed until the plan showing begins', () => {
    expect(listAt(fixture(), '06:00')).toMatchObject([
      { kind: 'decision', title: 'Choose a plan', detail: 'Fly or Drive', time: '8:00am' },
    ]);
    expect(listAt(fixture(), '07:59')).toHaveLength(1);
    expect(listAt(fixture(), '08:00')).toEqual([]);
  });

  it('ends when a plan holding only a nested choice begins', () => {
    const nested = trip({
      stays: [stay()],
      scenarios: [
        { ...plan('c_a', 'A', 'ideal'), date: DATE },
        { ...plan('c_b', 'B', 'alternate'), date: DATE },
        { ...plan('c_a1', 'A one', 'ideal'), parentScenarioId: 'c_a' },
        { ...plan('c_a2', 'A two', 'alternate'), parentScenarioId: 'c_a' },
      ],
      activities: [
        activity('Inside one', '08:00', { scenarioId: 'c_a1' }),
        activity('Inside two', '08:00', { scenarioId: 'c_a2' }),
        activity('Other', '08:00', { scenarioId: 'c_b' }),
      ],
    });
    const decisions = (time: string) =>
      listAt(nested, time).filter((item) => item.kind === 'decision');
    expect(decisions('06:00').map((item) => item.time)).toEqual(['8:00am', '8:00am']);
    expect(decisions('08:30')).toEqual([]);
  });

  it('is not listed once the reader has chosen', () => {
    const [item] = listAt(fixture(), '06:00');
    const groupKey = item.key.replace('plan:', '');
    expect(listAt(fixture(), '06:00', new Set([groupKey]))).toEqual([]);
  });

  it('is not listed for a day with one plan', () => {
    const single = trip({
      stays: [stay()],
      scenarios: [plan('c_fly', 'Fly', 'ideal')],
      activities: [activity('Flight', '08:00', { scenarioId: 'c_fly' })],
    });
    expect(listAt(single, '06:00')).toEqual([]);
  });
});

describe('a booking to make', () => {
  const withStatus = (status: BookingStatus) =>
    trip({
      stays: [stay()],
      bookings: [booking('b_1', status)],
      activities: [activity('Tour', '10:00', { bookingId: 'b_1' })],
    });

  it('is listed for one still being planned or only requested', () => {
    expect(listAt(withStatus('planning'), '06:00')).toMatchObject([
      { kind: 'todo', title: 'Tour', detail: 'Still to book', time: '10:00am' },
    ]);
    expect(listAt(withStatus('requested'), '06:00')).toMatchObject([
      { kind: 'todo', detail: 'Requested, not confirmed' },
    ]);
  });

  it('is not listed for one made, cancelled or past', () => {
    expect(listAt(withStatus('booked'), '06:00')).toEqual([]);
    expect(listAt(withStatus('cancelled'), '06:00')).toEqual([]);
    expect(listAt(withStatus('planning'), '11:00')).toEqual([]);
  });

  it('is listed once for a booking two items share', () => {
    const data = trip({
      stays: [stay()],
      bookings: [booking('b_1', 'planning')],
      activities: [
        activity('Tour', '10:00', { bookingId: 'b_1' }),
        activity('Tour again', '15:00', { bookingId: 'b_1' }),
      ],
    });
    expect(titles(listAt(data, '06:00'))).toEqual(['Tour']);
  });

  it('stays listed for tonight’s lodging after check-in time', () => {
    const data = trip({
      stays: [stay({ checkInAt: `${DATE}T16:00`, bookingId: 'b_1' })],
      bookings: [booking('b_1', 'planning')],
    });
    expect(titles(listAt(data, '20:00'))).toEqual(['Check in · Hotel']);
  });
});

describe('order', () => {
  it('puts weather first, a plan and notes in time order', () => {
    const data = trip({
      stays: [stay()],
      scenarios: [plan('c_fly', 'Fly', 'ideal'), plan('c_drive', 'Drive', 'alternate')],
      bookings: [booking('b_1', 'planning')],
      activities: [
        activity('Flight', '08:00', { scenarioId: 'c_fly' }),
        activity('Road', '08:00', { scenarioId: 'c_drive' }),
        activity('Tour', '07:00', { bookingId: 'b_1' }),
        activity('Hike', '12:00'),
      ],
      notes: [aboutActivity('Hike', 'n_trail')],
    });
    const items = listAt(data, '05:00', NONE, [alert('a1', '2027-07-01T09:00:00-08:00')]);
    expect(items.map((item) => item.kind)).toEqual(['alert', 'todo', 'decision', 'warning']);
  });
});
