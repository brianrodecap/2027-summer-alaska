import { describe, expect, it } from 'vitest';

import {
  applyActivityReorder,
  applyBlockReorder,
  applyGroupActivityReorder,
  applyGroupDragEnd,
  applySingleRowDragEnd,
  applyStayReorder,
  applyTransitReorder,
  beforeScenarioSplitDragId,
  buildDragMeta,
  dragIdOf,
  type DragMeta,
  type ReorderMembers,
  resolveDropTiming,
  rowMembersOf,
} from './reorder';
import type { TimelineEvent } from './timeline';
import { stageNodeKey, type TripClock, tripClock } from './tripModel';
import type {
  ActivityRow,
  BoxRow,
  DayRow,
  EnrichedActivity,
  EnrichedStay,
  EnrichedTransit,
  PortCallRow,
  ScenarioTrack,
  StayRelation,
  StayRow,
  TransitRow,
  TripData,
} from './types';

// A scenario-tabs row's own drag bundle — undefined for any other source
// kind, so a test asserting on it doesn't have to re-check `.kind` itself.
function scenarioGroupMembers(meta: DragMeta): ReorderMembers | undefined {
  return meta.source?.kind === 'scenario-group' ? meta.source.members : undefined;
}

const DAY_START = '2027-06-01T00:00';
// A trip with no zones: every time reads on its wall clock.
const NO_ZONES: TripClock = { at: [], zone: [] };

// ---------- row fixtures: one row per event ----------

function fakeEvent(
  id: string,
  at: string,
  kind: TimelineEvent['kind'],
  source: TimelineEvent['source'],
  stageIndex?: number,
): TimelineEvent {
  return {
    id,
    stageIndex,
    kind,
    at,
    zone: null,
    instant: Date.parse(`${at || DAY_START}Z`),
    endAt: null,
    date: at.slice(0, 10),
    source,
    place: null,
    scenarioId: null,
    fuzzy: false,
  };
}

const activityRow = (activity: EnrichedActivity): ActivityRow => {
  const event = fakeEvent(`activity:${activity._id}`, activity.startAt ?? '', 'activity', {
    kind: 'activity',
    id: activity._id,
  });
  // On its own place's clock, as the timeline sets it.
  event.zone = activity.place?.timeZone ?? null;
  return { type: 'activity', event, activity, key: activity.startAt ?? '' };
};

const stayRow = (stay: EnrichedStay, relation: StayRelation, key: string): StayRow => ({
  type: 'stay',
  event: null,
  stay,
  relation,
  key,
  order: Date.parse(`${key}Z`),
});

const transitRow = (
  transit: EnrichedTransit,
  phase: TransitRow['phase'],
  key: string,
): TransitRow => {
  const event = fakeEvent(
    phase === 'stage' ? `route-stage:${transit._id}:0` : `${phase}:${transit._id}`,
    key,
    phase === 'stage' ? 'route-stage' : phase,
    { kind: 'transit', id: transit._id },
    phase === 'stage' ? 0 : undefined,
  );
  if (phase !== 'stage') return { type: 'transit', event, transit, phase, key };
  return {
    type: 'transit',
    event,
    transit,
    phase,
    stage: { kind: 'via', place: transit.from, placeId: null, key, leavesAt: key, zone: null },
    stageIndex: 0,
    key,
  };
};

const boxRow = (key: string, tracks: ScenarioTrack[]): BoxRow => ({
  type: 'box',
  key,
  zone: null,
  order: Date.parse(`${key}Z`),
  tracks,
});

// Every entity id a track's rows name, including a nested box's — what
// buildDayLayout derives from the data for a real track.
function membersOf(rows: DayRow[]): ScenarioTrack['members'] {
  const members = {
    activityIds: new Set<string>(),
    transitIds: new Set<string>(),
    stayIds: new Set<string>(),
  };
  const walk = (list: DayRow[]) => {
    for (const row of list) {
      if (row.type === 'activity') members.activityIds.add(row.activity._id);
      else if (row.type === 'transit') members.transitIds.add(row.transit._id);
      else if (row.type === 'stay') members.stayIds.add(row.stay._id);
      else if (row.type === 'box') for (const t of row.tracks) walk(t.rows);
    }
  };
  walk(rows);
  return {
    activityIds: [...members.activityIds],
    transitIds: [...members.transitIds],
    stayIds: [...members.stayIds],
  };
}

const track = (
  t: Omit<ScenarioTrack, 'groupKey' | 'active' | 'members'> & { active?: boolean },
): ScenarioTrack => ({
  ...t,
  groupKey: `group-${t.scenario._id}`,
  active: t.active ?? true,
  members: membersOf(t.rows),
});

// Returns an EnrichedActivity (a superset of Activity) so the same fixture
// works both as a raw TripData.activities entry and inside a
// ActivityRow, which is typed against the enriched shape.
function activity(overrides: Partial<EnrichedActivity>): EnrichedActivity {
  return {
    _id: 'act1',
    legId: 'legA',
    scenarioId: null,
    startAt: null,
    durationMinutes: null,
    timeLabel: null,
    date: null,
    text: 'Test activity',
    place: null,
    bookingId: null,
    booking: null,
    mealType: null,
    diningFormat: null,
    includedIn: null,
    options: null,
    travelers: null,
    images: [],
    notes: [],
    hasWarningNote: false,
    warnings: [],
    ...overrides,
  };
}

// Returns an EnrichedTransit, shared by every describe block below that
// needs a Transit fixture (applyTransitReorder, applyBlockReorder) —
// mirrors activity()'s own module-scope convention rather than each block
// keeping its own copy.
function transit(overrides: Partial<EnrichedTransit>): EnrichedTransit {
  return {
    arrivesZone: null,
    _id: 'transit1',
    legId: 'legA',
    journeyId: null,
    travelers: null,
    scenarioId: null,
    mode: 'drive',
    from: { id: null, label: 'A' },
    to: { id: null, label: 'B' },
    departsAt: '2027-06-01T08:00',
    routeId: null,
    routeVariant: null,
    bookingId: null,
    booking: null,
    images: [],
    routeInfo: null,
    arrivesAt: '2027-06-01T09:30',
    notes: [],
    hasWarningNote: false,
    ...overrides,
  };
}

describe('resolveDropTiming', () => {
  it('anchors exactly at the preceding item', () => {
    expect(resolveDropTiming('2027-06-01T12:00', DAY_START, '2027-06-01T08:00')).toEqual({
      startAt: '2027-06-01T12:00',
    });
  });

  it('keeps the dragged Activity’s own time when the drop has no real anchor', () => {
    expect(resolveDropTiming(null, DAY_START, '2027-06-01T08:00')).toEqual({
      startAt: '2027-06-01T08:00',
    });
  });

  it('falls back to the container day start only when the Activity has no time of its own either', () => {
    expect(resolveDropTiming(null, DAY_START, null)).toEqual({ startAt: DAY_START });
  });

  // The empty-target-day bug: dropping onto a day with nothing scheduled
  // yet has no real anchor (precedingEndAt is null) — but unlike a same-day
  // "no real anchor" drop, this still has to relocate the Activity onto the
  // new date, not silently strand it on its old one.
  it('re-bases a real ownStartAt onto the destination day when the drop crosses days, keeping its own time-of-day', () => {
    expect(resolveDropTiming(null, '2027-07-13T00:00', '2027-06-01T08:00', true)).toEqual({
      startAt: '2027-07-13T08:00',
    });
  });

  it('falls back to the destination day start for a crossing drop when the Activity has no time of its own either', () => {
    expect(resolveDropTiming(null, '2027-07-13T00:00', null, true)).toEqual({
      startAt: '2027-07-13T00:00',
    });
  });

  it('still prefers a real preceding anchor over re-basing, even when the drop crosses days', () => {
    expect(
      resolveDropTiming('2027-07-13T09:00', '2027-07-13T00:00', '2027-06-01T08:00', true),
    ).toEqual({ startAt: '2027-07-13T09:00' });
  });
});

describe('dragIdOf', () => {
  it('keys a route stage by its Transit and stage index, matching stageNodeKey', () => {
    const t = transit({});
    expect(dragIdOf(transitRow(t, 'stage', '2027-06-01T08:30'), '2027-06-01')).toBe(
      stageNodeKey(t._id, 0),
    );
  });
});

describe('buildDragMeta', () => {
  it('anchors a drop on a ship call at its own time, and keeps the anchors after it in step', () => {
    const ship = { _id: 'ship', legId: 'legShip' } as EnrichedStay;
    const portRow = (phase: 'arrive' | 'depart', key: string): PortCallRow => ({
      type: 'port',
      event: fakeEvent(`port-${phase}:ship:${key}`, key, `port-${phase}`, {
        kind: 'stay',
        id: 'ship',
      }),
      stay: ship,
      call: {
        kind: 'port',
        place: { id: 'p_dock', label: 'Dock' },
        arrivesAt: null,
        departsAt: null,
      },
      phase,
      key,
    });
    const tour = activity({ _id: 'tour', startAt: '2027-06-01T09:00' });
    const flattened: DayRow[] = [
      portRow('arrive', '2027-06-01T07:00'),
      activityRow(tour),
      portRow('depart', '2027-06-01T16:00'),
    ];
    const [ashore, onTour, allAboard] = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    expect(ashore).toMatchObject({
      endAt: '2027-06-01T07:00',
      legId: 'legShip',
      source: null,
      anchorEntityId: null,
      cascadeActivityIds: ['tour'],
    });
    // Dropping just above the tour lands after Ashore; above All aboard, after the tour.
    expect(onTour.before).toMatchObject({
      endAt: '2027-06-01T07:00',
      cascadeActivityIds: ['tour'],
    });
    expect(allAboard.before?.anchorEntityId).toEqual({ kind: 'activity', id: 'tour' });
    expect(allAboard.cascadeActivityIds).toEqual([]);
  });

  it('anchors exactly on an instantaneous Transit boundary’s own key, with no anchorEntityId', () => {
    // No nudge needed: the timeline's own tie-break (stays-then-transits-
    // then-activities array order) already resolves an exact tie in favor
    // of the Transit sorting first, for free.
    const t = transit({});
    const flattened: DayRow[] = [transitRow(t, 'arrive', '2027-06-01T09:30')];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    expect(dragMeta[0].endAt).toBe('2027-06-01T09:30');
    expect(dragMeta[0].anchorEntityId).toBeNull();
  });

  it('anchors exactly on a non-meal Activity’s own startAt when it has no duration, and names it as anchorEntityId', () => {
    const flattened: DayRow[] = [
      activityRow(activity({ _id: 'act1', startAt: '2027-06-01T10:00' })),
    ];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    expect(dragMeta[0].endAt).toBe('2027-06-01T10:00');
    expect(dragMeta[0].anchorEntityId).toEqual({ kind: 'activity', id: 'act1' });
  });

  it('uses an explicit durationMinutes as the anchor end, with no extra cushion', () => {
    const flattened: DayRow[] = [
      activityRow(activity({ startAt: '2027-06-01T09:00', durationMinutes: 60 })),
    ];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    expect(dragMeta[0].endAt).toBe('2027-06-01T10:00');
  });

  it("uses a meal's estimated duration as its anchor end, with no extra cushion", () => {
    const flattened: DayRow[] = [
      activityRow(
        activity({
          startAt: '2027-06-01T10:15',
          mealType: 'dinner',
          diningFormat: 'sit-down',
        }),
      ),
    ];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    // 'sit-down' -> 60 minutes, tripModel.ts's DEFAULT_MEAL_DURATION_MINUTES.
    expect(dragMeta[0].endAt).toBe('2027-06-01T11:15');
  });

  it("only the Depart boundary carries a 'transit' source — Arrive does not", () => {
    const t = transit({});
    const flattened: DayRow[] = [
      transitRow(t, 'depart', '2027-06-01T08:00'),
      transitRow(t, 'arrive', '2027-06-01T09:30'),
    ];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    const depart = dragMeta.find((d) => d.id === 'transit-transit1-depart')!;
    const arrive = dragMeta.find((d) => d.id === 'transit-transit1-arrive')!;
    expect(depart.source).toEqual({ kind: 'transit', id: 'transit1' });
    expect(arrive.source).toBeNull();
  });

  it('gives the scenario-tabs row a scenarioGroup naming every Activity/Transit/Stay across every branch, including nested children, deduplicating a Transit named by more than one of its own rows', () => {
    const idealTransit = transit({
      _id: 'idealTransit',
      scenarioId: 'ideal',
      arrivesAt: '2027-06-01T09:00',
    });
    const tracks: ScenarioTrack[] = [
      track({
        scenario: {
          _id: 'ideal',
          legId: 'legA',
          tone: 'ideal',
          label: 'Ideal',
          icon: 'sunny',
          images: [],
        },
        notes: [],
        rows: [
          stayRow(
            enrichedStay({ _id: 'idealStay', scenarioId: 'ideal' }),
            'Check in',
            '2027-06-01T07:00',
          ),
          transitRow(idealTransit, 'depart', '2027-06-01T08:00'),
          // Same transit, second row (its own Arrive boundary) — names the
          // same idealTransit._id a second time, so the assertion below on
          // transitIds' length actually exercises collectScenarioGroupMembers'
          // Set-based dedup rather than trivially passing with only one
          // reference to begin with.
          transitRow(idealTransit, 'arrive', '2027-06-01T09:00'),
          activityRow(
            activity({ _id: 'idealAct', scenarioId: 'ideal', startAt: '2027-06-01T10:00' }),
          ),
        ],
      }),
      track({
        scenario: {
          _id: 'alt',
          legId: 'legA',
          tone: 'alternate',
          label: 'Alt',
          icon: 'rainy',
          images: [],
        },
        notes: [],
        rows: [
          activityRow(activity({ _id: 'altAct', scenarioId: 'alt', startAt: '2027-06-01T09:00' })),
          boxRow('2027-06-01T13:00', [
            track({
              scenario: {
                _id: 'nested',
                legId: 'legA',
                tone: 'alternate',
                label: 'Nested',
                icon: 'cloud',
                images: [],
                parentScenarioId: 'alt',
              },
              notes: [],
              rows: [
                activityRow(
                  activity({
                    _id: 'nestedAct',
                    scenarioId: 'nested',
                    startAt: '2027-06-01T13:00',
                  }),
                ),
              ],
            }),
          ]),
        ],
      }),
    ];
    const flattened: DayRow[] = [boxRow('2027-06-01T08:00', tracks)];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    // Two entries, not one: nothing real precedes this scenario-tabs split
    // in its own container, so buildDragMeta also emits a
    // beforeScenarioSplitDragId spacer entry ahead of it — the one droppable
    // anchor a container with nothing but a nested split would otherwise
    // lack entirely. See this file's own dedicated spacer test below.
    expect(dragMeta).toHaveLength(2);
    const scenarioEntry = dragMeta[1];
    expect(scenarioGroupMembers(scenarioEntry)?.activityIds.sort()).toEqual([
      'altAct',
      'idealAct',
      'nestedAct',
    ]);
    expect(scenarioGroupMembers(scenarioEntry)?.transitIds).toEqual(['idealTransit']);
    expect(scenarioGroupMembers(scenarioEntry)?.stayIds).toEqual(['idealStay']);
  });

  it("collects a top-level scenario box's group from the tracks the box itself carries", () => {
    const tracks: ScenarioTrack[] = [
      track({
        scenario: {
          _id: 'ideal',
          legId: 'legA',
          tone: 'ideal',
          label: 'Ideal',
          icon: 'sunny',
          images: [],
        },
        notes: [],
        rows: [
          activityRow(
            activity({ _id: 'idealAct', scenarioId: 'ideal', startAt: '2027-06-01T08:00' }),
          ),
        ],
      }),
    ];
    const flattened: DayRow[] = [boxRow('2027-06-01T08:00', tracks)];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    // Same spacer-entry reasoning as the test above.
    expect(dragMeta).toHaveLength(2);
    expect(scenarioGroupMembers(dragMeta[1])?.activityIds).toEqual(['idealAct']);
  });

  it('emits a droppable beforeScenarioSplitDragId spacer ahead of a scenario-tabs row when nothing real precedes it in its own container — the "Talkeetna has nothing but its own Flight-goes/Grounded split" bug', () => {
    const tracks: ScenarioTrack[] = [
      track({
        scenario: {
          _id: 'ideal',
          legId: 'legA',
          tone: 'ideal',
          label: 'Flight goes',
          icon: 'flight_takeoff',
          images: [],
        },
        notes: [],
        rows: [
          activityRow(
            activity({ _id: 'idealAct', scenarioId: 'ideal', startAt: '2027-06-01T09:00' }),
          ),
        ],
      }),
    ];
    const flattened: DayRow[] = [boxRow('2027-06-01T09:00', tracks)];
    const dragMeta = buildDragMeta(flattened, 'talkeetna', DAY_START, 'legA', NO_ZONES);
    expect(dragMeta).toHaveLength(2);
    const [spacer, scenarioEntry] = dragMeta;
    expect(spacer.id).toBe(beforeScenarioSplitDragId(scenarioEntry.id));
    // The spacer is a real drop target scoped to this same container (the
    // "Talkeetna" branch) — dropping onto it should hand a dragged
    // Activity/Transit this branch's own scenarioId, landing it ahead of
    // the nested split rather than leaving it unreachable.
    expect(spacer.scenarioId).toBe('talkeetna');
    expect(spacer.legId).toBe('legA');
    expect(spacer.kind).toBe('after');
    expect(spacer.anchorEntityId).toBeNull();
  });

  it('gives a scenario-tabs row a dragId unique per calendar day, not just per local row index, since every DayTimeline instance shares one DndContext', () => {
    // Two different days, each with a scenario-tabs item sitting at local
    // index 0 of its own flattened array — the same shape the real trip
    // data hits on 2027-07-10/11/12, where every day's own scenario-tabs
    // group used to collide on the identical id `scenario-tabs-0`.
    const dayOne = buildDragMeta(
      [boxRow('2027-06-01T08:00', [])],
      null,
      '2027-06-01T00:00',
      'legA',
      NO_ZONES,
    );
    const dayTwo = buildDragMeta(
      [boxRow('2027-06-02T08:00', [])],
      null,
      '2027-06-02T00:00',
      'legA',
      NO_ZONES,
    );
    expect(dayOne[0].id).not.toBe(dayTwo[0].id);
  });

  it('gives scenario boxes distinct dragIds by their group and date — a top-level group and a nested group on the SAME day, and one group on two days', () => {
    const groupTrack = (id: string) =>
      track({
        scenario: {
          _id: id,
          legId: 'legA',
          tone: 'ideal',
          label: id,
          icon: 'sunny',
          images: [],
        },
        notes: [],
        rows: [],
      });
    const box = (id: string) => boxRow('2027-06-01T08:00', [groupTrack(id)]);
    // No list index in the id: a top-level box and a nested one at the same
    // local position are told apart by their group, and the same group on
    // another day by its date.
    const topLevel = buildDragMeta([box('top')], null, DAY_START, 'legA', NO_ZONES);
    const nested = buildDragMeta([box('nested')], 'top', DAY_START, 'legA', NO_ZONES);
    const nextDay = buildDragMeta([box('top')], null, '2027-06-02T00:00', 'legA', NO_ZONES);
    const ids = [topLevel[0].id, nested[0].id, nextDay[0].id];
    expect(new Set(ids).size).toBe(3);
  });
});

function enrichedStay(overrides: Partial<EnrichedStay>): EnrichedStay {
  return {
    _id: 'stay1',
    legId: 'legA',
    scenarioId: null,
    checkInAt: '2027-06-01T20:00',
    checkOutAt: '2027-06-01T11:00',
    lodging: null,
    bookingId: null,
    booking: null,
    images: [],
    notes: [],
    hasWarningNote: false,
    ...overrides,
  } as EnrichedStay;
}

describe('Stay Check-out/Check-in drop targets', () => {
  // Check-out/Check-in always render first/last in the day (see
  // tripModel.ts's splitOutStayBoundaries) regardless of their own clock
  // time, so their own checkOutAt/checkInAt isn't what a drop there should
  // anchor to.
  it('Check-out anchors to the day’s previously-first Activity, not its own checkOutAt', () => {
    const flattened: DayRow[] = [
      stayRow(enrichedStay({}), 'Check out', '2027-06-01T11:00'),
      activityRow(activity({ _id: 'act1', startAt: '2027-06-01T09:00', durationMinutes: 30 })),
      activityRow(activity({ _id: 'act2', startAt: '2027-06-01T11:00' })),
    ];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    const checkout = dragMeta.find((d) => d.kind === 'day-start');
    expect(checkout?.endAt).toBe('2027-06-01T09:00');
    expect(checkout?.cascadeActivityIds).toEqual(['act1', 'act2']);
  });

  it('dropping an Activity onto Check-out takes over the old-first time, shifts the rest later, and leaves durationMinutes untouched', () => {
    const flattened: DayRow[] = [
      stayRow(enrichedStay({}), 'Check out', '2027-06-01T11:00'),
      activityRow(activity({ _id: 'act1', startAt: '2027-06-01T09:00', durationMinutes: 30 })),
      activityRow(activity({ _id: 'act2', startAt: '2027-06-01T11:00' })),
    ];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    const checkout = dragMeta.find((d) => d.kind === 'day-start')!;

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({ _id: 'act1', startAt: '2027-06-01T09:00', durationMinutes: 30 }),
        activity({ _id: 'act2', startAt: '2027-06-01T11:00' }),
        activity({ _id: 'act3', startAt: '2027-06-01T15:00', durationMinutes: 20 }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const next = applyActivityReorder(data, checkout, 'act3', DAY_START);
    const byId = (id: string) => next.activities.find((a) => a._id === id);
    expect(byId('act3')).toMatchObject({ startAt: '2027-06-01T09:00', durationMinutes: 20 });
    expect(byId('act1')).toMatchObject({ startAt: '2027-06-01T09:20', durationMinutes: 30 });
    expect(byId('act2')).toMatchObject({ startAt: '2027-06-01T11:20', durationMinutes: null });
  });

  it('shifts the rest by a nominal one minute when the dragged Activity has no duration of its own', () => {
    const flattened: DayRow[] = [
      stayRow(enrichedStay({}), 'Check out', '2027-06-01T11:00'),
      activityRow(activity({ _id: 'act1', startAt: '2027-06-01T09:00' })),
    ];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    const checkout = dragMeta.find((d) => d.kind === 'day-start')!;

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({ _id: 'act1', startAt: '2027-06-01T09:00' }),
        activity({ _id: 'act4' }), // fuzzy, no startAt/duration
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const next = applyActivityReorder(data, checkout, 'act4', DAY_START);
    expect(next.activities.find((a) => a._id === 'act1')?.startAt).toBe('2027-06-01T09:01');
  });

  it('Check-in anchors to the day’s real last Activity/Transit, not its own checkInAt', () => {
    const flattened: DayRow[] = [
      activityRow(activity({ _id: 'act1', startAt: '2027-06-01T09:00', durationMinutes: 30 })),
      activityRow(activity({ _id: 'act2', startAt: '2027-06-01T11:00' })), // no duration -> own startAt
      // checkInAt (20:00) is much later than the day's real last Activity —
      // the anchor should still come from that Activity, not checkInAt.
      stayRow(enrichedStay({}), 'Check in', '2027-06-01T20:00'),
    ];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    const checkin = dragMeta.find((d) => d.id.startsWith('stay-'))!;
    expect(checkin.kind).toBe('after');
    expect(checkin.endAt).toBe('2027-06-01T11:00');
    // Names the real last Activity as the tie-break anchor, even though
    // this DragMeta's own activityId is null (the Check-in row itself
    // isn't draggable).
    expect(checkin.anchorEntityId).toEqual({ kind: 'activity', id: 'act2' });
  });

  it("gives only Check-in a 'stay' source (the one row a Stay is draggable via) — Check-out/Staying stay non-sources", () => {
    const stay = enrichedStay({ _id: 'stay1' });
    const checkIn = buildDragMeta(
      [stayRow(stay, 'Check in', '2027-06-01T20:00')],
      null,
      DAY_START,
      'legA',
      NO_ZONES,
    )[0];
    const checkOut = buildDragMeta(
      [stayRow(stay, 'Check out', '2027-06-01T11:00')],
      null,
      DAY_START,
      'legA',
      NO_ZONES,
    )[0];
    const staying = buildDragMeta(
      [stayRow(stay, 'Staying', DAY_START)],
      null,
      DAY_START,
      'legA',
      NO_ZONES,
    )[0];
    expect(checkIn.source).toEqual({ kind: 'stay', id: 'stay1' });
    expect(checkOut.source).toBeNull();
    expect(staying.source).toBeNull();
  });

  it('Check-out on a day with no real top-level content has a null endAt, and a drop there keeps the dragged Activity’s own time', () => {
    // Everything on this day lives inside a Scenario (excluded from
    // realAnchors) — Check-out has nothing real to take a time from.
    const flattened: DayRow[] = [
      stayRow(enrichedStay({}), 'Check out', '2027-06-01T11:00'),
      boxRow('2027-06-01T08:00', []),
    ];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    const checkout = dragMeta.find((d) => d.kind === 'day-start')!;
    expect(checkout.endAt).toBeNull();
    expect(checkout.cascadeActivityIds).toEqual([]);

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [activity({ _id: 'act1', startAt: '2027-06-01T08:00', scenarioId: 'scenario1' })],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
    const next = applyActivityReorder(data, checkout, 'act1', DAY_START);
    const moved = next.activities.find((a) => a._id === 'act1');
    expect(moved?.startAt).toBe('2027-06-01T08:00');
    expect(moved?.scenarioId).toBeNull();
  });

  it('a mid-stay "Staying" row has a null endAt (its own key is only ever the synthetic day start)', () => {
    const flattened: DayRow[] = [
      stayRow(enrichedStay({}), 'Staying', DAY_START),
      boxRow('2027-06-01T08:00', []),
    ];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    const staying = dragMeta.find((d) => d.id.startsWith('stay-'))!;
    expect(staying.kind).toBe('after');
    expect(staying.endAt).toBeNull();
  });

  it('gives a Stay row a dragId unique per calendar day, not just per local row index, since a multi-night Stay renders one row per night under one shared DndContext', () => {
    const stay = enrichedStay({});
    const nightOne = buildDragMeta(
      [stayRow(stay, 'Staying', '2027-06-01T00:00')],
      null,
      '2027-06-01T00:00',
      'legA',
      NO_ZONES,
    );
    const checkOutDay = buildDragMeta(
      [stayRow(stay, 'Check out', '2027-06-02T11:00')],
      null,
      '2027-06-02T00:00',
      'legA',
      NO_ZONES,
    );
    expect(nightOne[0].id).not.toBe(checkOutDay[0].id);
    expect(nightOne[0].containerDayStart).toBe('2027-06-01T00:00');
    expect(checkOutDay[0].containerDayStart).toBe('2027-06-02T00:00');
  });

  it('lands a dropped Activity exactly on its anchor’s own instant, then resolves the tie by array position rather than nudging either timestamp', () => {
    const flattened: DayRow[] = [
      activityRow(activity({ _id: 'act1', startAt: '2027-06-01T09:00' })),
      activityRow(
        // no duration -> own startAt
        activity({ _id: 'act2', startAt: '2027-06-01T11:00' }),
      ),
    ];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    const act1Anchor = dragMeta.find(
      (d) => d.anchorEntityId?.kind === 'activity' && d.anchorEntityId.id === 'act1',
    )!;
    expect(act1Anchor.endAt).toBe('2027-06-01T09:00');

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({ _id: 'act1', startAt: '2027-06-01T09:00' }),
        activity({ _id: 'act2', startAt: '2027-06-01T11:00' }),
        activity({ _id: 'act3', startAt: '2027-06-01T15:00' }), // the one being dragged
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const next = applyActivityReorder(data, act1Anchor, 'act3', DAY_START);
    const act3 = next.activities.find((a) => a._id === 'act3');
    // A genuine tie: act3 now starts at the exact same instant as act1.
    expect(act3?.startAt).toBe('2027-06-01T09:00');
    // Resolved by array order, not a fake time gap: act3 sits immediately
    // after act1 (its anchor), so the timeline's stable sort places it
    // right after act1 despite the tie.
    const ids = next.activities.map((a) => a._id);
    expect(ids.indexOf('act3')).toBe(ids.indexOf('act1') + 1);
  });
});

describe('applyActivityReorder', () => {
  it('rewrites legId/scenarioId to match a leg-transition drop position', () => {
    const arrivingTransit: EnrichedTransit = {
      arrivesZone: null,
      _id: 'transit1',
      legId: 'legB',
      journeyId: null,
      travelers: null,
      scenarioId: null,
      mode: 'drive',
      from: { id: null, label: 'A' },
      to: { id: null, label: 'B' },
      departsAt: '2027-06-01T08:00',
      routeId: null,
      routeVariant: null,
      bookingId: null,
      booking: null,
      images: [],
      routeInfo: null,
      arrivesAt: '2027-06-01T09:30',
      notes: [],
      hasWarningNote: false,
    };
    const flattened: DayRow[] = [transitRow(arrivingTransit, 'arrive', '2027-06-01T09:30')];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legA', NO_ZONES);
    expect(dragMeta).toHaveLength(1);

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [activity({ legId: 'legA', scenarioId: 'sc1' })],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const next = applyActivityReorder(data, dragMeta[0], 'act1', DAY_START);
    const updated = next.activities.find((a) => a._id === 'act1');
    expect(updated?.legId).toBe('legB');
    expect(updated?.scenarioId).toBeNull();
    expect(updated?.startAt).toBe('2027-06-01T09:30');
  });

  // The Denali-flightseeing scenario: dragging a 2-hour Activity to take
  // over an earlier, no-duration Activity's own slot should push that
  // Activity later by exactly the overlap, and stop there — a further
  // downstream Activity that already starts well clear of the new time
  // needs no adjustment at all.
  it('a mid-day "after" drop cascades only the overlap it creates, stopping at the first Activity that already has room', () => {
    const arrivingTransit: EnrichedTransit = {
      arrivesZone: null,
      _id: 'transit1',
      legId: 'legA',
      journeyId: null,
      travelers: null,
      scenarioId: null,
      mode: 'flight',
      from: { id: null, label: 'A' },
      to: { id: null, label: 'B' },
      departsAt: '2027-06-27T08:00',
      routeId: null,
      routeVariant: null,
      bookingId: null,
      booking: null,
      images: [],
      routeInfo: null,
      arrivesAt: '2027-06-27T09:00',
      notes: [],
      hasWarningNote: false,
    };
    const flattened: DayRow[] = [
      transitRow(arrivingTransit, 'arrive', '2027-06-27T09:00'),
      activityRow(activity({ _id: 'checkin', startAt: '2027-06-27T09:00' })),
      activityRow(activity({ _id: 'westrib', startAt: '2027-06-27T15:00' })),
    ];
    const dragMeta = buildDragMeta(flattened, null, '2027-06-27T09:00', 'legA', NO_ZONES);
    const arrivalAnchor = dragMeta.find((d) => d.id === 'transit-transit1-arrive')!;
    expect(arrivalAnchor.cascadeActivityIds).toEqual(['checkin', 'westrib']);

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({ _id: 'checkin', startAt: '2027-06-27T09:00' }),
        activity({ _id: 'westrib', startAt: '2027-06-27T15:00' }),
        activity({ _id: 'flightseeing', startAt: '2027-06-27T09:30', durationMinutes: 120 }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const next = applyActivityReorder(data, arrivalAnchor, 'flightseeing', '2027-06-27T09:00');
    const byId = (id: string) => next.activities.find((a) => a._id === id);
    expect(byId('flightseeing')?.startAt).toBe('2027-06-27T09:00');
    expect(byId('checkin')?.startAt).toBe('2027-06-27T11:00');
    expect(byId('westrib')?.startAt).toBe('2027-06-27T15:00'); // untouched — no overlap
  });

  // The exact reported bug: dragging Flightseeing upward onto Check-in —
  // Check-in being the day's very first real anchor, with nothing before it
  // to anchor an ordinary "insert after" placement to. dnd-kit's own `over`
  // still just names Check-in's row regardless of drag direction, so
  // DaysView.tsx's own index comparison (dragged Activity's original index
  // vs. the row dropped onto) is what has to pick Check-in's `before`
  // field over its plain fields — reproduced here directly rather than via
  // DaysView.tsx, which isn't unit-tested.
  it('dragging an Activity upward onto an earlier one takes over its slot and pushes it later, stopping at the first Activity with room', () => {
    const flattened: DayRow[] = [
      activityRow(activity({ _id: 'checkin', startAt: '2027-06-27T09:00' })),
      activityRow(
        activity({ _id: 'flightseeing', startAt: '2027-06-27T09:30', durationMinutes: 120 }),
      ),
      activityRow(activity({ _id: 'westrib', startAt: '2027-06-27T12:00' })),
    ];
    const dragMeta = buildDragMeta(flattened, null, '2027-06-27T00:00', 'legA', NO_ZONES);
    const checkinMeta = dragMeta.find(
      (d) => d.source?.kind === 'activity' && d.source.id === 'checkin',
    )!;
    const flightseeingMeta = dragMeta.find(
      (d) => d.source?.kind === 'activity' && d.source.id === 'flightseeing',
    )!;
    expect(checkinMeta.before?.endAt).toBe('2027-06-27T09:00');
    expect(checkinMeta.before?.cascadeActivityIds).toEqual(['checkin', 'flightseeing', 'westrib']);
    // Flightseeing's own index is later than Check-in's — the condition
    // DaysView.tsx reads as "this drag moved the row upward."
    expect(flightseeingMeta.index).toBeGreaterThan(checkinMeta.index);

    const dropMeta: DragMeta = { ...checkinMeta, ...checkinMeta.before };

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({ _id: 'checkin', startAt: '2027-06-27T09:00' }),
        activity({ _id: 'flightseeing', startAt: '2027-06-27T09:30', durationMinutes: 120 }),
        activity({ _id: 'westrib', startAt: '2027-06-27T12:00' }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const next = applyActivityReorder(data, dropMeta, 'flightseeing', '2027-06-27T00:00');
    const byId = (id: string) => next.activities.find((a) => a._id === id);
    expect(byId('flightseeing')?.startAt).toBe('2027-06-27T09:00');
    expect(byId('checkin')?.startAt).toBe('2027-06-27T11:00');
    expect(byId('westrib')?.startAt).toBe('2027-06-27T12:00'); // untouched — no overlap
  });

  // The Homer-Spit bug: dragging a duration-less Activity upward onto the
  // day's very first real anchor used to force it to take over that
  // anchor's exact startAt even though it had no duration to lend — with
  // nothing genuinely displaced, that was just an unrequested time change.
  // A drag onto the front of a container should still move legId/scenarioId
  // (and array position for tie-break purposes) without touching a
  // duration-less Activity's own time at all.
  it('dragging a duration-less Activity onto the front of a container leaves its own time untouched', () => {
    const flattened: DayRow[] = [
      activityRow(activity({ _id: 'drive', startAt: '2027-07-13T06:00' })),
      activityRow(activity({ _id: 'explore', startAt: '2027-07-13T10:45' })),
      activityRow(activity({ _id: 'lunch', startAt: '2027-07-13T12:00' })),
    ];
    const dragMeta = buildDragMeta(flattened, null, '2027-07-13T00:00', 'legA', NO_ZONES);
    const driveMeta = dragMeta.find(
      (d) => d.source?.kind === 'activity' && d.source.id === 'drive',
    )!;
    expect(driveMeta.before?.kind).toBe('front-takeover');
    expect(driveMeta.before?.endAt).toBe('2027-07-13T06:00');

    const dropMeta: DragMeta = { ...driveMeta, ...driveMeta.before };

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({ _id: 'drive', startAt: '2027-07-13T06:00' }),
        activity({ _id: 'explore', startAt: '2027-07-13T10:45', scenarioId: 'bonus' }),
        activity({ _id: 'lunch', startAt: '2027-07-13T12:00', scenarioId: 'bonus' }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const next = applyActivityReorder(data, dropMeta, 'explore', '2027-07-13T00:00');
    const byId = (id: string) => next.activities.find((a) => a._id === id);
    expect(byId('explore')?.startAt).toBe('2027-07-13T10:45'); // unchanged
    expect(byId('explore')?.scenarioId).toBeNull(); // still moves out of the scenario
    expect(byId('drive')?.startAt).toBe('2027-07-13T06:00'); // untouched, no cascade
    expect(byId('lunch')?.startAt).toBe('2027-07-13T12:00'); // untouched, no cascade
  });

  // The same front-of-container drop still forces a takeover when the
  // dragged Activity genuinely has duration to occupy the slot with — this
  // is exactly the pre-existing checkin/flightseeing precedent, just phrased
  // against the new 'front-takeover' kind rather than the old unconditional
  // rule, to pin down that this fix didn't regress it.
  it('still forces a takeover onto the front of a container when the dragged Activity has real duration', () => {
    const flattened: DayRow[] = [
      activityRow(activity({ _id: 'checkin', startAt: '2027-06-27T09:00' })),
      activityRow(
        activity({ _id: 'flightseeing', startAt: '2027-06-27T09:30', durationMinutes: 120 }),
      ),
    ];
    const dragMeta = buildDragMeta(flattened, null, '2027-06-27T00:00', 'legA', NO_ZONES);
    const checkinMeta = dragMeta.find(
      (d) => d.source?.kind === 'activity' && d.source.id === 'checkin',
    )!;
    expect(checkinMeta.before?.kind).toBe('front-takeover');

    const dropMeta: DragMeta = { ...checkinMeta, ...checkinMeta.before };
    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({ _id: 'checkin', startAt: '2027-06-27T09:00' }),
        activity({ _id: 'flightseeing', startAt: '2027-06-27T09:30', durationMinutes: 120 }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const next = applyActivityReorder(data, dropMeta, 'flightseeing', '2027-06-27T00:00');
    const byId = (id: string) => next.activities.find((a) => a._id === id);
    expect(byId('flightseeing')?.startAt).toBe('2027-06-27T09:00');
    expect(byId('checkin')?.startAt).toBe('2027-06-27T11:00');
  });

  // DayTimeline's own EmptyDropZone (a freshly-added, still-empty Scenario's
  // "Nothing here yet — drag an activity in" placeholder) builds exactly
  // this DragMeta shape — no real anchor to take a time from (endAt: null,
  // same convention as a mid-stay "Staying" row), just a scenarioId/legId to
  // hand the dropped Activity. Mirrors the "Check-out on a day with no real
  // top-level content" case above, just assigning a scenarioId instead of
  // clearing one.
  it('dropping an Activity onto an empty scenario’s own drop zone assigns its scenarioId/legId, keeping its own time', () => {
    const emptyZoneMeta: DragMeta = {
      id: 'empty-2027-06-01::scenario-new',
      index: 0,
      endAt: null,
      containerDayStart: DAY_START,
      legId: 'legB',
      scenarioId: 'scenario-new',
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [activity({ _id: 'act1', legId: 'legA', startAt: '2027-06-01T08:00' })],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const next = applyActivityReorder(data, emptyZoneMeta, 'act1', DAY_START, true);
    const moved = next.activities.find((a) => a._id === 'act1');
    expect(moved?.scenarioId).toBe('scenario-new');
    expect(moved?.legId).toBe('legB');
    expect(moved?.startAt).toBe('2027-06-01T08:00'); // untouched — no real anchor to take a time from
  });

  // The reported empty-target-day bug: DayTimeline's own EmptyDropZone
  // builds exactly this shape for a day with nothing scheduled on it at all
  // (endAt: null, same as the empty-scenario case above) — but unlike that
  // case, this drop is landing on a genuinely different calendar day, not
  // just a different container on the same day. `preserveOwnTiming` is
  // false here (DaysView.tsx only ever sets it for a same-day container
  // crossing), so this has to fall through to resolveDropTiming's own
  // crossesDay re-basing rather than leaving the Activity stranded on its
  // old date.
  it('dropping an Activity onto a genuinely empty destination day still relocates it onto that day', () => {
    const emptyDayMeta: DragMeta = {
      id: 'empty-2027-07-13',
      index: 0,
      endAt: null,
      containerDayStart: '2027-07-13T00:00',
      legId: 'legB',
      scenarioId: null,
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({ _id: 'act1', legId: 'legA', startAt: '2027-06-01T08:00', durationMinutes: 30 }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const next = applyActivityReorder(data, emptyDayMeta, 'act1', '2027-07-13T00:00');
    const moved = next.activities.find((a) => a._id === 'act1');
    expect(moved?.legId).toBe('legB');
    // Relocated onto the destination day, keeping its original time-of-day.
    expect(moved?.startAt).toBe('2027-07-13T08:00');
  });

  // The actual Homer-Spit bug: dragging an Activity out of a scenario tab
  // into the top-level day list (or between two scenario tabs) is a
  // cross-container drag — DragMeta's own `index`/`before` are only
  // meaningful within the single buildDragMeta call that produced them, so
  // whatever row dnd-kit's `over` names in the *other* container is not a
  // legitimate "insert after this exact instant" anchor. DaysView.tsx
  // detects this via dnd-kit's own sortable.containerId and passes
  // `crossContainer: true` — this should leave the dragged Activity's own
  // time completely untouched, only moving its legId/scenarioId.
  it('a cross-container drop never forces a time takeover, regardless of the anchor it lands near', () => {
    const flattened: DayRow[] = [
      activityRow(activity({ _id: 'drive', startAt: '2027-07-13T06:00' })),
    ];
    const dragMeta = buildDragMeta(flattened, null, '2027-07-13T00:00', 'legA', NO_ZONES);
    const driveMeta = dragMeta.find(
      (d) => d.source?.kind === 'activity' && d.source.id === 'drive',
    )!;

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({ _id: 'drive', startAt: '2027-07-13T06:00' }),
        activity({ _id: 'explore', startAt: '2027-07-13T10:45', scenarioId: 'bonus' }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    // Dragged from inside a scenario tab, dropped directly onto 'drive' in
    // the top-level container — the same plain DragMeta a same-container
    // "insert after this row" drop would use, but flagged cross-container.
    const next = applyActivityReorder(data, driveMeta, 'explore', '2027-07-13T00:00', true);
    const byId = (id: string) => next.activities.find((a) => a._id === id);
    expect(byId('explore')?.startAt).toBe('2027-07-13T10:45'); // unchanged
    expect(byId('explore')?.scenarioId).toBeNull(); // still moves out of the scenario
    expect(byId('drive')?.startAt).toBe('2027-07-13T06:00'); // untouched, no cascade
  });

  // The Talkeetna-Spinach-Bread bug: dropping a fuzzy Activity right after
  // another fuzzy Activity sharing the same timeLabel used to force it onto
  // that neighbor's sort-key surrogate instant (13:00 for "Afternoon"),
  // silently converting it from fuzzy to real-timed. It should stay fuzzy —
  // same label, no startAt — and let the timeline's alphabetical fuzzy
  // tie-break do the actual ordering.
  it('dropping a fuzzy Activity after another fuzzy Activity keeps it fuzzy under the same label', () => {
    const flattened: DayRow[] = [
      activityRow(activity({ _id: 'riverwalk', timeLabel: 'Afternoon', date: '2027-06-27' })),
      activityRow(activity({ _id: 'callop', startAt: '2027-06-27T18:00' })),
    ];
    const dragMeta = buildDragMeta(flattened, null, '2027-06-27T00:00', 'legA', NO_ZONES);
    const riverwalkAnchor = dragMeta.find((d) => d.id === 'activity-riverwalk')!;
    expect(riverwalkAnchor.anchorTimeLabel).toBe('Afternoon');

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({ _id: 'riverwalk', timeLabel: 'Afternoon', date: '2027-06-27' }),
        activity({ _id: 'callop', startAt: '2027-06-27T18:00' }),
        activity({ _id: 'spinachbread', timeLabel: 'Afternoon', date: '2027-06-27' }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const next = applyActivityReorder(data, riverwalkAnchor, 'spinachbread', '2027-06-27T00:00');
    const updated = next.activities.find((a) => a._id === 'spinachbread');
    expect(updated?.startAt).toBeNull();
    expect(updated?.timeLabel).toBe('Afternoon');
    expect(updated?.date).toBe('2027-06-27');
    // No real slot was taken over, so the untouched 'callop' Activity's own
    // real startAt is left completely alone — nothing to cascade.
    expect(next.activities.find((a) => a._id === 'callop')?.startAt).toBe('2027-06-27T18:00');
  });
});

describe('applyTransitReorder', () => {
  it('shifts arrivesAt by the same delta as departsAt for an unrouted Transit, preserving its duration', () => {
    const dropMeta: DragMeta = {
      id: 'activity-anchor',
      index: 0,
      endAt: '2027-06-01T12:00',
      containerDayStart: DAY_START,
      legId: 'legA',
      scenarioId: null,
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [transit({})],
      activities: [],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
    const next = applyTransitReorder(data, dropMeta, 'transit1', DAY_START);
    const moved = next.transits.find((t) => t._id === 'transit1');
    // Original duration was 90 minutes (08:00 -> 09:30); dropped at 12:00 ->
    // arrivesAt must land at 13:30 to preserve it.
    expect(moved?.departsAt).toBe('2027-06-01T12:00');
    expect(moved?.arrivesAt).toBe('2027-06-01T13:30');
  });

  it('leaves arrivesAt alone for a routed Transit - buildTripView recomputes it from the new departsAt', () => {
    const dropMeta: DragMeta = {
      id: 'activity-anchor',
      index: 0,
      endAt: '2027-06-01T12:00',
      containerDayStart: DAY_START,
      legId: 'legA',
      scenarioId: null,
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [transit({ routeId: 'route1', arrivesAt: null })],
      activities: [],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
    const next = applyTransitReorder(data, dropMeta, 'transit1', DAY_START);
    const moved = next.transits.find((t) => t._id === 'transit1');
    expect(moved?.departsAt).toBe('2027-06-01T12:00');
    expect(moved?.arrivesAt).toBeNull();
  });

  it('reassigns legId and scenarioId to the drop target', () => {
    const dropMeta: DragMeta = {
      id: 'activity-anchor',
      index: 0,
      endAt: '2027-06-01T12:00',
      containerDayStart: DAY_START,
      legId: 'legB',
      scenarioId: 'scenario1',
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [transit({ legId: 'legA', scenarioId: null })],
      activities: [],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
    const next = applyTransitReorder(data, dropMeta, 'transit1', DAY_START);
    const moved = next.transits.find((t) => t._id === 'transit1');
    expect(moved?.legId).toBe('legB');
    expect(moved?.scenarioId).toBe('scenario1');
  });

  it('rebases onto the destination day, keeping time-of-day, on a cross-day drop with no real anchor', () => {
    const dropMeta: DragMeta = {
      id: 'empty-2027-07-13',
      index: 0,
      endAt: null,
      containerDayStart: '2027-07-13T00:00',
      legId: 'legB',
      scenarioId: null,
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [transit({ departsAt: '2027-06-01T08:00', arrivesAt: '2027-06-01T09:30' })],
      activities: [],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
    const next = applyTransitReorder(data, dropMeta, 'transit1', '2027-07-13T00:00');
    const moved = next.transits.find((t) => t._id === 'transit1');
    expect(moved?.departsAt).toBe('2027-07-13T08:00');
    expect(moved?.arrivesAt).toBe('2027-07-13T09:30');
  });

  it("a same-day cross-container drop preserves the Transit's own timing when preserveOwnTiming is set", () => {
    const dropMeta: DragMeta = {
      id: 'activity-anchor',
      index: 0,
      endAt: '2027-06-01T15:00',
      containerDayStart: DAY_START,
      legId: 'legA',
      scenarioId: 'scenario2',
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [transit({})],
      activities: [],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
    const next = applyTransitReorder(data, dropMeta, 'transit1', DAY_START, true);
    const moved = next.transits.find((t) => t._id === 'transit1');
    expect(moved?.departsAt).toBe('2027-06-01T08:00'); // untouched
    expect(moved?.arrivesAt).toBe('2027-06-01T09:30'); // untouched
    expect(moved?.scenarioId).toBe('scenario2'); // still reassigned
  });

  it('repositions the Transit in data.transits right after anchorEntityId when it names another transit', () => {
    const dropMeta: DragMeta = {
      id: 'transit-transit2-arrive',
      index: 0,
      endAt: '2027-06-01T12:00',
      containerDayStart: DAY_START,
      legId: 'legA',
      scenarioId: null,
      source: null,
      anchorEntityId: { kind: 'transit', id: 'transit2' },
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [
        transit({ _id: 'transit1' }),
        transit({ _id: 'transit2', departsAt: '2027-06-01T10:00', arrivesAt: '2027-06-01T11:00' }),
      ],
      activities: [],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
    const next = applyTransitReorder(data, dropMeta, 'transit1', DAY_START);
    const ids = next.transits.map((t) => t._id);
    expect(ids.indexOf('transit1')).toBe(ids.indexOf('transit2') + 1);
  });
});

describe('applyStayReorder', () => {
  const baseDropMeta: DragMeta = {
    id: 'placeholder',
    index: 0,
    endAt: null,
    containerDayStart: DAY_START,
    legId: 'legA',
    scenarioId: null,
    source: null,
    anchorEntityId: null,
    anchorTimeLabel: null,
    endZone: null,
    kind: 'after',
  };

  function dataWithStay(stay: ReturnType<typeof enrichedStay>): TripData {
    return {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [stay],
      transits: [],
      activities: [],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
  }

  it('sets scenarioId to match the drop target, leaving checkInAt/checkOutAt/legId untouched', () => {
    const stay = enrichedStay({
      _id: 'stay1',
      legId: 'legA',
      checkInAt: '2027-06-01T15:00',
      checkOutAt: '2027-06-02T11:00',
    });
    const next = applyStayReorder(
      dataWithStay(stay),
      { ...baseDropMeta, scenarioId: 'scenario_talkeetna' },
      'stay1',
    );
    expect(next.stays[0]).toMatchObject({
      scenarioId: 'scenario_talkeetna',
      checkInAt: '2027-06-01T15:00',
      checkOutAt: '2027-06-02T11:00',
      legId: 'legA',
    });
  });

  it('clears scenarioId back to null when dropped back onto the top-level day', () => {
    const stay = enrichedStay({ _id: 'stay1', scenarioId: 'scenario_talkeetna' });
    const next = applyStayReorder(
      dataWithStay(stay),
      { ...baseDropMeta, scenarioId: null },
      'stay1',
    );
    expect(next.stays[0].scenarioId).toBeNull();
  });

  it('is a no-op when the stayId does not match any Stay', () => {
    const stay = enrichedStay({ _id: 'stay1' });
    const data = dataWithStay(stay);
    const next = applyStayReorder(data, { ...baseDropMeta, scenarioId: 'scenario_x' }, 'missing');
    expect(next.stays).toEqual(data.stays);
  });
});

describe('applyBlockReorder', () => {
  it("shifts every member by the same delta, computed from the block's earliest member", () => {
    const dropMeta: DragMeta = {
      id: 'scenario-tabs-0',
      index: 0,
      endAt: '2027-06-01T10:00', // the block's earliest member (transit1, 08:00) lands here
      containerDayStart: DAY_START,
      legId: 'legA',
      scenarioId: null,
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [transit({ scenarioId: 'ideal', arrivesAt: '2027-06-01T09:00' })],
      activities: [
        activity({ _id: 'idealAct', scenarioId: 'ideal', startAt: '2027-06-01T10:00' }),
        activity({ _id: 'altAct', scenarioId: 'alt', startAt: '2027-06-01T09:00' }),
        activity({ _id: 'bystander', scenarioId: null, startAt: '2027-06-01T20:00' }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
    const next = applyBlockReorder(
      data,
      dropMeta,
      { activityIds: ['idealAct', 'altAct'], transitIds: ['transit1'], stayIds: [] },
      DAY_START,
    );
    const byId = (id: string) => next.activities.find((a) => a._id === id);
    const transitById = next.transits.find((t) => t._id === 'transit1');
    // delta = 10:00 - 08:00 = +120 minutes, applied to every member.
    expect(transitById?.departsAt).toBe('2027-06-01T10:00');
    expect(transitById?.arrivesAt).toBe('2027-06-01T11:00'); // duration preserved
    expect(byId('idealAct')?.startAt).toBe('2027-06-01T12:00');
    expect(byId('altAct')?.startAt).toBe('2027-06-01T11:00');
    expect(byId('bystander')?.startAt).toBe('2027-06-01T20:00'); // untouched — not a member
  });

  it('reassigns legId for every member but never touches scenarioId', () => {
    const dropMeta: DragMeta = {
      id: 'scenario-tabs-0',
      index: 0,
      endAt: '2027-06-01T10:00',
      containerDayStart: DAY_START,
      legId: 'legB',
      scenarioId: null,
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [transit({ legId: 'legA' })],
      activities: [
        activity({
          _id: 'idealAct',
          legId: 'legA',
          scenarioId: 'ideal',
          startAt: '2027-06-01T08:00',
        }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
    const next = applyBlockReorder(
      data,
      dropMeta,
      { activityIds: ['idealAct'], transitIds: ['transit1'], stayIds: [] },
      DAY_START,
    );
    const moved = next.activities.find((a) => a._id === 'idealAct');
    const movedTransit = next.transits.find((t) => t._id === 'transit1');
    expect(moved?.legId).toBe('legB');
    expect(moved?.scenarioId).toBe('ideal'); // untouched
    expect(movedTransit?.legId).toBe('legB');
  });

  it('reassigns legId even for a member with no real startAt to shift', () => {
    const dropMeta: DragMeta = {
      id: 'scenario-tabs-0',
      index: 0,
      endAt: '2027-06-01T10:00',
      containerDayStart: DAY_START,
      legId: 'legB',
      scenarioId: null,
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [transit({})],
      activities: [
        activity({
          _id: 'idealAct',
          legId: 'legA',
          scenarioId: 'ideal',
          startAt: '2027-06-01T08:00',
        }),
        activity({
          _id: 'fuzzyAct',
          legId: 'legA',
          scenarioId: 'ideal',
          startAt: null,
          timeLabel: 'Sometime',
        }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
    const next = applyBlockReorder(
      data,
      dropMeta,
      { activityIds: ['idealAct', 'fuzzyAct'], transitIds: ['transit1'], stayIds: [] },
      DAY_START,
    );
    const fuzzy = next.activities.find((a) => a._id === 'fuzzyAct');
    expect(fuzzy?.legId).toBe('legB');
    expect(fuzzy?.startAt).toBeNull(); // no time to shift, but legId still moves
  });

  it('still reassigns legId for every member when the WHOLE block is fuzzy Activities with zero Transits — no real anchor time to shift from at all', () => {
    const dropMeta: DragMeta = {
      id: 'scenario-tabs-0',
      index: 0,
      endAt: '2027-06-01T10:00',
      containerDayStart: DAY_START,
      legId: 'legB',
      scenarioId: null,
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({
          _id: 'fuzzyOne',
          legId: 'legA',
          scenarioId: 'ideal',
          startAt: null,
          timeLabel: 'Sometime',
        }),
        activity({
          _id: 'fuzzyTwo',
          legId: 'legA',
          scenarioId: 'alt',
          startAt: null,
          timeLabel: 'Sometime else',
        }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
    const next = applyBlockReorder(
      data,
      dropMeta,
      { activityIds: ['fuzzyOne', 'fuzzyTwo'], transitIds: [], stayIds: [] },
      DAY_START,
    );
    const one = next.activities.find((a) => a._id === 'fuzzyOne');
    const two = next.activities.find((a) => a._id === 'fuzzyTwo');
    expect(one?.legId).toBe('legB');
    expect(two?.legId).toBe('legB');
    expect(one?.startAt).toBeNull(); // no time invented for either
    expect(two?.startAt).toBeNull();
    // Each keeps its own scenarioId (which branch it's in) — only legId
    // reassigns, same as every other applyBlockReorder case.
    expect(one?.scenarioId).toBe('ideal');
    expect(two?.scenarioId).toBe('alt');
  });

  it("retargets a fuzzy (date-only, no startAt) member's date to the destination day", () => {
    // Regression: a scenario-group bundle where every member is date-only
    // (e.g. a "Morning" timeLabel Activity with no real startAt) has no
    // real anchor time for the delta shift to touch, but each member still
    // needs to land on the drop's destination day — activitiesByDate (the
    // model's own day-grouping) reads `date`, not startAt, for a member in
    // this state. Leaving `date` at the block's original day here used to
    // strand every member behind on drop, even though legId moved.
    const dropMeta: DragMeta = {
      id: 'scenario-tabs-0',
      index: 0,
      endAt: null,
      containerDayStart: '2027-07-13T00:00',
      legId: 'legB',
      scenarioId: null,
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({
          _id: 'idealFuzzy',
          legId: 'legA',
          scenarioId: 'ideal',
          startAt: null,
          timeLabel: 'Morning',
          date: '2027-07-12',
        }),
        activity({
          _id: 'altFuzzy',
          legId: 'legA',
          scenarioId: 'alt',
          startAt: null,
          timeLabel: 'Morning',
          date: '2027-07-12',
        }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
    const next = applyBlockReorder(
      data,
      dropMeta,
      { activityIds: ['idealFuzzy', 'altFuzzy'], transitIds: [], stayIds: [] },
      '2027-07-13T00:00',
    );
    const byId = (id: string) => next.activities.find((a) => a._id === id);
    expect(byId('idealFuzzy')?.date).toBe('2027-07-13');
    expect(byId('altFuzzy')?.date).toBe('2027-07-13');
    // Still no invented time, and timeLabel/legId behave as before.
    expect(byId('idealFuzzy')?.startAt).toBeNull();
    expect(byId('idealFuzzy')?.timeLabel).toBe('Morning');
    expect(byId('idealFuzzy')?.legId).toBe('legB');
  });

  it('rebases the block onto a different calendar day when dropped there', () => {
    const dropMeta: DragMeta = {
      id: 'empty-2027-07-13',
      index: 0,
      endAt: null,
      containerDayStart: '2027-07-13T00:00',
      legId: 'legB',
      scenarioId: null,
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({
          _id: 'idealAct',
          legId: 'legA',
          scenarioId: 'ideal',
          startAt: '2027-06-01T08:00',
        }),
        activity({ _id: 'altAct', legId: 'legA', scenarioId: 'alt', startAt: '2027-06-01T09:00' }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
    const next = applyBlockReorder(
      data,
      dropMeta,
      { activityIds: ['idealAct', 'altAct'], transitIds: [], stayIds: [] },
      '2027-07-13T00:00',
    );
    const byId = (id: string) => next.activities.find((a) => a._id === id);
    // No real anchor, but this crosses days — re-bases onto 2027-07-13,
    // keeping each member's own time-of-day and relative offset.
    expect(byId('idealAct')?.startAt).toBe('2027-07-13T08:00');
    expect(byId('altAct')?.startAt).toBe('2027-07-13T09:00');
  });

  it("reassigns a member Stay's legId but never its checkInAt/checkOutAt/scenarioId — real booking facts a block move shouldn't rewrite", () => {
    const dropMeta: DragMeta = {
      id: 'scenario-tabs-0',
      index: 0,
      endAt: '2027-06-01T10:00',
      containerDayStart: DAY_START,
      legId: 'legB',
      scenarioId: null,
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [
        enrichedStay({
          _id: 'stay1',
          legId: 'legA',
          scenarioId: 'ideal',
          checkInAt: '2027-06-01T15:00',
          checkOutAt: '2027-06-02T11:00',
        }),
      ],
      transits: [],
      activities: [
        activity({
          _id: 'idealAct',
          legId: 'legA',
          scenarioId: 'ideal',
          startAt: '2027-06-01T08:00',
        }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
    const next = applyBlockReorder(
      data,
      dropMeta,
      { activityIds: ['idealAct'], transitIds: [], stayIds: ['stay1'] },
      DAY_START,
    );
    const movedStay = next.stays.find((s) => s._id === 'stay1');
    expect(movedStay?.legId).toBe('legB');
    expect(movedStay?.scenarioId).toBe('ideal'); // untouched — still the same branch
    expect(movedStay?.checkInAt).toBe('2027-06-01T15:00'); // untouched — a real booking fact
    expect(movedStay?.checkOutAt).toBe('2027-06-02T11:00'); // untouched
    // The Stay's own checkInAt is excluded from anchorTime, so the delta is
    // still measured from idealAct's own 08:00 (-> dropped at 10:00, +120min).
    expect(next.activities.find((a) => a._id === 'idealAct')?.startAt).toBe('2027-06-01T10:00');
  });
});

describe('applyGroupActivityReorder', () => {
  // A drag-handle multi-select (DayTimeline.tsx) moving two Activities at
  // once: they should land back-to-back, in the order handed in, starting
  // right at the drop anchor's own endAt — the same "insert after this
  // instant" contract a single-Activity drop already uses, just chained.
  it('lands a multi-selected group back-to-back in the given order, cascading a downstream collision only once', () => {
    const dropMeta: DragMeta = {
      id: 'activity-anchor',
      index: 0,
      endAt: '2027-06-01T09:00',
      containerDayStart: DAY_START,
      legId: 'legA',
      scenarioId: null,
      source: { kind: 'activity', id: 'anchor' },
      anchorEntityId: { kind: 'activity', id: 'anchor' },
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
      cascadeActivityIds: ['bystander'],
    };

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({ _id: 'anchor', startAt: '2027-06-01T08:00' }),
        activity({ _id: 'bystander', startAt: '2027-06-01T09:15' }),
        activity({ _id: 'g1', startAt: '2027-06-01T15:00', durationMinutes: 30 }),
        activity({ _id: 'g2', startAt: '2027-06-01T16:00' }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const next = applyGroupActivityReorder(data, dropMeta, ['g1', 'g2'], DAY_START, () => false);
    const byId = (id: string) => next.activities.find((a) => a._id === id);

    // g1 takes over the drop anchor's own endAt; g2 chains right after g1's
    // own end (09:00 + 30min duration), not after the original anchor again.
    expect(byId('g1')?.startAt).toBe('2027-06-01T09:00');
    expect(byId('g2')?.startAt).toBe('2027-06-01T09:30');
    // The bystander only had to move once, out of g1's way — g2 lands
    // exactly where the bystander already sits after that, so a second
    // cascade pass over the same bystander is a no-op rather than a double
    // shift.
    expect(byId('bystander')?.startAt).toBe('2027-06-01T09:30');

    // Array order: both group members inserted, in order, right after their
    // shared anchor.
    const ids = next.activities.map((a) => a._id);
    expect(ids.indexOf('g1')).toBe(ids.indexOf('anchor') + 1);
    expect(ids.indexOf('g2')).toBe(ids.indexOf('g1') + 1);
  });

  // A multi-day selection (TripSelectionsContextObject.ts's ActivitySelection
  // now records each selected Activity's own origin container) can mix
  // members that are and aren't crossing into the drop's own container —
  // `shouldPreserveOwnTiming` is asked per Activity rather than once for the
  // whole group. DaysView.tsx only ever answers `true` for a *same-day*
  // container crossing (g1 here: dragged in from a scenario tab on the same
  // date, so its own time-of-day should carry over untouched, only legId/
  // scenarioId moving) — a member whose origin is a genuinely different
  // calendar day (g2: still gets `false`, same as any real cross-day member
  // would) instead takes over the position, landing right after whatever the
  // previous group member ended up at.
  it('asks shouldPreserveOwnTiming per group member, so only a same-day crossing skips the time takeover', () => {
    const dropMeta: DragMeta = {
      id: 'activity-anchor',
      index: 0,
      endAt: '2027-06-01T09:00',
      containerDayStart: DAY_START,
      legId: 'legB',
      scenarioId: null,
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
      cascadeActivityIds: [],
    };

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        // Same calendar day as the drop (2027-06-01), just a different
        // scenario container — a realistic `preserveOwnTiming: true` case.
        activity({ _id: 'g1', legId: 'legA', scenarioId: 'sc1', startAt: '2027-06-01T20:00' }),
        // A genuinely different calendar day — a realistic
        // `preserveOwnTiming: false` case, same as any cross-day member.
        activity({ _id: 'g2', legId: 'legA', startAt: '2027-06-05T15:00', durationMinutes: 30 }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const next = applyGroupActivityReorder(
      data,
      dropMeta,
      ['g1', 'g2'],
      DAY_START,
      (id) => id === 'g1',
    );
    const byId = (id: string) => next.activities.find((a) => a._id === id);

    // g1's same-day crossing left its own time untouched, only legId/
    // scenarioId moved.
    expect(byId('g1')?.startAt).toBe('2027-06-01T20:00');
    expect(byId('g1')?.legId).toBe('legB');
    expect(byId('g1')?.scenarioId).toBeNull();

    // g2 crossed days: it takes over right after g1's own (untouched) start,
    // landing on the destination day rather than staying on its old date.
    expect(byId('g2')?.startAt).toBe('2027-06-01T20:00');
    expect(byId('g2')?.legId).toBe('legB');
  });
});

describe('applySingleRowDragEnd', () => {
  // The actual Homer-Spit bug, reproduced through the real dispatcher rather
  // than by calling applyActivityReorder directly with a hand-picked
  // preserveOwnTiming flag — the movingUp/containerChanged/preserveOwnTiming
  // resolution used to live only in DaysView.tsx's own handleDragEnd, which
  // isn't unit-tested; now that it's resolveDragEndPlacement (this file),
  // this closes that gap. Dragging 'explore' out of a scenario tab
  // ('2027-07-13::bonus') and dropping it directly onto 'drive' in the
  // top-level container ('2027-07-13') is a same-day cross-container
  // drop — it should leave explore's own time untouched, only reassigning
  // legId/scenarioId to drive's own.
  it('resolves preserveOwnTiming itself for a same-day cross-container Activity drop', () => {
    const topLevelFlattened: DayRow[] = [
      activityRow(activity({ _id: 'drive', legId: 'legB', startAt: '2027-07-13T06:00' })),
    ];
    const topLevelMeta = buildDragMeta(
      topLevelFlattened,
      null,
      '2027-07-13T00:00',
      'legB',
      NO_ZONES,
    );
    const driveMeta = topLevelMeta.find(
      (d) => d.source?.kind === 'activity' && d.source.id === 'drive',
    )!;

    const scenarioFlattened: DayRow[] = [
      activityRow(
        activity({
          _id: 'explore',
          legId: 'legA',
          scenarioId: 'bonus',
          startAt: '2027-07-13T10:45',
        }),
      ),
    ];
    const scenarioMeta = buildDragMeta(
      scenarioFlattened,
      'bonus',
      '2027-07-13T00:00',
      'legA',
      NO_ZONES,
    );
    const exploreMeta = scenarioMeta.find(
      (d) => d.source?.kind === 'activity' && d.source.id === 'explore',
    )!;

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({ _id: 'drive', legId: 'legB', startAt: '2027-07-13T06:00' }),
        activity({
          _id: 'explore',
          legId: 'legA',
          scenarioId: 'bonus',
          startAt: '2027-07-13T10:45',
        }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const result = applySingleRowDragEnd(
      data,
      exploreMeta,
      driveMeta,
      '2027-07-13::bonus',
      '2027-07-13',
    )!;
    const byId = (id: string) => result.activities.find((a) => a._id === id);
    expect(byId('explore')?.startAt).toBe('2027-07-13T10:45'); // unchanged
    expect(byId('explore')?.legId).toBe('legB'); // reassigned to drive's own leg
    expect(byId('explore')?.scenarioId).toBeNull(); // moved out of the scenario
    expect(byId('drive')?.startAt).toBe('2027-07-13T06:00'); // untouched, no cascade
  });

  // The actual Talkeetna-Spinach-Bread bug, reproduced through the real
  // dispatcher: a fuzzy ("Afternoon", no startAt) Activity that lives in the
  // top-level day container gets dragged into a scenario tab and dropped
  // onto that tab's very first row (a Transit's Depart boundary). This is a
  // same-day cross-container drop, so preserveOwnTiming forces endAt to
  // null — but the dragged Activity has no startAt of its own to "keep"
  // either, so without the fix it fell through resolveDropTiming's ownStartAt
  // ?? dayStart fallback and got stamped with a false, precise midnight
  // startAt (losing "Afternoon" entirely). It should stay fuzzy, keeping its
  // own timeLabel, and only reassign legId/scenarioId to the drop target's.
  it('keeps a fuzzy Activity fuzzy on a same-day cross-container drop with no real anchor to lend it a time', () => {
    const snack = activity({
      _id: 'spinachbread',
      legId: 'legA',
      scenarioId: null,
      timeLabel: 'Afternoon',
      date: '2027-06-27',
      mealType: 'snack',
      diningFormat: 'sit-down',
    });
    const topLevelMeta = buildDragMeta(
      [activityRow(snack)],
      null,
      '2027-06-27T00:00',
      'legA',
      NO_ZONES,
    );
    const snackMeta = topLevelMeta.find(
      (d) => d.source?.kind === 'activity' && d.source.id === 'spinachbread',
    )!;

    const departTransit = transit({
      _id: 'anchorageDepart',
      legId: 'legA',
      scenarioId: 'scenario_jun27_alt',
      departsAt: '2027-06-27T00:15',
      arrivesAt: '2027-06-27T02:16',
    });
    const scenarioMeta = buildDragMeta(
      [transitRow(departTransit, 'depart', '2027-06-27T00:15')],
      'scenario_jun27_alt',
      '2027-06-27T00:00',
      'legA',
      NO_ZONES,
    );
    const departMeta = scenarioMeta.find((d) => d.id === 'transit-anchorageDepart-depart')!;

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [departTransit],
      activities: [snack],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const result = applySingleRowDragEnd(
      data,
      snackMeta,
      departMeta,
      '2027-06-27',
      '2027-06-27::scenario_jun27_alt',
    )!;
    const updated = result.activities.find((a) => a._id === 'spinachbread');
    expect(updated?.startAt).toBeNull();
    expect(updated?.timeLabel).toBe('Afternoon');
    expect(updated?.date).toBe('2027-06-27');
    expect(updated?.scenarioId).toBe('scenario_jun27_alt');
  });

  it('returns null for a row with no drag source (never actually reachable as the active side of a real drag)', () => {
    const notASource: DragMeta = {
      id: 'stage-transit1-eco-0',
      index: 0,
      endAt: '2027-06-01T09:00',
      containerDayStart: DAY_START,
      legId: 'legA',
      scenarioId: null,
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };
    expect(applySingleRowDragEnd(data, notASource, notASource, 'c1', 'c1')).toBeNull();
  });

  // A scenario-group drag routed through the real dispatcher lands on
  // applyBlockReorder, same as DaysView.tsx's own handleDragEnd used to
  // dispatch by hand on activeMeta.scenarioGroup.
  it('routes a scenario-group source to applyBlockReorder, moving its Transit and Activity together', () => {
    const idealTransit = transit({
      _id: 'blockTransit',
      legId: 'legA',
      scenarioId: 'ideal',
      departsAt: '2027-06-01T08:00',
      arrivesAt: '2027-06-01T09:00',
    });
    const tracks: ScenarioTrack[] = [
      track({
        scenario: {
          _id: 'ideal',
          legId: 'legA',
          tone: 'ideal',
          label: 'Ideal',
          icon: 'sunny',
          images: [],
        },
        notes: [],
        rows: [
          transitRow(idealTransit, 'depart', '2027-06-01T08:00'),
          activityRow(
            activity({
              _id: 'idealAct',
              legId: 'legA',
              scenarioId: 'ideal',
              startAt: '2027-06-01T10:00',
            }),
          ),
        ],
      }),
    ];
    const flattened: DayRow[] = [
      activityRow(activity({ _id: 'anchorAct', legId: 'legB', startAt: '2027-06-01T07:00' })),
      boxRow('2027-06-01T08:00', tracks),
    ];
    const dragMeta = buildDragMeta(flattened, null, DAY_START, 'legB', NO_ZONES);
    const scenarioEntry = dragMeta.find((d) => d.source?.kind === 'scenario-group')!;
    const anchorEntry = dragMeta.find(
      (d) => d.source?.kind === 'activity' && d.source.id === 'anchorAct',
    )!;

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [idealTransit],
      activities: [
        activity({ _id: 'anchorAct', legId: 'legB', startAt: '2027-06-01T07:00' }),
        activity({
          _id: 'idealAct',
          legId: 'legA',
          scenarioId: 'ideal',
          startAt: '2027-06-01T10:00',
        }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const result = applySingleRowDragEnd(data, scenarioEntry, anchorEntry, 'day1', 'day1')!;
    // legId reassigns to the drop target's (anchorAct's own legId, 'legB'),
    // same as applyBlockReorder's own dedicated tests already cover — this
    // just confirms the dispatcher actually reaches it.
    expect(result.transits.find((t) => t._id === 'blockTransit')?.legId).toBe('legB');
    expect(result.activities.find((a) => a._id === 'idealAct')?.legId).toBe('legB');
    // scenarioId is untouched by a block move — still 'ideal'.
    expect(result.activities.find((a) => a._id === 'idealAct')?.scenarioId).toBe('ideal');
  });
});

describe('applyGroupDragEnd', () => {
  // Mirrors the applyGroupActivityReorder test above exactly, but calling
  // through the real multi-select dispatcher (selectedRows shaped exactly
  // like RowSelection.rows' own values) rather than applyGroupActivityReorder
  // directly, to confirm the dispatcher's own isPureActivitySelection check
  // routes a same-container, all-Activity, single-member-each selection to
  // it.
  it('routes a pure-Activity multi-select to applyGroupActivityReorder', () => {
    const overMeta: DragMeta = {
      id: 'activity-anchor',
      index: 5,
      endAt: '2027-06-01T09:00',
      containerDayStart: DAY_START,
      legId: 'legA',
      scenarioId: null,
      source: { kind: 'activity', id: 'anchor' },
      anchorEntityId: { kind: 'activity', id: 'anchor' },
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
      cascadeActivityIds: ['bystander'],
    };
    const activeMeta: DragMeta = {
      ...overMeta,
      id: 'activity-g1',
      index: 0,
      source: { kind: 'activity', id: 'g1' },
    };

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [],
      activities: [
        activity({ _id: 'anchor', startAt: '2027-06-01T08:00' }),
        activity({ _id: 'bystander', startAt: '2027-06-01T09:15' }),
        activity({ _id: 'g1', startAt: '2027-06-01T15:00', durationMinutes: 30 }),
        activity({ _id: 'g2', startAt: '2027-06-01T16:00' }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const selectedRows = [
      {
        containerId: 'container1',
        members: { activityIds: ['g1'], transitIds: [], stayIds: [] },
        isScenarioGroup: false,
      },
      {
        containerId: 'container1',
        members: { activityIds: ['g2'], transitIds: [], stayIds: [] },
        isScenarioGroup: false,
      },
    ];

    const result = applyGroupDragEnd(
      data,
      activeMeta,
      overMeta,
      'container1',
      'container1',
      selectedRows,
    )!;
    const byId = (id: string) => result.activities.find((a) => a._id === id);
    expect(byId('g1')?.startAt).toBe('2027-06-01T09:00');
    expect(byId('g2')?.startAt).toBe('2027-06-01T09:30');
    expect(byId('bystander')?.startAt).toBe('2027-06-01T09:30');
    const ids = result.activities.map((a) => a._id);
    expect(ids.indexOf('g1')).toBe(ids.indexOf('anchor') + 1);
    expect(ids.indexOf('g2')).toBe(ids.indexOf('g1') + 1);
  });

  // A mixed selection (a Transit row alongside a plain Activity row) fails
  // the pure-Activity check — applyGroupActivityReorder has no concept of a
  // Transit member — and moves instead as one rigid formation via
  // applyBlockReorder. Both rows here
  // are plain (isScenarioGroup: false, hand-picked individually, neither
  // itself a scenario-tabs bundle), and the drop targets a real alternate
  // scenario — the reported bug: dragging a meal/transit multi-select into
  // an alternate scenario silently left both stranded on their original
  // scenarioId, since applyBlockReorder used to never reassign it at all.
  it('routes a mixed Transit+Activity multi-select to applyBlockReorder, reassigning scenarioId for plain rows', () => {
    const overMeta: DragMeta = {
      id: 'scenario-tabs-0',
      index: 0,
      endAt: '2027-06-01T10:00',
      containerDayStart: DAY_START,
      legId: 'legA',
      scenarioId: 'alt',
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const activeMeta: DragMeta = {
      ...overMeta,
      id: 'transit-transit1-depart',
      source: { kind: 'transit', id: 'transit1' },
    };

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [transit({ scenarioId: null, arrivesAt: '2027-06-01T09:00' })],
      activities: [
        activity({ _id: 'idealAct', scenarioId: null, startAt: '2027-06-01T10:00' }),
        activity({ _id: 'bystander', scenarioId: null, startAt: '2027-06-01T20:00' }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const selectedRows = [
      {
        containerId: 'c1',
        members: { activityIds: ['idealAct'], transitIds: [], stayIds: [] },
        isScenarioGroup: false,
      },
      {
        containerId: 'c1',
        members: { activityIds: [], transitIds: ['transit1'], stayIds: [] },
        isScenarioGroup: false,
      },
    ];

    const result = applyGroupDragEnd(data, activeMeta, overMeta, 'c1', 'c1', selectedRows)!;
    const byId = (id: string) => result.activities.find((a) => a._id === id);
    const transitById = result.transits.find((t) => t._id === 'transit1');
    // delta = 10:00 - 08:00 = +120 minutes, applied to every member — same
    // shift applyBlockReorder's own dedicated test already covers.
    expect(transitById?.departsAt).toBe('2027-06-01T10:00');
    expect(transitById?.arrivesAt).toBe('2027-06-01T11:00');
    expect(byId('idealAct')?.startAt).toBe('2027-06-01T12:00');
    expect(byId('bystander')?.startAt).toBe('2027-06-01T20:00'); // untouched — not a member
    // The fix under test: both plain rows picked up the drop's destination
    // scenarioId, same as a lone drag of either would.
    expect(transitById?.scenarioId).toBe('alt');
    expect(byId('idealAct')?.scenarioId).toBe('alt');
  });

  // A scenario-group bundle mixed into the same multi-select as a plain
  // Activity row must keep its own members' scenarioId untouched (their
  // branch identity), while the plain row alongside it still reassigns —
  // the two rules applyBlockReorder's scenarioReassignIds now distinguishes.
  it('preserves a scenario-group member’s own scenarioId while reassigning a plain row mixed into the same drag', () => {
    const overMeta: DragMeta = {
      id: 'anchor',
      index: 0,
      endAt: '2027-06-01T10:00',
      containerDayStart: DAY_START,
      legId: 'legA',
      scenarioId: 'alt',
      source: null,
      anchorEntityId: null,
      anchorTimeLabel: null,
      endZone: null,
      kind: 'after',
    };
    const activeMeta: DragMeta = {
      ...overMeta,
      id: 'transit-transit1-depart',
      source: { kind: 'transit', id: 'transit1' },
    };

    const data: TripData = {
      trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
      legs: [],
      stays: [],
      transits: [transit({ scenarioId: 'ideal', arrivesAt: '2027-06-01T09:00' })],
      activities: [
        // Belongs to the dragged scenario-group bundle — its own branch
        // identity must survive the drag unchanged.
        activity({ _id: 'groupAct', scenarioId: 'ideal', startAt: '2027-06-01T08:30' }),
        // Hand-picked alongside the bundle, but not part of it — a plain
        // row, so it should pick up the drop's destination scenarioId.
        activity({ _id: 'plainAct', scenarioId: null, startAt: '2027-06-01T10:00' }),
      ],
      scenarios: [],
      notes: [],
      bookings: [],
      travelModeOverrides: [],
      dayTitles: [],
      routes: [],
    };

    const selectedRows = [
      {
        containerId: 'c1',
        members: {
          activityIds: ['groupAct'],
          transitIds: ['transit1'],
          stayIds: [],
        },
        isScenarioGroup: true,
      },
      {
        containerId: 'c1',
        members: { activityIds: ['plainAct'], transitIds: [], stayIds: [] },
        isScenarioGroup: false,
      },
    ];

    const result = applyGroupDragEnd(data, activeMeta, overMeta, 'c1', 'c1', selectedRows)!;
    const byId = (id: string) => result.activities.find((a) => a._id === id);
    const transitById = result.transits.find((t) => t._id === 'transit1');
    expect(transitById?.scenarioId).toBe('ideal'); // scenario-group member — untouched
    expect(byId('groupAct')?.scenarioId).toBe('ideal'); // scenario-group member — untouched
    expect(byId('plainAct')?.scenarioId).toBe('alt'); // plain row — reassigned
  });
});

describe('drag-reorder across time zones', () => {
  // June: Denver is UTC-6, Page (America/Phoenix) UTC-7. 10:45 in Denver is
  // 09:45 in Page.
  const DENVER = 'America/Denver';
  const PAGE = 'America/Phoenix';
  const on = (zone: string) => ({ id: null, label: zone, timeZone: zone });
  const tripOf = (activities: EnrichedActivity[], transits: EnrichedTransit[] = []): TripData => ({
    trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
    legs: [],
    stays: [],
    transits,
    activities,
    scenarios: [],
    notes: [],
    bookings: [],
    travelModeOverrides: [],
    dayTitles: [],
    routes: [],
  });
  const after = (
    endAt: string,
    endZone: string | null,
    extra: Partial<DragMeta> = {},
  ): DragMeta => ({
    id: 'anchor',
    index: 5,
    endAt,
    endZone,
    containerDayStart: DAY_START,
    legId: 'legA',
    scenarioId: null,
    source: null,
    anchorEntityId: null,
    anchorTimeLabel: null,
    kind: 'after',
    ...extra,
  });
  const startOf = (data: TripData, id: string) =>
    data.activities.find((a) => a._id === id)?.startAt;

  it('lands a dropped activity right after its anchor in real time, on its own clock', () => {
    const den = activity({
      _id: 'den',
      startAt: '2027-06-01T10:00',
      durationMinutes: 45,
      place: on(DENVER),
    });
    const anchor = buildDragMeta([activityRow(den)], null, DAY_START, 'legA', NO_ZONES).find(
      (d) => d.anchorEntityId?.id === 'den',
    )!;
    expect(anchor.endZone).toBe(DENVER);
    const page = activity({ _id: 'page', startAt: '2027-06-01T14:00', place: on(PAGE) });
    const next = applyActivityReorder(tripOf([den, page]), anchor, 'page', DAY_START);
    expect(startOf(next, 'page')).toBe('2027-06-01T09:45');
  });

  it('pushes a later activity on another clock that really overlaps the drop', () => {
    // The drop runs 10:00 to 10:45 in Page, to 11:45 in Denver; 11:30 in Denver overlaps.
    const page = activity({ _id: 'page', durationMinutes: 45, place: on(PAGE) });
    const den = activity({ _id: 'den', startAt: '2027-06-01T11:30', place: on(DENVER) });
    const meta = after('2027-06-01T10:00', PAGE, { cascadeActivityIds: ['den'] });
    const next = applyActivityReorder(tripOf([page, den]), meta, 'page', DAY_START);
    expect(startOf(next, 'den')).toBe('2027-06-01T11:45');
  });

  it('leaves a later activity on another clock that already has room', () => {
    // The drop ends 10:45 in Denver, 09:45 in Page; 10:00 in Page is after it.
    const den = activity({ _id: 'den', durationMinutes: 45, place: on(DENVER) });
    const page = activity({ _id: 'page', startAt: '2027-06-01T10:00', place: on(PAGE) });
    const meta = after('2027-06-01T10:00', DENVER, { cascadeActivityIds: ['page'] });
    const next = applyActivityReorder(tripOf([den, page]), meta, 'den', DAY_START);
    expect(startOf(next, 'page')).toBe('2027-06-01T10:00');
  });

  it('writes a zone-less dropped activity on the trip’s clock, as the day list reads it', () => {
    // The Denver anchor runs 08:00 to 10:00 (16:00 UTC); by 09:00 the trip's
    // clock is on Page, where 16:00 UTC is 09:00.
    const den = activity({
      _id: 'den',
      startAt: '2027-06-01T08:00',
      durationMinutes: 120,
      place: on(DENVER),
    });
    const page = activity({ _id: 'page', startAt: '2027-06-01T09:00', place: on(PAGE) });
    const plain = activity({ _id: 'plain', startAt: '2027-06-01T14:00' });
    const next = applyActivityReorder(
      tripOf([den, page, plain]),
      after('2027-06-01T10:00', DENVER),
      'plain',
      DAY_START,
    );
    expect(startOf(next, 'plain')).toBe('2027-06-01T09:00');
  });

  it('keeps the wall clock in a trip with no zones at all', () => {
    const plain = activity({ _id: 'plain', startAt: '2027-06-01T14:00' });
    const next = applyActivityReorder(
      tripOf([plain]),
      after('2027-06-01T10:00', null),
      'plain',
      DAY_START,
    );
    expect(startOf(next, 'plain')).toBe('2027-06-01T10:00');
  });

  it('lands on the previous date on its own clock when that is right after the anchor', () => {
    // 00:15 in Denver on the 2nd is 23:15 on the 1st in Page.
    const page = activity({ _id: 'page', startAt: '2027-06-02T14:00', place: on(PAGE) });
    const next = applyActivityReorder(
      tripOf([page]),
      after('2027-06-02T00:15', DENVER),
      'page',
      '2027-06-02T00:00',
    );
    expect(startOf(next, 'page')).toBe('2027-06-01T23:15');
  });

  it('moves a transit by real time across a daylight-saving change, keeping its real length', () => {
    // Denver leaves daylight time at 02:00 on Nov 7 2027: 23:00 MDT to 03:00 MST
    // is five real hours. Moved three hours earlier, it arrives 01:00 MDT.
    const t = transit({
      from: on(DENVER),
      to: on(DENVER),
      departsAt: '2027-11-06T23:00',
      arrivesAt: '2027-11-07T03:00',
    });
    const next = applyTransitReorder(
      tripOf([], [t]),
      after('2027-11-06T20:00', DENVER, { containerDayStart: '2027-11-06T00:00' }),
      'transit1',
      '2027-11-06T00:00',
    );
    expect(next.transits[0]).toMatchObject({
      departsAt: '2027-11-06T20:00',
      arrivesAt: '2027-11-07T01:00',
    });
  });

  it('ends an activity anchor after its real length across a daylight-saving change', () => {
    // 01:00 to 03:00 MDT on Nov 7 2027 is two real hours, ending 02:00 MST.
    const late = activity({
      _id: 'late',
      startAt: '2027-11-07T01:00',
      durationMinutes: 120,
      place: on(DENVER),
    });
    const clock = tripClock(tripOf([late]));
    const meta = buildDragMeta([activityRow(late)], null, '2027-11-07T00:00', 'legA', clock);
    expect(meta.find((m) => m.anchorEntityId?.id === 'late')?.endAt).toBe('2027-11-07T02:00');
  });

  it('anchors a drop after a scenario box on the box’s own clock', () => {
    const box = { ...boxRow('2027-06-01T10:00', []), zone: DENVER };
    const meta = buildDragMeta([box], null, DAY_START, 'legA', NO_ZONES);
    expect(meta.map((m) => m.endZone)).toEqual(meta.map(() => DENVER));
  });

  it('departs a dropped transit on its origin’s clock', () => {
    const t = transit({
      from: on(PAGE),
      departsAt: '2027-06-01T08:00',
      arrivesAt: '2027-06-01T09:30',
    });
    const next = applyTransitReorder(
      tripOf([], [t]),
      after('2027-06-01T10:00', DENVER),
      'transit1',
      DAY_START,
    );
    expect(next.transits[0]).toMatchObject({
      departsAt: '2027-06-01T09:00',
      arrivesAt: '2027-06-01T10:30',
    });
  });

  it('moves a block by its earliest member in real time, not by wall clock', () => {
    // 09:30 in Denver (15:30 UTC) is before 09:00 in Page (16:00 UTC). The drop
    // anchor, 11:00 in Page, is 12:00 in Denver.
    const t = transit({
      from: on(DENVER),
      departsAt: '2027-06-01T09:30',
      arrivesAt: '2027-06-01T10:00',
    });
    const page = activity({ _id: 'page', startAt: '2027-06-01T09:00', place: on(PAGE) });
    const next = applyBlockReorder(
      tripOf([page], [t]),
      after('2027-06-01T11:00', PAGE),
      { activityIds: ['page'], transitIds: ['transit1'], stayIds: [] },
      DAY_START,
    );
    expect(next.transits[0].departsAt).toBe('2027-06-01T12:00');
    expect(startOf(next, 'page')).toBe('2027-06-01T11:30');
  });

  it('chains a group drop on each member’s own clock, in real-time order', () => {
    // Denver 09:30 (15:30 UTC) comes before Page 09:00 (16:00 UTC).
    const den = activity({
      _id: 'den',
      startAt: '2027-06-01T09:30',
      durationMinutes: 30,
      place: on(DENVER),
    });
    const page = activity({
      _id: 'page',
      startAt: '2027-06-01T09:00',
      durationMinutes: 30,
      place: on(PAGE),
    });
    // Anchored on Page's clock: 11:00 in Page is 12:00 in Denver.
    const overMeta = after('2027-06-01T11:00', PAGE);
    const activeMeta = {
      ...overMeta,
      id: 'drag',
      index: 0,
      source: { kind: 'activity', id: 'den' },
    } as DragMeta;
    const row = (id: string) => ({
      containerId: 'c1',
      members: { activityIds: [id], transitIds: [], stayIds: [] },
      isScenarioGroup: false,
    });
    const next = applyGroupDragEnd(tripOf([page, den]), activeMeta, overMeta, 'c1', 'c1', [
      row('page'),
      row('den'),
    ])!;
    // Denver 12:00 to 12:30, then Page from 12:30 Denver, 11:30 Page.
    expect(startOf(next, 'den')).toBe('2027-06-01T12:00');
    expect(startOf(next, 'page')).toBe('2027-06-01T11:30');
  });
});

describe('a drop onto part of what is being dragged', () => {
  const DAY = '2027-06-01';
  const flight = transit({
    _id: 'flight',
    scenarioId: 'ideal',
    departsAt: `${DAY}T08:00`,
    arrivesAt: `${DAY}T09:00`,
  });
  const hike = activity({ _id: 'hike', scenarioId: 'ideal', startAt: `${DAY}T10:00` });
  const swim = activity({ _id: 'swim', scenarioId: 'nested', startAt: `${DAY}T11:00` });
  const breakfast = activity({ _id: 'breakfast', startAt: `${DAY}T06:00`, durationMinutes: 30 });
  const dinner = activity({ _id: 'dinner', startAt: `${DAY}T18:00`, durationMinutes: 60 });
  const scenario = (_id: string) => ({
    _id,
    legId: 'legA',
    tone: 'ideal' as const,
    label: _id,
    icon: 'sunny',
    images: [],
  });
  const nestedRows: DayRow[] = [activityRow(swim)];
  const idealRows: DayRow[] = [
    transitRow(flight, 'depart', `${DAY}T08:00`),
    transitRow(flight, 'arrive', `${DAY}T09:00`),
    activityRow(hike),
    boxRow(`${DAY}T11:00`, [track({ scenario: scenario('nested'), notes: [], rows: nestedRows })]),
  ];
  const tracks: ScenarioTrack[] = [
    track({ scenario: scenario('ideal'), notes: [], rows: idealRows }),
    // an alternative with nothing in it yet: only its drop zone shows
    track({ scenario: scenario('empty'), notes: [], rows: [], active: false }),
  ];
  const metaOf = (rows: DayRow[], scenarioId: string | null, day = DAY) =>
    buildDragMeta(rows, scenarioId, `${day}T00:00`, 'legA', NO_ZONES);
  const top = metaOf(
    [activityRow(breakfast), boxRow(`${DAY}T08:00`, tracks), activityRow(dinner)],
    null,
  );
  const [breakfastRow, section, dinnerRow] = top;
  const ideal = metaOf(idealRows, 'ideal');
  const [depart, arrive, hikeRow, nestedSection] = ideal;
  const [swimRow] = metaOf(nestedRows, 'nested');
  const emptyZone: DragMeta = { ...dinnerRow, scenarioId: 'empty', source: null, shows: undefined };
  const data: TripData = {
    trip: { _id: 'trip', name: 'Trip', travelers: [], images: [] },
    legs: [],
    stays: [],
    transits: [flight],
    activities: [breakfast, hike, swim, dinner],
    scenarios: [],
    notes: [],
    bookings: [],
    travelModeOverrides: [],
    dayTitles: [],
    routes: [],
  };
  const times = (next: TripData) => [
    ...next.activities.map((a) => `${a._id} ${a.startAt}`),
    ...next.transits.map((t) => `${t._id} ${t.departsAt}`),
  ];
  const inside: [string, DragMeta][] = [
    ['its own departure', depart],
    ['its own arrival', arrive],
    ['its own activity', hikeRow],
    ['a section nested in it', nestedSection],
    ["a nested section's row", swimRow],
    ["an empty alternative's drop zone", emptyZone],
  ];

  it.each(inside)('does nothing when a section lands on %s', (_name, over) => {
    expect(applySingleRowDragEnd(data, section, over, DAY, `${DAY}::ideal`)).toBeNull();
  });

  it('does nothing when a flight lands on its own arrival', () => {
    expect(applySingleRowDragEnd(data, depart, arrive, DAY, DAY)).toBeNull();
  });

  const selected = (meta: DragMeta, containerId = DAY) => ({
    containerId,
    members: rowMembersOf(meta),
    isScenarioGroup: meta.source?.kind === 'scenario-group',
  });

  it.each([
    ['a row inside a selected section', [section, dinnerRow], arrive],
    ['another selected row', [section, dinnerRow], dinnerRow],
    ["a selected flight's arrival", [depart, dinnerRow], arrive],
    ['a selected activity', [breakfastRow, dinnerRow], dinnerRow],
  ])('moves nothing when a multi-selection lands on %s', (_name, rows, over) => {
    const next = applyGroupDragEnd(
      data,
      rows[0],
      over,
      DAY,
      DAY,
      rows.map((r) => selected(r)),
    );
    expect(next).toBeNull();
  });

  it('still moves a section or a selection dropped on anything outside it', () => {
    const moved = applySingleRowDragEnd(data, section, breakfastRow, DAY, DAY)!;
    expect(times(moved)).not.toEqual(times(data));
    const group = applyGroupDragEnd(data, section, breakfastRow, DAY, DAY, [
      selected(section),
      selected(dinnerRow),
    ])!;
    expect(times(group)).not.toEqual(times(data));
    // a row dragged out of the section is not part of itself
    const out = applySingleRowDragEnd(data, hikeRow, dinnerRow, `${DAY}::ideal`, DAY)!;
    expect(out.activities.find((a) => a._id === 'hike')?.scenarioId).toBeNull();
  });

  it('lets a nested section move onto the section around it', () => {
    expect(
      applySingleRowDragEnd(data, nestedSection, section, `${DAY}::ideal`, DAY),
    ).not.toBeNull();
  });

  it('counts a stay’s own row only on the day it is dragged from, as it shows every day', () => {
    const stay: DragMeta = {
      ...breakfastRow,
      source: { kind: 'stay', id: 'inn' },
      shows: { activityIds: [], transitIds: [], stayIds: ['inn'] },
    };
    const sameDay: DragMeta = { ...stay, id: 'inn-morning', index: 5, source: null };
    const otherDay: DragMeta = { ...sameDay, containerDayStart: '2027-06-02T00:00' };
    expect(applySingleRowDragEnd(data, stay, sameDay, DAY, DAY)).toBeNull();
    expect(applySingleRowDragEnd(data, stay, otherDay, DAY, '2027-06-02')).not.toBeNull();
  });

  it('lets a section move onto the same plan’s rows on another day', () => {
    const later = activity({ _id: 'later', scenarioId: 'ideal', startAt: '2027-06-02T15:00' });
    const [laterRow] = metaOf([activityRow(later)], 'ideal', '2027-06-02');
    const next = applySingleRowDragEnd(data, section, laterRow, DAY, '2027-06-02::ideal');
    expect(next).not.toBeNull();
  });

  // With nothing above a section, its list gets a drop spot just above it.
  it('treats the drop spot just above a section as part of that section only', () => {
    const [spacer, own] = metaOf([boxRow(`${DAY}T10:00`, tracks), activityRow(dinner)], null);
    expect(applySingleRowDragEnd(data, own, spacer, DAY, DAY)).toBeNull();
    expect(
      applyGroupDragEnd(data, own, spacer, DAY, DAY, [selected(own), selected(dinnerRow)]),
    ).toBeNull();
    // so is moving a nested section out above the section around it
    expect(applySingleRowDragEnd(data, nestedSection, spacer, `${DAY}::ideal`, DAY)).not.toBeNull();
    // dragging an entry out of the section to above it is a real move
    expect(applySingleRowDragEnd(data, hikeRow, spacer, `${DAY}::ideal`, DAY)).not.toBeNull();
    expect(applySingleRowDragEnd(data, dinnerRow, spacer, DAY, DAY)).not.toBeNull();
  });
});
