import { describe, expect, it } from 'vitest';

import {
  activityFormFrom,
  applyActivityForm,
  applyRouteDelete,
  applyRouteForm,
  applyRouteSave,
  applyScenarioForm,
  applyScenarioSave,
  applyStayForm,
  applyTransitForm,
  applyTripForm,
  blankActivity,
  blankPackage,
  blankRouteVariant,
  blankStay,
  blankTransit,
  bookingCoverageLabels,
  NO_BOOKINGS,
  packagesFromForm,
  routeVariantOptions,
  stayFormFrom,
  transitFormFrom,
  tripFormFrom,
} from './editForms';
import { blankOnboardStay, findDuplicateMealActivity } from './editForms';
import type { Activity, Leg, Package, Route, Scenario, Transit, Trip, TripData } from './types';

// Synthetic fixture only — never the real public/data/routes.json, which is the
// site's live, actively-edited reference data rather than a fixed test fixture.
function syntheticRoute(): Route {
  return {
    _id: 'route_test',
    from: { id: 'place_a', label: 'Town A' },
    to: { id: 'place_b', label: 'Town B' },
    variants: [
      {
        id: 'direct',
        tone: 'direct',
        label: 'Highway',
        places: [
          {
            kind: 'waypoint',
            place: { id: 'place_w', label: 'Viewpoint' },
            travel: { minutes: 40 },
          },
        ],
        finalTravel: { minutes: 25 },
      },
      {
        id: 'scenic',
        tone: 'scenic',
        label: 'Back road',
        places: [{ kind: 'via', place: { id: 'place_v', label: 'Pass' }, travel: { minutes: 15 } }],
        finalTravel: { minutes: 90 },
      },
    ],
    images: [],
  };
}

describe('Route edit form apply logic', () => {
  it('round-trips an unchanged route through the form with no error', () => {
    const route = syntheticRoute();
    const form = structuredClone(route);
    const clone = structuredClone(route);
    const message = applyRouteForm(clone, form);
    expect(message).toBeNull();
    expect(clone.variants).toEqual(route.variants);
    expect(clone.from.label).toBe(route.from.label);
  });

  it('rejects a route with no variants', () => {
    const form: Route = {
      _id: 'x',
      from: { id: null, label: 'A' },
      to: { id: null, label: 'B' },
      variants: [],
      images: [],
    };
    const message = applyRouteForm(structuredClone(form), form);
    expect(message).toMatch(/at least one variant/);
  });

  it('rejects a variant place entry missing a Google Place ID', () => {
    const form: Route = {
      _id: 'x',
      from: { id: null, label: 'A' },
      to: { id: null, label: 'B' },
      variants: [
        {
          id: 'direct',
          tone: 'direct',
          label: 'Direct',
          places: [
            { kind: 'waypoint', place: { id: null, label: 'Somewhere' }, travel: { minutes: 10 } },
          ],
          finalTravel: { minutes: 5 },
        },
      ],
      images: [],
    };
    const message = applyRouteForm(structuredClone(form), form);
    expect(message).toMatch(/Google Place ID/);
  });

  it('rejects a negative final travel time', () => {
    const form: Route = {
      _id: 'x',
      from: { id: null, label: 'A' },
      to: { id: null, label: 'B' },
      variants: [
        { id: 'direct', tone: 'direct', label: 'Direct', places: [], finalTravel: { minutes: -1 } },
      ],
      images: [],
    };
    const message = applyRouteForm(structuredClone(form), form);
    expect(message).toMatch(/final travel time/);
  });

  it("rejects a negative waypoint stop duration, but accepts one that's left unset", () => {
    const form = syntheticRoute();
    expect(applyRouteForm(structuredClone(form), form)).toBeNull();
    form.variants[0].places[0].durationMinutes = -5;
    expect(applyRouteForm(structuredClone(form), form)).toMatch(/stop duration/);
  });
});

describe('route variant ids in the route form', () => {
  it('rejects a variant with no id and two variants that share one', () => {
    const shared = syntheticRoute();
    shared.variants[1].id = shared.variants[0].id;
    expect(applyRouteForm(structuredClone(shared), shared)).toBe(
      "Two variants share the id 'direct'.",
    );
    const missing = syntheticRoute();
    missing.variants[1].id = '';
    expect(applyRouteForm(structuredClone(missing), missing)).toBe('Every variant needs an id.');
    const fine = syntheticRoute();
    expect(applyRouteForm(structuredClone(fine), fine)).toBeNull();
  });

  it('refuses a route with an end Google does not know, until both are set', () => {
    for (const end of ['from', 'to'] as const) {
      const form = syntheticRoute();
      form[end] = { ...form[end], id: null };
      expect(applyRouteForm(structuredClone(form), form)).toMatch(
        /Drive times can't be worked out/,
      );
      form[end] = { id: 'place_set', label: 'Set' };
      expect(applyRouteForm(structuredClone(form), form)).toBeNull();
    }
  });

  it('gives each new variant its own id, and offers variants by id', () => {
    const route = syntheticRoute();
    const added = blankRouteVariant(route.variants);
    expect(added.id).toBeTruthy();
    expect(route.variants.map((v) => v.id)).not.toContain(added.id);
    expect(blankRouteVariant(route.variants).id).not.toBe(added.id);
    const renamed = { ...route, variants: route.variants.map((v) => ({ ...v, id: `id_${v.id}` })) };
    expect(routeVariantOptions(renamed).map((o) => o.value)).toEqual(['id_direct', 'id_scenic']);
  });
});

describe('the direct-variant rule in the route form', () => {
  it('rejects a via on the direct variant, and a second direct variant', () => {
    const viaOnDirect = syntheticRoute();
    viaOnDirect.variants[0].places.push({
      kind: 'via',
      place: { id: 'place_x', label: 'Cutoff' },
      travel: { minutes: 5 },
    });
    expect(applyRouteForm(structuredClone(viaOnDirect), viaOnDirect)).toMatch(/can't have vias/);

    const twoDirect = syntheticRoute();
    twoDirect.variants[1].tone = 'direct';
    expect(applyRouteForm(structuredClone(twoDirect), twoDirect)).toMatch(/exactly one 'direct'/);
  });

  it('starts a new route on direct and any later variant on scenic', () => {
    expect(blankRouteVariant().tone).toBe('direct');
    expect(blankRouteVariant(syntheticRoute().variants).tone).toBe('scenic');
  });
});

describe('Transit show-endpoints-on-maps opt-in', () => {
  const routed = (): Transit => ({
    ...blankTransit('leg_test', '2027-06-01'),
    routeId: 'route_test',
    routeVariant: 'direct',
  });

  it('stores the opt-in only when set on a routed Transit', () => {
    const transit = routed();
    const form = transitFormFrom(transit, NO_BOOKINGS);
    expect(form.showEndpointsOnMap).toBe(false);
    expect(applyTransitForm(transit, { ...form, showEndpointsOnMap: true })).toBeNull();
    expect(transit.showEndpointsOnMap).toBe(true);
    expect(applyTransitForm(transit, { ...form, showEndpointsOnMap: false })).toBeNull();
    expect('showEndpointsOnMap' in transit).toBe(false);
  });

  it('stores the weather and elevation opt-ins only on a routed Transit', () => {
    const transit = routed();
    const form = {
      ...transitFormFrom(transit, NO_BOOKINGS),
      showWaypointWeather: true,
      showViaElevation: true,
    };
    expect(applyTransitForm(transit, form)).toBeNull();
    expect(transit).toMatchObject({ showWaypointWeather: true, showViaElevation: true });
    expect('showViaWeather' in transit || 'showWaypointElevation' in transit).toBe(false);
    const unrouted = { routeId: null, arrivesDate: '2027-06-01', arrivesTime: '12:00' };
    expect(applyTransitForm(transit, { ...form, ...unrouted })).toBeNull();
    expect('showWaypointWeather' in transit || 'showViaElevation' in transit).toBe(false);
  });

  it('drops the opt-in once the route is cleared', () => {
    const transit = { ...routed(), showEndpointsOnMap: true };
    const form = {
      ...transitFormFrom(transit, NO_BOOKINGS),
      routeId: null,
      arrivesDate: '2027-06-01',
      arrivesTime: '12:00',
    };
    expect(applyTransitForm(transit, form)).toBeNull();
    expect('showEndpointsOnMap' in transit).toBe(false);
  });
});

describe('Transit seats', () => {
  it('drops the seat of a traveler no longer on board', () => {
    const transit = blankTransit('leg_test', '2027-06-01');
    const form = {
      ...transitFormFrom(transit, NO_BOOKINGS),
      arrivesDate: '2027-06-01',
      arrivesTime: '12:00',
      travelerIds: ['t_a'],
      seats: [
        { travelerId: 't_a', seat: '1A' },
        { travelerId: 't_b', seat: '1B' },
      ],
    };
    expect(applyTransitForm(transit, form)).toBeNull();
    expect(transit.seats).toEqual([{ travelerId: 't_a', seat: '1A' }]);
    expect(applyTransitForm(transit, { ...form, travelerIds: [] })).toBeNull();
    expect(transit.seats).toHaveLength(2);
  });
});

describe('applyScenarioSave', () => {
  const scenario = (id: string, tone: Scenario['tone']): Scenario => ({
    _id: id,
    legId: 'leg_test',
    tone,
    label: id,
    icon: 'help_outline',
    images: [],
    date: '2027-06-01',
  });
  const store = (scenarios: Scenario[]) => ({ scenarios, activities: [], transits: [] });

  it('refuses a brand-new second ideal with a message instead of writing anything', () => {
    const before = store([scenario('ideal', 'ideal')]);
    const result = applyScenarioSave(before, scenario('another', 'ideal'), true);
    expect(result).toEqual({ error: expect.stringContaining('already has an ideal') });
  });

  it('demotes the previous ideal and upserts both scenarios when an alternate is promoted', () => {
    const before = store([scenario('ideal', 'ideal'), scenario('alt', 'alternate')]);
    const result = applyScenarioSave(before, scenario('alt', 'ideal'), false);
    if (!('data' in result)) throw new Error('expected a saved store');
    expect(Object.fromEntries(result.data.scenarios.map((s) => [s._id, s.tone]))).toEqual({
      ideal: 'alternate',
      alt: 'ideal',
    });
  });
});

describe('the scenario form’s day title', () => {
  const base = (): Scenario => ({
    _id: 'plan',
    legId: 'leg_test',
    tone: 'ideal',
    label: 'Plan',
    icon: 'help_outline',
    images: [],
  });

  it('saves the day title trimmed', () => {
    const scenario = base();
    const form = { ...base(), title: '  Gates of the Arctic ' };
    expect(applyScenarioForm(scenario, form, [scenario])).toBeNull();
    expect(scenario.title).toBe('Gates of the Arctic');
  });

  it('removes the day title when the field is blank', () => {
    const scenario = { ...base(), title: 'Gates of the Arctic' };
    const form = { ...scenario, title: '   ' };
    expect(applyScenarioForm(scenario, form, [scenario])).toBeNull();
    expect(scenario.title).toBeUndefined();
  });
});

describe('trip form: pets', () => {
  const trip: Trip = { _id: 'trip_t', name: 'Test Trip', travelers: [], images: [] };

  it('stores pets only when the party brings them', () => {
    const on = applyTripForm(trip, { ...tripFormFrom(trip, 'test-trip'), pets: true }, []);
    expect(typeof on !== 'string' && on.trip.pets).toBe(true);
    const off = applyTripForm({ ...trip, pets: true }, tripFormFrom(trip, 'test-trip'), []);
    expect(typeof off !== 'string' && 'pets' in off.trip).toBe(false);
  });
});

describe('packagesFromForm', () => {
  const row = (overrides: Partial<Package>): Package => ({
    _id: 'p',
    name: 'Fee',
    status: 'booked',
    cost: { amount: 10, currency: 'USD' },
    confirmationNumber: null,
    benefits: null,
    travelers: null,
    ...overrides,
  });

  it('drops unnamed rows and a due date never picked', () => {
    expect(packagesFromForm([row({ name: ' ' })])).toBeNull();
    const [kept] = packagesFromForm([row({ payable: { dueBy: '' } })]) ?? [];
    expect('payable' in kept).toBe(false);
    const [atProperty] = packagesFromForm([row({ payable: 'atProperty' })]) ?? [];
    expect(atProperty.payable).toBe('atProperty');
  });

  it('keeps no charge settings on a package with no cost', () => {
    const [free] =
      packagesFromForm([row({ cost: null, per: 'night', payable: 'atProperty' })]) ?? [];
    expect('per' in free || 'payable' in free).toBe(false);
  });

  it('drops an emptied list from a transit instead of storing null', () => {
    const transit = { ...blankTransit('leg_t', '2027-07-01'), packages: [row({})] };
    const form = { ...transitFormFrom(transit, NO_BOOKINGS), packages: [] };
    form.departsTime = '08:00';
    form.arrivesDate = '2027-07-01';
    form.arrivesTime = '09:00';
    expect(applyTransitForm(transit, form)).toBeNull();
    expect('packages' in transit).toBe(false);
  });
});

describe('stay form: port calls', () => {
  it('keeps named stops, drops unfinished rows, and leaves a hotel with none', () => {
    const stay = blankStay('leg_t', '2027-07-17');
    const form = {
      ...stayFormFrom(stay, NO_BOOKINGS),
      checkInDate: '2027-07-17',
      checkInTime: '16:00',
      checkOutDate: '2027-07-24',
      checkOutTime: '08:00',
    };
    const juneau = {
      kind: 'port' as const,
      place: { id: 'place_juneau', label: 'Juneau' },
      arrivesAt: '2027-07-21T06:30',
      departsAt: '2027-07-21T16:15',
    };
    const blank = { ...juneau, place: { id: null, label: ' ' }, arrivesAt: null, departsAt: null };
    expect(applyStayForm(stay, { ...form, portCalls: [juneau, blank] })).toBeNull();
    expect(stay.portCalls).toEqual([juneau]);

    // Times entered with no port would be lost silently, so it is an error instead.
    const timedBlank = { ...juneau, place: { id: null, label: ' ' } };
    expect(applyStayForm(stay, { ...form, portCalls: [juneau, timedBlank] })).toMatch(/no port/);

    expect(applyStayForm(stay, { ...form, portCalls: [] })).toBeNull();
    expect('portCalls' in stay).toBe(false);
  });

  it('turns down a named stop with no time, or one outside the stay', () => {
    const stay = blankStay('leg_t', '2027-07-17');
    const form = {
      ...stayFormFrom(stay, NO_BOOKINGS),
      checkInDate: '2027-07-17',
      checkInTime: '16:00',
      checkOutDate: '2027-07-24',
      checkOutTime: '08:00',
    };
    const call = {
      kind: 'port' as const,
      place: { id: 'place_juneau', label: 'Juneau' },
      arrivesAt: null,
      departsAt: null,
    };
    expect(applyStayForm(stay, { ...form, portCalls: [call] })).toMatch(/arrival or departure/);
    expect(
      applyStayForm(stay, {
        ...form,
        portCalls: [{ ...call, arrivesAt: '2027-07-21T16:00', departsAt: '2027-07-21T07:00' }],
      }),
    ).toBe('Juneau: leaves 2027-07-21T07:00, not after it arrives 2027-07-21T16:00.');
    expect(
      applyStayForm(stay, { ...form, portCalls: [{ ...call, arrivesAt: '2027-08-01T06:00' }] }),
    ).toMatch(/Juneau at .* is outside the cruise \(2027-07-17T16:00 to 2027-07-24T08:00\)\./);
  });
});

describe('bookingCoverageLabels', () => {
  it('names what else a booking pays for, leaving out the entry it is shown on', () => {
    const leg = { _id: 'leg1', name: 'Test leg', bookingId: 'b1' } as Leg;
    const ship = {
      ...blankStay('leg1', '2027-07-01'),
      _id: 'stay1',
      bookingId: 'b1',
      lodging: { place: { id: null, label: 'Test ship' } },
    };
    const other = { ...blankStay('leg1', '2027-07-01'), _id: 'stay2', bookingId: 'b2' };
    const data = { legs: [leg], stays: [ship, other], transits: [], activities: [] };
    expect(bookingCoverageLabels(data, 'b1', 'stay1')).toEqual(['Test leg']);
    expect(bookingCoverageLabels(data, 'b1')).toEqual(['Test leg', 'Test ship']);
  });
});

describe('form times, held to the same rules as every AI proposal', () => {
  const flight = (from?: string, to?: string) => {
    const transit = blankTransit('leg_test', '2027-07-11');
    transit.from = { id: 'p_hnd', label: 'Haneda', ...(from ? { timeZone: from } : {}) };
    transit.to = { id: 'p_anc', label: 'Anchorage', ...(to ? { timeZone: to } : {}) };
    return transit;
  };
  // Leaves Tokyo 23:30 (14:30 UTC); lands Anchorage 08:00 the same day (16:00 UTC).
  const tokyoToAnchorage = (transit: Transit) =>
    applyTransitForm(transit, {
      ...transitFormFrom(transit, NO_BOOKINGS),
      departsDate: '2027-07-11',
      departsTime: '23:30',
      arrivesDate: '2027-07-11',
      arrivesTime: '08:00',
    });

  it('takes an arrival that reads earlier once both places’ zones are known', () => {
    expect(tokyoToAnchorage(flight('Asia/Tokyo', 'America/Anchorage'))).toBeNull();
  });

  it('turns down an earlier-reading arrival without zones, saying how to give them', () => {
    expect(tokyoToAnchorage(flight())).toBe(
      'Arrives 2027-07-11T08:00, not after it departs 2027-07-11T23:30. If the two places keep different clocks, pick each one from the place search so its time zone is known.',
    );
  });

  it('turns down a port-call time that isn’t a date-time, as the AI paths do', () => {
    const stay = blankStay('leg_t', '2027-07-17');
    const form = {
      ...stayFormFrom(stay, NO_BOOKINGS),
      checkInDate: '2027-07-17',
      checkInTime: '16:00',
      checkOutDate: '2027-07-24',
      checkOutTime: '08:00',
      portCalls: [
        {
          kind: 'port' as const,
          place: { id: 'place_juneau', label: 'Juneau' },
          arrivesAt: '2027-07-21T7:00',
          departsAt: null,
        },
      ],
    };
    expect(applyStayForm(stay, form)).toBe('Juneau: times look like 2027-07-21T06:30.');
  });

  it('keeps a port call at the last port inside a cruise that ends in another zone', () => {
    // The ship's zone is its embarkation port's (UTC-7); it checks out in Seward
    // (UTC-8). The 07:30 Seward stop is before the 08:00 check-out on the clock.
    const stay = blankStay('leg_t', '2027-07-17');
    stay.lodging = { place: { id: 'p_ship', label: 'Ship', timeZone: 'America/Vancouver' } };
    const form = {
      ...stayFormFrom(stay, NO_BOOKINGS),
      checkInDate: '2027-07-17',
      checkInTime: '16:00',
      checkOutDate: '2027-07-24',
      checkOutTime: '08:00',
      portCalls: [
        {
          kind: 'port' as const,
          place: { id: 'p_seward', label: 'Seward', timeZone: 'America/Anchorage' },
          arrivesAt: '2027-07-24T07:30',
          departsAt: null,
        },
      ],
    };
    expect(applyStayForm(stay, form)).toBeNull();
  });

  it('turns down a check-out at or before check-in', () => {
    const stay = blankStay('leg_t', '2027-07-17');
    const form = {
      ...stayFormFrom(stay, NO_BOOKINGS),
      checkInDate: '2027-07-17',
      checkInTime: '16:00',
      checkOutDate: '2027-07-17',
      checkOutTime: '16:00',
    };
    expect(applyStayForm(stay, form)).toBe(
      'Checks out 2027-07-17T16:00, not after check-in 2027-07-17T16:00.',
    );
  });
});

describe('naming an activity in the form', () => {
  const save = (named: Partial<ReturnType<typeof activityFormFrom>>) => {
    const activity = blankActivity('leg_t', '2027-07-11');
    return applyActivityForm(activity, {
      ...activityFormFrom(activity, NO_BOOKINGS),
      startsDate: '2027-07-11',
      startsTime: '10:00',
      text: '',
      ...named,
    });
  };

  it('saves one named by its description, its place or its meal type', () => {
    expect(save({ text: 'Tour' })).toBeNull();
    expect(save({ place: { id: null, label: 'Lodge' } })).toBeNull();
    expect(save({ mealType: 'dinner' })).toBeNull();
  });

  it('asks for a description when nothing names it, blank text included', () => {
    expect(save({})).toBe('Needs a description.');
    expect(save({ text: '   ' })).toBe('Needs a description.');
  });
});

describe("a booking's own clock in the forms", () => {
  const tour = () => {
    const activity = blankActivity('leg_t', '2027-07-11');
    activity.startAt = '2027-07-11T10:00';
    activity.date = null;
    activity.text = 'Tour';
    return activity;
  };
  const withClock = (clockZone: string, activity = tour()) => {
    const error = applyActivityForm(activity, {
      ...activityFormFrom(activity, NO_BOOKINGS),
      clockZone,
    });
    return error ?? activity.clockZone;
  };

  it('stores any spelling of a known zone by its canonical name', () => {
    expect(withClock('us/arizona')).toBe('America/Phoenix');
  });

  it("leaves it off when the form's clock is cleared", () => {
    const activity = { ...tour(), clockZone: 'America/Phoenix' };
    expect(withClock('', activity)).toBeUndefined();
    expect('clockZone' in activity).toBe(false);
  });

  it('turns down a clock that is not a time zone', () => {
    expect(withClock('Arizona time')).toMatch(/isn't a time zone/);
  });

  it('drops the clock when the activity moves to another place, unless the form restates it', () => {
    const canyon = { id: 'p_canyon', label: 'Canyon' };
    const at = (
      place: { id: string | null; label: string } | null,
      clockZone = 'America/Phoenix',
    ) => {
      const activity = { ...tour(), place: canyon, clockZone: 'America/Phoenix' };
      applyActivityForm(activity, { ...activityFormFrom(activity, NO_BOOKINGS), place, clockZone });
      return activity.clockZone;
    };
    expect(at({ id: 'p_lodge', label: 'Lodge' })).toBeUndefined();
    expect(at({ ...canyon, label: 'Upper Canyon' })).toBe('America/Phoenix');
    expect(at({ id: 'p_lodge', label: 'Lodge' }, 'America/Denver')).toBe('America/Denver');
  });

  it('drops the clock from a rough time of day', () => {
    const activity = { ...tour(), clockZone: 'America/Phoenix' };
    applyActivityForm(activity, {
      ...activityFormFrom(activity, NO_BOOKINGS),
      startsTime: null,
      timeLabel: 'Morning',
    });
    expect(activity.clockZone).toBeUndefined();
  });

  it('keeps a stay’s clock when the lodging box is emptied, since the lodging stays', () => {
    const stay = {
      ...blankStay('leg_t', '2027-07-17'),
      lodging: { place: { id: 'p_ship', label: 'Ship' } },
      clockZone: 'America/Vancouver',
    };
    expect(applyStayForm(stay, { ...stayFormFrom(stay, NO_BOOKINGS), place: null })).toBeNull();
    expect(stay.clockZone).toBe('America/Vancouver');
  });

  it("checks a cruise's port calls on the clock the form gives it", () => {
    // Boarding at 16:00 on Vancouver time is 15:00 in Juneau, so a 15:30 call
    // is inside the cruise only on that clock.
    const stay = blankStay('leg_t', '2027-07-17');
    const form = (clockZone: string) => ({
      ...stayFormFrom(stay, NO_BOOKINGS),
      checkInDate: '2027-07-17',
      checkInTime: '16:00',
      checkOutDate: '2027-07-24',
      checkOutTime: '08:00',
      clockZone,
      portCalls: [
        {
          kind: 'port' as const,
          place: { id: 'p_juneau', label: 'Juneau', timeZone: 'America/Juneau' },
          arrivesAt: '2027-07-17T15:30',
          departsAt: '2027-07-17T20:00',
        },
      ],
    });
    expect(applyStayForm(stay, form(''))).toMatch(/outside the cruise/);
    expect(applyStayForm(stay, form('America/Vancouver'))).toBeNull();
    expect(stay.clockZone).toBe('America/Vancouver');
  });
});

describe('saving a route with a variant removed', () => {
  const drive = (routeId: string | null, routeVariant: string | null) =>
    ({ _id: `t_${routeId}_${routeVariant}`, routeId, routeVariant }) as unknown as Transit;
  const data = (transits: Transit[]) =>
    ({ routes: [syntheticRoute()], transits }) as unknown as TripData;

  it('clears the pointer of a drive that followed the removed variant, and no other', () => {
    const gone = drive('route_test', 'scenic');
    const stays = drive('route_test', 'direct');
    const none = drive('route_test', null);
    const elsewhere = drive('other_route', 'scenic');
    const route = syntheticRoute();
    route.variants = route.variants.filter((v) => v.id !== 'scenic');
    const saved = applyRouteSave(data([gone, stays, none, elsewhere]), route);
    expect(saved.routes[0].variants.map((v) => v.id)).toEqual(['direct']);
    expect(saved.transits.map((t) => t.routeVariant)).toEqual([null, 'direct', null, 'scenic']);
    expect([saved.transits[1], saved.transits[2], saved.transits[3]]).toEqual([
      stays,
      none,
      elsewhere,
    ]);
    expect(saved.transits[1]).toBe(stays);
    expect(saved.transits[2]).toBe(none);
    expect(saved.transits[3]).toBe(elsewhere);
  });

  it('leaves the transits themselves alone when nothing dangles', () => {
    const before = data([drive('route_test', 'scenic')]);
    expect(applyRouteSave(before, syntheticRoute()).transits).toBe(before.transits);
  });
});

describe('deleting a route', () => {
  const drive = (): Transit => ({
    ...blankTransit('leg_t', '2027-07-02'),
    _id: 't_drive',
    mode: 'drive',
    departsAt: '2027-07-02T09:00',
    from: { id: 'p_a', label: 'Start', timeZone: 'America/Anchorage' },
    to: { id: 'p_b', label: 'End', timeZone: 'America/Anchorage' },
    routeId: 'route_test',
  });
  const data = (transits: Transit[]) =>
    ({
      routes: [syntheticRoute(), { ...syntheticRoute(), _id: 'route_other' }],
      transits,
    }) as unknown as TripData;
  const remaining = (outcome: ReturnType<typeof applyRouteDelete<TripData>>) =>
    'data' in outcome ? outcome.data.routes.map((r) => r._id) : outcome.error;

  it('refuses while a drive follows the route, naming the drive', () => {
    expect(remaining(applyRouteDelete(data([drive()]), 'route_test'))).toMatch(
      /used by Start → End \(.*Jul.*2\)/,
    );
  });

  it('allows it once no drive follows the route', () => {
    expect(remaining(applyRouteDelete(data([]), 'route_test'))).toEqual(['route_other']);
    const other = { ...drive(), routeId: 'route_other' };
    expect(remaining(applyRouteDelete(data([other]), 'route_test'))).toEqual(['route_other']);
  });

  it('allows it after the drive form takes the drive off the route', () => {
    const transit = drive();
    const error = applyTransitForm(transit, {
      ...transitFormFrom(transit, NO_BOOKINGS),
      routeId: null,
      arrivesDate: '2027-07-02',
      arrivesTime: '12:00',
    });
    expect(error).toBeNull();
    expect(remaining(applyRouteDelete(data([transit]), 'route_test'))).toEqual(['route_other']);
  });
});

describe('which existing meal a new snack duplicates', () => {
  const snack = (clockZone: string | null): Activity =>
    ({
      _id: 'snack',
      legId: 'leg_a',
      scenarioId: null,
      startAt: '2027-07-02T15:00',
      mealType: 'snack',
      clockZone,
    }) as Activity;

  it('is the snack at the same time on the same clock', () => {
    const found = findDuplicateMealActivity(
      [snack('America/Anchorage')],
      'snack',
      '2027-07-02',
      '15:00',
      'America/Anchorage',
      null,
    );
    expect(found?._id).toBe('snack');
    expect(
      findDuplicateMealActivity([snack(null)], 'snack', '2027-07-02', '15:00', null, null)?._id,
    ).toBe('snack');
  });

  it('is not a snack at the same wall time on another clock', () => {
    expect(
      findDuplicateMealActivity(
        [snack(null)],
        'snack',
        '2027-07-02',
        '15:00',
        'Pacific/Honolulu',
        null,
      ),
    ).toBeNull();
    expect(
      findDuplicateMealActivity(
        [snack('America/Anchorage')],
        'snack',
        '2027-07-02',
        '15:00',
        null,
        null,
      ),
    ).toBeNull();
  });

  it('is the same snack at the same moment on two known clocks', () => {
    // 15:00 in Anchorage is 13:00 in Honolulu in July.
    expect(
      findDuplicateMealActivity(
        [snack('America/Anchorage')],
        'snack',
        '2027-07-02',
        '13:00',
        'Pacific/Honolulu',
        null,
      )?._id,
    ).toBe('snack');
  });

  it('reads a snack with no stated clock on its place’s', () => {
    const atPlace = {
      ...snack(null),
      place: { id: 'p', label: 'P', timeZone: 'America/Anchorage' },
    } as Activity;
    const find = (zone: string | null) =>
      findDuplicateMealActivity([atPlace], 'snack', '2027-07-02', '15:00', zone, null);
    expect(find('America/Anchorage')?._id).toBe('snack');
    expect(find('Pacific/Honolulu')).toBeNull();
  });
});

describe('the stay form of an onboard stay', () => {
  const ship = () => {
    const stay = blankOnboardStay('leg_t', '2027-07-17');
    stay.onboard.vessel = 'Test Ship';
    stay.onboard.boardAt = { id: 'p_dock', label: 'Dock' };
    stay.onboard.leaveAt = { id: 'p_pier', label: 'Pier' };
    stay.onboard.roomNumber = 'L232';
    return stay;
  };

  it('reads the vessel and both ends, and no lodging place', () => {
    const form = stayFormFrom(ship(), NO_BOOKINGS);
    expect(form.place).toBeNull();
    expect(form.onboard).toMatchObject({
      kind: 'ship',
      vessel: 'Test Ship',
      boardAt: { id: 'p_dock', label: 'Dock' },
      leaveAt: { id: 'p_pier', label: 'Pier' },
    });
  });

  it('saves a changed vessel and end, keeping the stay onboard', () => {
    const stay = ship();
    const form = stayFormFrom(stay, NO_BOOKINGS);
    const onboard = {
      ...form.onboard!,
      vessel: ' Other Ship ',
      leaveAt: { id: 'p_far', label: 'Far' },
    };
    expect(applyStayForm(stay, { ...form, onboard })).toBeNull();
    expect(stay.onboard).toMatchObject({
      vessel: 'Other Ship',
      leaveAt: { id: 'p_far', label: 'Far' },
      roomNumber: 'L232',
    });
    expect(stay.lodging).toBeUndefined();
  });

  it('saves and clears when boarding closes, on the check-in date', () => {
    const stay = ship();
    stay.checkInAt = '2027-07-17T15:00';
    stay.checkOutAt = '2027-07-24T07:30';
    const form = stayFormFrom(stay, NO_BOOKINGS);
    expect(form.onboard?.boardingEndsTime).toBeNull();
    const set = (boardingEndsTime: string | null) => ({
      ...form,
      onboard: { ...form.onboard!, boardingEndsTime },
    });
    expect(applyStayForm(stay, set('20:30'))).toBeNull();
    expect(stay.onboard.boardingEndsAt).toBe('2027-07-17T20:30');
    expect(stayFormFrom(stay, NO_BOOKINGS).onboard?.boardingEndsTime).toBe('20:30');
    expect(applyStayForm(stay, set(null))).toBeNull();
    expect(stay.onboard.boardingEndsAt).toBeUndefined();
    // Closing before it opens is outside the cruise.
    expect(applyStayForm(stay, set('14:00'))).toMatch(/Boarding closes .* outside the cruise/);
  });

  it('turns down a stay with no vessel name or an end with no place', () => {
    const stay = ship();
    const form = stayFormFrom(stay, NO_BOOKINGS);
    const blank = { id: null, label: ' ' };
    expect(applyStayForm(stay, { ...form, onboard: { ...form.onboard!, vessel: ' ' } })).toMatch(
      /Name the ship or train/,
    );
    expect(applyStayForm(stay, { ...form, onboard: { ...form.onboard!, boardAt: blank } })).toMatch(
      /where guests get on/,
    );
    expect(applyStayForm(stay, { ...form, onboard: { ...form.onboard!, leaveAt: blank } })).toMatch(
      /where guests get off/,
    );
  });
});

describe('a flat row holds nothing an open card shows', () => {
  const saveActivity = (named: Partial<ReturnType<typeof activityFormFrom>>) => {
    const activity = blankActivity('leg_t', '2027-07-11');
    return applyActivityForm(activity, {
      ...activityFormFrom(activity, NO_BOOKINGS),
      startsDate: '2027-07-11',
      startsTime: '10:00',
      text: 'Walk',
      ...named,
    });
  };

  it('turns down travelers on an activity with no place, and takes them once it has one', () => {
    expect(saveActivity({ travelerIds: ['t_a'] })).toMatch(/flat row/);
    expect(saveActivity({ travelerIds: [] })).toBeNull();
    expect(
      saveActivity({ travelerIds: ['t_a'], place: { id: 'p_a', label: 'Trailhead' } }),
    ).toBeNull();
  });

  it('turns down packages on a routed drive, and takes them once its ends are on the map', () => {
    const transit = {
      ...blankTransit('leg_test', '2027-06-01'),
      routeId: 'route_test',
      routeVariant: 'direct',
    };
    const form = {
      ...transitFormFrom(transit, NO_BOOKINGS),
      packages: [{ ...blankPackage(), name: 'Credit' }],
    };
    expect(applyTransitForm(structuredClone(transit), form)).toMatch(/flat row/);
    expect(
      applyTransitForm(structuredClone(transit), { ...form, showEndpointsOnMap: true }),
    ).toBeNull();
    expect(applyTransitForm(structuredClone(transit), { ...form, packages: [] })).toBeNull();
  });
});
