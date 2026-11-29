// Drag-and-drop reordering for the day list (see DayTimeline.tsx). Three
// kinds of row are drag sources, each with its own rule for what moves and
// what gets reassigned — Stay check-in/out stays a fixed anchor throughout,
// never a drag source itself, since it isn't an independently authored
// entity the way any of the three below are:
//   - An Activity (its own row) carries its own startAt/durationMinutes, so
//     dropping it onto a new position rewrites its startAt (anchored to
//     whatever now sits immediately before it — its durationMinutes is
//     untouched, since duration is independent of position under this
//     model) and its legId/scenarioId (matched to that same position), so a
//     drag across a leg-transition day or into a different scenario tab
//     never leaves a stale legId/scenarioId behind. See
//     applyActivityReorder.
//   - A Transit, dragged via its own Depart row's handle, moves as one
//     compound unit (Depart boundary, every route stage, Arrive boundary)
//     together, since everything but departsAt is derived from it (routed:
//     recomputed fresh by buildTripView's own route walk; unrouted: shifted
//     by the same delta as departsAt, to preserve its own authored
//     arrivesAt's duration) — legId/scenarioId reassign the same way an
//     Activity's do. See applyTransitReorder.
//   - A scenario-group bundle, dragged via the scenario-tabs row's own
//     handle, moves every Activity/Transit under its whole subtree together
//     as one rigid block, each member keeping its own relative offset and
//     its own scenarioId (which branch it's in) — only legId reassigns,
//     since scenarioId encodes which branch a member belongs to, not where
//     the group as a whole sits in the day. See applyBlockReorder.

import {
  activityDurationMinutes,
  activityNodeKey,
  activitySortKey,
  activityStart,
  activityZone,
  dateOnly,
  departure,
  earliestTime,
  flattenStayBoundaries,
  minutesBetween,
  movedBy,
  onClockOf,
  orderInstant,
  portCallNodeKey,
  stageNodeKey,
  stayNodeKey,
  transitBoundaryKey,
  type TripClock,
  tripClock,
  type ZonedTime,
} from './tripModel';
import type { Activity, Day, DayRow, ScenarioTrack, Stay, Transit, TripData } from './types';

// An Activity's own fuzzy-timing label if it's fuzzy (no startAt), else
// null — what a real anchor/drag-meta entry names as "after this" so a drop
// lands after a fuzzy neighbor by adopting its label rather than taking
// over its sort-key surrogate instant as a genuine startAt.
function fuzzyTimeLabelOf(activity: Activity): string | null {
  return activity.startAt ? null : (activity.timeLabel ?? null);
}

// Names the specific Activity or Transit a DragMeta/RealAnchor entry refers
// to — an Activity's own id is unambiguous on its own, but a Transit's
// Depart boundary, every route stage, and its Arrive boundary all share one
// _id, so `kind` is what tells "insert after this Activity" apart from
// "insert after this Transit" wherever the two could otherwise collide.
type AnchorEntity = { kind: 'activity' | 'transit'; id: string };

// The Activity/Transit/Stay ids a scenario-group drag moves together —
// shared with TripSelectionsContextObject.ts's RowSelectionMembers (a
// multi-select can include a scenario-tabs row, whose own members are
// exactly this shape), so that file re-exports this type rather than
// redefining it. stayIds is near-always empty — most days have no
// scenario-scoped Stay at all — but a block move (applyBlockReorder) or a
// mixed multi-select drag still needs to know about one when a branch does
// carry one, so its own legId reassigns along with the rest of the group
// (see applyBlockReorder's own note on why its checkInAt/checkOutAt never
// do).
export interface ReorderMembers {
  activityIds: string[];
  transitIds: string[];
  stayIds: string[];
  // A section's plans, nested ones included: every row listed under them is part
  // of the section, an empty plan's drop zone too.
  scenarioIds?: string[];
}

// What a DragMeta row actually is as a drag source, replacing four mutually-
// exclusive optional fields (activityId/transitId/stayId/scenarioGroup) with
// one tagged union — a row is drag-sourced by exactly one entity kind (or
// none at all: `null` on DragMeta.source for a row that's a drop target
// only). See DragMeta.source's own note for exactly which rows that is.
export type DragSource =
  | { kind: 'activity'; id: string }
  | { kind: 'transit'; id: string }
  | { kind: 'stay'; id: string }
  | { kind: 'scenario-group'; members: ReorderMembers };

// The ReorderMembers a row's own drag bundle contains — a lone id wrapped up
// to the same shape a scenario-group's own multi-entity bundle already is,
// so DayTimeline.tsx's multi-select wiring (which needs "what does dragging
// this row move" regardless of row kind) doesn't have to re-derive it
// ad hoc from whichever of the four old fields happened to be set.
export function rowMembersOf(meta: DragMeta): ReorderMembers {
  if (!meta.source) return { activityIds: [], transitIds: [], stayIds: [] };
  switch (meta.source.kind) {
    case 'scenario-group':
      return meta.source.members;
    case 'activity':
      return { activityIds: [meta.source.id], transitIds: [], stayIds: [] };
    case 'transit':
      return { activityIds: [], transitIds: [meta.source.id], stayIds: [] };
    case 'stay':
      return { activityIds: [], transitIds: [], stayIds: [meta.source.id] };
  }
}

type ActivityTiming = Pick<
  Activity,
  | '_id'
  | 'startAt'
  | 'timeLabel'
  | 'place'
  | 'durationMinutes'
  | 'mealType'
  | 'diningFormat'
  | 'options'
>;

// An anchor row's own end-of-event moment — what a dropped Activity lands
// on immediately after. An Activity with a real duration (explicit, or a
// meal's mealType/diningFormat estimate — activityDurationMinutes) falls
// strictly after that activity's own row sort key (startAt); one
// with no real duration to lend reports the same instant as its own sort
// key, same as a Stay/Transit boundary or stage always does (those are
// inherently instantaneous). Landing a dropped Activity exactly on that
// shared instant is fine — see DragMeta's own note below for how the
// resulting tie actually gets resolved in the dragged Activity's favor,
// without needing to nudge the anchor's own timestamp at all.
function activityAnchorEndAt(activity: ActivityTiming, dayStart: string, clock: TripClock): string {
  if (!activity.startAt) return activitySortKey(activity, dayStart);
  return activityEndAt(activityStart(activity), activity, clock);
}

// One entry per row DayTimeline actually renders (Stay/Transit boundary or
// stage, an Activity, or a scenario-tabs row) — every row that either
// catches a drop or can itself be dragged. A `scenario-tabs` row is never a
// valid drop *target*: it's a whole nested sub-timeline, not a single point
// in time, so the nearest real row above or below is still what catches a
// drop there. It IS a drag *source*, though — its own DragMeta entry's
// `source` field (below) is a `scenario-group` naming every Activity/
// Transit under its whole subtree, moved together as one block by
// applyBlockReorder.
//
// A dropped Activity landing exactly on its anchor's own instant (a
// Stay/Transit boundary/stage, or another Activity with no lendable
// duration) needs the timeline's stable sort (timeline.ts's buildTimeline)
// to break that tie in the dropped Activity's favor, not leave it looking
// like nothing happened. The timeline's own tie-break is array order — the
// day's pre-sort items are built stays-then-transits-then-activities, so a
// tie against a Stay/Transit boundary already resolves correctly for free
// (that group always sorts first). A tie against another Activity doesn't,
// though, since applyActivityReorder (below) never used to change *where*
// the dragged entry sits in TripData.activities, only its own startAt —
// `anchorEntityId` is what fixes that at the root: when set, it names
// the specific Activity the dropped one should be moved to sit immediately
// after in the array, so an exact-timestamp tie against that same Activity
// resolves the same way group order already does for Stay/Transit.
//
// `kind` distinguishes the one drop position that isn't a simple "insert
// after this row": a Stay's Check-out row. Check-out/Check-in always
// render first/last in the day regardless of their own clock time
// (tripModel.ts's splitOutStayBoundaries), so their own checkOutAt/
// checkInAt isn't a meaningful "what comes right before/after this"
// anchor the way a real Activity/Transit's is —
//   - Check-in ("make this the last thing today") still uses `kind:
//     'after'`, just anchored to the day's own real last Activity/Transit
//     instead of checkInAt.
//   - Check-out ("make this the first thing today") is `kind: 'day-start'`:
//     `endAt` here is the *exact* startAt to hand the dropped Activity
//     (whatever the day's previously-first real Activity used to start
//     at), and `cascadeActivityIds` lists that Activity and every one
//     chronologically after it (in this same container) — each shifted
//     later by the dropped Activity's own duration so nothing collides
//     with the time it just took over. Transit/Stay entities are never
//     part of that cascade; they're fixed anchors, same as everywhere else
//     in this file.
//
// `cascadeActivityIds` is populated the same way for an ordinary `kind:
// 'after'` drop too — every real (non-Transit/Stay) Activity chronologically
// after this anchor position — but applyActivityReorder walks it with a
// different rule there: a mid-day drop only just created one collision (the
// dropped Activity now occupies time the next Activity used to start
// during), so only that immediate overlap needs resolving, pushed later
// exactly enough to clear it; the moment a downstream Activity's own
// startAt already lands at or after that point, the walk stops — nothing
// genuinely later needs to move, unlike a day-start drop's blanket shift of
// everything by the same fixed amount.
// dnd-kit's own `over` only ever names the row a drag is currently
// hovering, never "above" or "below" it — so a DragMeta by itself is
// ambiguous between the two. `index` (this row's position among every
// DragMeta in the same container, matching render order) is what
// DaysView.tsx's handleDragEnd compares against the dragged row's own
// index to tell them apart: dragging downward (dropped row's index below
// where the dragged Activity started) keeps the plain "insert after this
// row" fields above; dragging upward instead needs `before` —
// the equivalent placement anchored to whatever real row precedes this one
// instead, with the cascade chain starting at this row itself (inclusive)
// rather than after it. Only populated for a real anchor (Transit
// boundary/stage, or an Activity) — Check-out/Check-in already have no
// meaningful "before" distinct from their own `kind`-driven placement (nothing
// legitimately goes before Check-out; "before Check-in" is just "after the
// day's real last item," which Check-in's own fields already are), so it's
// left undefined and DaysView.tsx's direction check falls back to the plain
// fields in that case.
export interface DragMeta {
  id: string;
  index: number;
  // null only for a Stay row with no real anchor to take a time from — a
  // 'Staying' row (always, see stayEventKey), or Check-out/Check-in on a day
  // with no other real top-level content (`first`/`lastAnchor` below both
  // null). applyActivityReorder's resolveDropTiming treats null as "leave
  // the dragged Activity's own time alone" rather than forcing it to this
  // container's literal midnight, which — with nothing else here to make
  // room for or take a slot from — would just be a meaningless, un-asked-for
  // time change.
  endAt: string | null;
  // The clock `endAt` reads on: the anchor's zone, null when it has none (then
  // it reads on the trip's clock, as the day list does). A drop converts endAt
  // onto the dragged entity's own clock (dropEndOn), so it lands right after
  // the anchor in real time.
  endZone: string | null;
  // The container's own day-start (`${date}T00:00`) — always populated,
  // regardless of endAt — so DaysView.tsx's handleDragEnd can resolve which
  // calendar day a drop landed on (needed for resolveDropTiming's own
  // fallback and the cascade shift below) without parsing it out of endAt,
  // which a Stay-row anchor may not have at all.
  containerDayStart: string;
  legId: string;
  scenarioId: string | null;
  // What this row is as a drag source — null for a row that's a drop target
  // only, never something a drag can start from: a Transit's Arrive
  // boundary or a transit-stage row (only Depart carries the Transit's own
  // 'transit' source, since it's the compound unit's single handle), a
  // Stay's Check-out/Staying rows (only Check-in carries a 'stay' source —
  // see applyStayReorder's own note on why), the synthetic
  // beforeScenarioSplitDragId spacer row, and the empty-container/empty-day
  // placeholder metas (EmptyDropZone) — none of these are independently
  // authored entities with a position of their own to drag away from.
  source: DragSource | null;
  // The entries this row shows, whether or not it can be dragged itself (an
  // Arrive, a route stage); none for a drop placeholder.
  shows?: ReorderMembers;
  // Set on the drop spot just above a section with nothing before it: that
  // section's plans. It is part of the section when they are all moving.
  beforeSection?: string[];
  anchorEntityId: AnchorEntity | null;
  // Set only when this row's own `endAt` is a fuzzy Activity's sort-key
  // surrogate (activityAnchorEndAt's no-startAt branch), never a real
  // timestamp — e.g. an "Afternoon" Activity with no startAt of its own.
  // applyActivityReorder reads this to keep a drop landing on/after this row
  // fuzzy too (adopting this same label, startAt left null) rather than
  // taking over the surrogate instant as a genuine clock time: two same-label
  // fuzzy Activities already sort alphabetically against each other
  // (timeline.ts's fuzzy tie-break), so staying fuzzy is what
  // actually lands the drop "after" this row the way the label implies.
  // null for every other row kind (Transit boundaries/stages are never
  // fuzzy; a real-timed Activity carries its own startAt already).
  anchorTimeLabel: string | null;
  // 'front-takeover' only ever arrives here via the `{ ...overMeta,
  // ...overMeta.before }` spread in DaysView.tsx's handleDragEnd — a plain
  // DragMeta built by buildDragMeta is always 'after' or 'day-start'.
  kind: 'after' | 'day-start' | 'front-takeover';
  cascadeActivityIds?: string[];
  before?: {
    endAt: string;
    endZone: string | null;
    legId: string;
    anchorEntityId: AnchorEntity | null;
    anchorTimeLabel: string | null;
    cascadeActivityIds: string[];
    // 'front-takeover' marks the one `before` case with no real preceding
    // anchor at all (see beforeFieldsAt) — applyActivityReorder only honors
    // its forced endAt/cascade when the dragged Activity actually has a
    // real duration to occupy that slot with; a duration-less drag already
    // sorts correctly on its own current startAt (nothing to displace), so
    // forcing a time match there would just be a gratuitous, unrequested
    // time change. 'after' behaves exactly like the plain (non-`before`)
    // case elsewhere in this file.
    kind: 'after' | 'front-takeover';
  };
}

interface RealAnchor {
  endAt: string;
  zone: string | null; // the clock endAt and activityStartAt read on
  legId: string;
  entityId: AnchorEntity | null;
  activityStartAt: string | null;
  // This anchor's own timeLabel when it's a fuzzy (no-startAt) Activity —
  // null for a Transit boundary/stage or a real-timed Activity, neither of
  // which is ever fuzzy. See DragMeta.anchorTimeLabel's own note on why this
  // matters at drop time.
  timeLabel: string | null;
}

// The container's own real (non-Stay-boundary) rows, in day.rows'
// true chronological order — what Check-out/Check-in's own drop targets
// (above) resolve against, since they're excluded from this list even
// though they're physically first/last in `flattened`.
function buildRealAnchors(flattened: DayRow[], dayStart: string, clock: TripClock): RealAnchor[] {
  const anchors: RealAnchor[] = [];
  for (const row of flattened) {
    if (row.type === 'transit' || row.type === 'port') {
      anchors.push({
        endAt: row.key,
        zone: row.event.zone,
        ...(row.type === 'port'
          ? { legId: row.stay.legId, entityId: null }
          : {
              legId: row.transit.legId,
              entityId: { kind: 'transit' as const, id: row.transit._id },
            }),
        activityStartAt: null,
        timeLabel: null,
      });
    } else if (row.type === 'activity') {
      const { activity } = row;
      anchors.push({
        endAt: activityAnchorEndAt(activity, dayStart, clock),
        zone: row.event.zone,
        legId: activity.legId,
        entityId: { kind: 'activity', id: activity._id },
        activityStartAt: activity.startAt,
        timeLabel: fuzzyTimeLabelOf(activity),
      });
    }
  }
  return anchors;
}

// Every Activity/Transit/Stay id under a scenario-tabs node (all of its tracks,
// from each track's own `members`), and every plan id in it, nested ones
// included.
function collectScenarioGroupMembers(tracks: ScenarioTrack[]): ReorderMembers {
  const activityIds = new Set<string>();
  const transitIds = new Set<string>();
  const stayIds = new Set<string>();
  for (const { members } of tracks) {
    for (const id of members.activityIds) activityIds.add(id);
    for (const id of members.transitIds) transitIds.add(id);
    for (const id of members.stayIds) stayIds.add(id);
  }
  return {
    activityIds: [...activityIds],
    transitIds: [...transitIds],
    stayIds: [...stayIds],
    scenarioIds: scenarioIdsOf(tracks),
  };
}

function scenarioIdsOf(tracks: ScenarioTrack[]): string[] {
  return tracks.flatMap((track) => [
    track.scenario._id,
    ...track.rows.flatMap((row) => (row.type === 'box' ? scenarioIdsOf(row.tracks) : [])),
  ]);
}

// A row's drag/render id — the ONE place it is decided, used by both this
// file's buildDragMeta and DayTimeline.tsx's node-building walk, so a rendered
// row and its DragMeta can never disagree. Every DayTimeline instance shares
// one DndContext (DaysView.tsx), so an id must be unique across the whole day
// list: a multi-night Stay row is keyed by date (it renders on every night), a
// route stage by its Transit and stage number, and a scenario box by its group
// and date. (No bare list index: it collides across days.)
export function dragIdOf(row: DayRow, date: string): string {
  switch (row.type) {
    case 'stay':
      return stayNodeKey(row.stay._id, date);
    case 'activity':
      return activityNodeKey(row.activity._id);
    case 'transit':
      return row.phase === 'stage'
        ? stageNodeKey(row.transit._id, row.stageIndex)
        : transitBoundaryKey(row.transit._id, row.phase);
    case 'port':
      return portCallNodeKey(row.stay._id, row.phase, row.key);
    case 'box':
      return `box-${row.tracks[0]?.groupKey ?? 'empty'}-${dateOnly(date)}`;
  }
}

// The one droppable row a container needs when NOTHING real precedes its
// own scenario-tabs split — see buildDragMeta's own note below on when this
// gets emitted. Exported so DayTimeline.tsx's node-building walk can render
// a row sharing this exact id, the same contract dragIdOf already keeps between
// the two files.
export function beforeScenarioSplitDragId(boxDragId: string): string {
  return `before-${boxDragId}`;
}

// The entries a row shows: its own, or all of a section's.
function rowShownMembers(row: DayRow): ReorderMembers {
  if (row.type === 'box') return collectScenarioGroupMembers(row.tracks);
  return {
    activityIds: row.type === 'activity' ? [row.activity._id] : [],
    transitIds: row.type === 'transit' ? [row.transit._id] : [],
    stayIds: row.type === 'stay' ? [row.stay._id] : [],
  };
}

// A container's drag metadata, from the rows it shows: the one place the timeline and
// "Move this day" (daySelection.ts) build it, so moving a day always takes what
// clicking each row's handle would select.
export function containerDragMeta(
  day: Pick<Day, 'date' | 'leg' | 'clock'>,
  rows: DayRow[],
  scenarioId: string | null,
): DragMeta[] {
  return buildDragMeta(
    flattenStayBoundaries(rows),
    scenarioId,
    `${day.date}T00:00`,
    day.leg._id,
    day.clock,
  );
}

// `id` mirrors DayTimeline's own node-key scheme exactly (same source
// array, same index) so a rendered row and its DragMeta always share one id
// — that's what lets a dnd-kit sortable id resolve straight back to this.
export function buildDragMeta(
  flattened: DayRow[],
  scenarioId: string | null,
  dayStart: string,
  // The day's own legId — used below as the legId for the scenario box's
  // DragMeta entry (a whole sub-timeline, not a single row, so it has no
  // real anchor of its own to take a legId from).
  dayLegId: string,
  // The trip's clock (Day.clock): an Activity anchor's end is real minutes on it.
  clock: TripClock,
): DragMeta[] {
  const realAnchors = buildRealAnchors(flattened, dayStart, clock);
  const firstActivityIdx = realAnchors.findIndex((a) => a.entityId?.kind === 'activity');
  const lastAnchor = realAnchors[realAnchors.length - 1] ?? null;

  // Every real Activity chronologically after `fromIdx` in `realAnchors` —
  // shared by every `kind: 'after'` anchor below (and by Check-out's own
  // `kind: 'day-start'` cascade, which starts from firstActivityIdx
  // instead), so both cascade rules in applyActivityReorder start from the
  // same downstream list.
  const downstreamActivityIds = (fromIdx: number): string[] =>
    realAnchors
      .slice(fromIdx)
      .map((a) => (a.entityId?.kind === 'activity' ? a.entityId.id : null))
      .filter((activityId): activityId is string => activityId !== null);

  // Tracks this anchor's own position within `realAnchors` as `flattened` is
  // walked — incremented in lockstep with buildRealAnchors' own iteration
  // (one bump per transit-boundary/transit-stage, one per section Activity,
  // none for a Stay row, since Stays never get pushed into realAnchors).
  let realAnchorIdx = -1;

  // The `before*` fields for the real anchor sitting at `realAnchors[k]` —
  // whatever real anchor precedes it, plus a cascade chain that starts at
  // `k` itself (inclusive) rather than after it, since "insert before this
  // row" means this row is exactly what has to move out of the way. `k`
  // being the very first real anchor (nothing precedes it at all) falls
  // back to that row's own start instant — its own startAt for an Activity,
  // or its own instantaneous key for a Transit boundary/stage — so the
  // dropped Activity takes over the slot outright, the same way Check-out's
  // day-start `endAt` takes over the previously-first Activity's own
  // startAt rather than snapping to the container's literal midnight.
  const beforeFieldsAt = (k: number, ownLegId: string): Pick<DragMeta, 'before'> => {
    const preceding = k > 0 ? realAnchors[k - 1] : null;
    const own = realAnchors[k];
    return {
      before: {
        endAt: preceding?.endAt ?? own.activityStartAt ?? own.endAt,
        endZone: (preceding ?? own).zone,
        legId: preceding?.legId ?? ownLegId,
        anchorEntityId: preceding?.entityId ?? null,
        anchorTimeLabel: preceding ? preceding.timeLabel : own.timeLabel,
        cascadeActivityIds: downstreamActivityIds(k),
        kind: preceding ? 'after' : 'front-takeover',
      },
    };
  };

  return flattened
    .flatMap((item): Array<Omit<DragMeta, 'index' | 'containerDayStart'>> => {
      const id = dragIdOf(item, dateOnly(dayStart));
      const shows = rowShownMembers(item);
      if (item.type === 'stay') {
        // Keyed by date, not the per-day flatMap index `i` — a multi-night
        // Stay renders its own row on every night it covers (Check
        // in/Staying/Check out), all sharing one DndContext across the whole
        // day list (DaysView.tsx), so `i` alone collides across days: two
        // different nights can both land at local index 0. The date is the
        // one thing guaranteed unique per Stay row regardless of relation.
        if (item.relation === 'Check out') {
          const first = firstActivityIdx >= 0 ? realAnchors[firstActivityIdx] : null;
          return [
            {
              id,
              endAt: first?.activityStartAt ?? null,
              endZone: first?.zone ?? null,
              legId: first?.legId ?? item.stay.legId,
              scenarioId,
              shows,
              source: null, // Check-out is never a drag source — see applyStayReorder
              anchorEntityId: null,
              anchorTimeLabel: null,
              kind: 'day-start',
              cascadeActivityIds:
                firstActivityIdx >= 0 ? downstreamActivityIds(firstActivityIdx) : [],
            },
          ];
        }
        if (item.relation === 'Check in') {
          return [
            {
              id,
              endAt: lastAnchor?.endAt ?? null,
              endZone: lastAnchor?.zone ?? null,
              legId: lastAnchor?.legId ?? item.stay.legId,
              scenarioId,
              shows,
              // Check-in is the one row a Stay is draggable via (see
              // applyStayReorder) — dropping it onto a scenario tab's panel
              // (or back out to the top-level day) reassigns the whole Stay's
              // scenarioId, since a Stay's real checkInAt/checkOutAt are
              // authored booking facts, never something a drop position
              // should rewrite the way an Activity's startAt is.
              source: { kind: 'stay', id: item.stay._id },
              anchorEntityId: lastAnchor?.entityId ?? null,
              anchorTimeLabel: null,
              kind: 'after',
              cascadeActivityIds: [], // Check-in is always last — nothing follows it
            },
          ];
        }
        // A 'Staying' row's own key (item.key) is always dayStart itself
        // (stayEventKey) — synthetic, not a real event time — so, same as
        // Check-out/Check-in with nothing real to anchor to above, endAt is
        // null rather than that literal midnight.
        return [
          {
            id,
            endAt: null,
            endZone: null,
            legId: item.stay.legId,
            scenarioId,
            shows,
            source: null, // a 'Staying' row is never a drag source
            anchorEntityId: null,
            anchorTimeLabel: null,
            kind: 'after',
          },
        ];
      }
      if (item.type === 'transit' && item.phase !== 'stage') {
        realAnchorIdx += 1;
        return [
          {
            id,
            endAt: item.key,
            endZone: item.event.zone,
            legId: item.transit.legId,
            scenarioId,
            shows,
            // Only Depart carries a 'transit' source — the whole compound
            // unit (Depart boundary, every route stage, Arrive boundary)
            // travels together via that one handle, so Arrive/stages are
            // never independently draggable (see applyTransitReorder).
            source: item.phase === 'depart' ? { kind: 'transit', id: item.transit._id } : null,
            anchorEntityId: null,
            anchorTimeLabel: null, // a Transit boundary is never fuzzy
            kind: 'after',
            cascadeActivityIds: downstreamActivityIds(realAnchorIdx + 1),
            ...beforeFieldsAt(realAnchorIdx, item.transit.legId),
          },
        ];
      }
      // A route stage, or a ship call (its times are the cruise line's): a drop
      // target at its own time, never dragged on its own, never fuzzy.
      if (item.type === 'transit' || item.type === 'port') {
        realAnchorIdx += 1;
        const legId = item.type === 'port' ? item.stay.legId : item.transit.legId;
        return [
          {
            id,
            endAt: item.key,
            endZone: item.event.zone,
            legId,
            scenarioId,
            shows,
            source: null,
            anchorEntityId: null,
            anchorTimeLabel: null,
            kind: 'after',
            cascadeActivityIds: downstreamActivityIds(realAnchorIdx + 1),
            ...beforeFieldsAt(realAnchorIdx, legId),
          },
        ];
      }
      if (item.type === 'activity') {
        const { activity } = item;
        realAnchorIdx += 1;
        return [
          {
            id,
            endAt: activityAnchorEndAt(activity, dayStart, clock),
            endZone: item.event.zone,
            legId: activity.legId,
            scenarioId,
            shows,
            source: { kind: 'activity', id: activity._id },
            anchorEntityId: { kind: 'activity', id: activity._id },
            anchorTimeLabel: fuzzyTimeLabelOf(activity),
            kind: 'after',
            cascadeActivityIds: downstreamActivityIds(realAnchorIdx + 1),
            ...beforeFieldsAt(realAnchorIdx, activity.legId),
          },
        ];
      }
      // scenario box — its own drag source (the whole bundle, every branch),
      // never a drop target: see DayTimeline.tsx's droppable: false wiring
      // (Task 7). `before` is intentionally omitted — only relevant for a row
      // that can be dropped onto, which this never is.
      //
      // The id is namespaced by calendar day AND scenarioId, not just `i` —
      // mirrors the Stay-row id fix above exactly, and for the same reason:
      // every DayTimeline instance shares one DndContext (DaysView.tsx), so
      // `i` alone (this scenario-tabs item's own local index within one
      // day's flattened array) collides across different days that both
      // happen to render their first scenario-tabs group at local index 0 —
      // and the date alone isn't enough either, since a nested scenario-tabs
      // group (Task 5's own `walk` recursion) can share a calendar day with
      // its own parent's top-level group.
      // Shared by both entries below — a scenario-tabs row's own drag-source
      // fields, and (when nothing real precedes it) its beforeScenarioSplit
      // spacer's drop-target fields, agree on everything but `id` and which
      // one extra field (source vs. cascadeActivityIds) applies — the spacer
      // is a drop target only (source: null), never a drag source itself.
      const sharedFields = {
        endAt: item.key,
        endZone: item.zone,
        legId: dayLegId,
        scenarioId,
        anchorEntityId: null,
        anchorTimeLabel: null, // item.key is always a real instant, never fuzzy
        kind: 'after' as const,
      };
      const scenarioEntry: Omit<DragMeta, 'index' | 'containerDayStart'> = {
        ...sharedFields,
        id,
        shows,
        source: {
          kind: 'scenario-group',
          members: shows,
        },
      };
      // A scenario-tabs row being droppable:false is normally harmless — the
      // nearest real row above still catches a drop meant to land right
      // before the split. But `realAnchorIdx` still sitting at -1 here means
      // NOTHING real (no Transit/Activity — a preceding Stay row doesn't
      // count either, since it never bumps realAnchorIdx) has been walked
      // yet in this same container: a branch whose own content is entirely
      // one nested scenario-tabs split (e.g. "Talkeetna" containing nothing
      // but its own "Flight goes"/"Grounded" split) has no real row to fall
      // back to at all, leaving this container with zero droppable rows —
      // nothing to drop an Activity/Transit onto to land inside it, ahead of
      // the split. This synthetic entry (beforeScenarioSplitDragId) is the
      // one droppable anchor that case needs, sharing the split's own
      // opening instant (item.key) as its endAt so a drop lands right at the
      // top of this container. DayTimeline.tsx's own node-building walk
      // mirrors this exact condition to render a matching row.
      if (realAnchorIdx === -1) {
        return [
          {
            ...sharedFields,
            id: beforeScenarioSplitDragId(id),
            beforeSection: shows.scenarioIds,
            source: null,
            cascadeActivityIds: downstreamActivityIds(realAnchorIdx + 1),
          },
          scenarioEntry,
        ];
      }
      return [scenarioEntry];
    })
    .map((meta, index) => ({ ...meta, containerDayStart: dayStart, index }));
}

// The recalc rule: an Activity dropped after some preceding row starts right
// when that row ends (precedingEndAt) — or, for a `kind: 'day-start'` drop,
// takes over that exact startAt outright. A null precedingEndAt (see
// DragMeta.endAt's own note) means the drop position had no real anchor to
// take a time from at all — nothing here to make room for or take a slot
// from.
//
// What happens then depends on whether the drop actually crosses onto a
// different calendar day (`crossesDay`, derived by applyActivityReorder
// from the Activity's own current date vs. the destination day, not passed
// down from the container-crossing checks elsewhere in this file — a drop
// that stays within the same container can never cross days, so this stays
// accurate regardless of container). Staying on the same day: the dragged
// Activity just keeps its own current startAt (ownStartAt) instead of being
// forced to some arbitrary time — this is the pre-existing "no real anchor,
// nothing to do" case (dropping onto a mid-stay "Staying" row, or an empty
// same-day scenario's own drop zone). Crossing onto a different day, though,
// has to relocate the Activity onto that day even with no real anchor to
// take over (an entirely empty destination day is exactly this case) — a
// real ownStartAt gets re-based onto the destination's own date, keeping its
// original time-of-day rather than resetting it to midnight; only an
// Activity with no startAt of its own either (a fuzzy timeLabel/date-only
// one) has no time-of-day to carry over, so it falls all the way back to the
// container's own day start, same as it already did for a same-day drop.
// durationMinutes is never touched here: it's independent of position under
// this model, so it survives a drag completely unchanged.
export function resolveDropTiming(
  precedingEndAt: string | null,
  dayStart: string,
  ownStartAt: string | null,
  crossesDay = false,
): { startAt: string } {
  if (precedingEndAt) return { startAt: precedingEndAt };
  if (!crossesDay) return { startAt: ownStartAt ?? dayStart };
  const startAt = ownStartAt ? `${dateOnly(dayStart)}T${ownStartAt.slice(11)}` : dayStart;
  return { startAt };
}

// A drop's anchor time on the clock of the entity it moves (`zone`, else the
// trip's), so it lands right after the anchor in real time; null with no anchor.
function dropEndOn(meta: DragMeta, zone: string | null | undefined, clock: TripClock) {
  return meta.endAt === null
    ? null
    : onClockOf({ at: meta.endAt, zone: meta.endZone }, zone, clock);
}

// An Activity's own end-of-event moment starting from a given start — same
// duration math as activityAnchorEndAt, just without that function's
// day-start fallback, since every caller here already has a real start in
// hand. Its length is real minutes on the start's clock (movedBy).
function activityEndAt(
  start: ZonedTime,
  activity: Pick<Activity, '_id' | 'durationMinutes' | 'mealType' | 'diningFormat' | 'options'>,
  clock: TripClock,
): string {
  const minutes = activityDurationMinutes(activity);
  return minutes == null ? start.at : movedBy(start, minutes, clock);
}

// Pushes `cascadeActivityIds` later to clear the space a drop just took
// over — the two `kind`s DragMeta can carry (see its own note above) need
// different shift policies, both applied here rather than as separate
// functions:
//   - `minimal` (an ordinary `kind: 'after'` drop): walks the chain in real
//     chronological order, pushing each one later only as far as
//     `requiredStart` — wherever the previous entry in the chain (starting
//     from the just-dropped Activity's own end) now lands — and stopping the
//     instant one already starts at or after that point, since everything
//     genuinely later than that already has room and was never part of the
//     collision the drop just created.
//   - `uniform` (a `kind: 'day-start'` Check-out drop): every named Activity
//     shifts later by the same fixed `shiftMinutes` (the dropped Activity's
//     own duration) unconditionally, since Check-out taking over the day's
//     first slot pushes the entire rest of the day back by exactly that much
//     — there's no "already has room" case to stop early at.
// A fuzzy (no-startAt) Activity has nothing to shift against/from, so it's
// skipped in either policy without breaking the walk. Both work in real time,
// each Activity on its own clock: `minimal`'s "already has room" compares
// instants, and `uniform` moves by real minutes.
function cascadeShift(
  activities: Activity[],
  cascadeActivityIds: string[],
  policy: { kind: 'minimal'; startAfter: ZonedTime } | { kind: 'uniform'; shiftMinutes: number },
  clock: TripClock,
): Activity[] {
  const byId = new Map(activities.map((a) => [a._id, a]));
  const shifted = new Map<string, Activity>();
  if (policy.kind === 'uniform') {
    for (const id of cascadeActivityIds) {
      const a = byId.get(id);
      if (a?.startAt) {
        shifted.set(id, { ...a, startAt: movedBy(activityStart(a), policy.shiftMinutes, clock) });
      }
    }
  } else {
    let required = policy.startAfter;
    for (const id of cascadeActivityIds) {
      const a = byId.get(id);
      if (!a?.startAt) continue;
      if (orderInstant(activityStart(a), clock) >= orderInstant(required, clock)) break;
      const moved = { ...a, startAt: onClockOf(required, activityStart(a).zone, clock) };
      shifted.set(id, moved);
      required = { ...activityStart(moved), at: activityEndAt(activityStart(moved), a, clock) };
    }
  }
  return activities.map((a) => shifted.get(a._id) ?? a);
}

// Commits a drop: clones the dragged Activity, rewrites its startAt and
// legId/scenarioId to match `dropMeta`'s position, and clears the
// timeLabel/date fuzzy-timing fields now that a real startAt has taken
// over — mirrors EditContext.handleSave's own "replace by _id" shape so
// this plugs into the same setData commit path. A
// `kind: 'day-start'` drop additionally shifts every Activity named in
// `dropMeta.cascadeActivityIds` later by the dragged Activity's own
// duration (a nominal one minute if it has none), so the Activity that
// used to be first — and everything chronologically after it — moves out
// of the way of the time the dragged Activity just took over.
//
// The dragged Activity's own position in the returned activities array
// also moves — immediately after `dropMeta.anchorEntityId` when it names
// an Activity, or to the end otherwise. Array position is never read for anything
// but the timeline's own tie-break (see DragMeta's note above), so this is
// what makes an exact-timestamp tie against that anchor resolve correctly
// without rewriting either Activity's own timestamp to fake a gap.
export function applyActivityReorder(
  data: TripData,
  dropMeta: DragMeta,
  activityId: string,
  dayStart: string,
  // True specifically for a *same-day* container crossing (a scenario tab
  // <-> the top-level day, or between two scenario tabs on the same date) —
  // DaysView.tsx's handleDragEnd derives this from dnd-kit's own
  // `sortable.containerId` compared against each side's own calendar date,
  // NOT from a bare containerId mismatch. DragMeta's own `index` (and
  // therefore `before`/`movingUp`) is only ever meaningful within one
  // buildDragMeta call, so there's no reliable "genuinely earlier or later"
  // signal to act on once a drag crosses that boundary — only legId/
  // scenarioId (and, for tie-break purposes, array position) should change;
  // the dragged Activity's own time carries over untouched, same as the "no
  // real anchor" case elsewhere in this file. Without this, a same-day
  // cross-container drop still resolves to *some* row's plain DragMeta and
  // forces the dragged Activity onto that row's own instant regardless of
  // duration — this is what the reported Homer-Spit bug actually was.
  //
  // A drop that crosses onto a *different calendar day* must NOT set this:
  // the whole point of that drag is to relocate the Activity onto the new
  // date, and `dropMeta.endAt` (the destination day's own real anchor
  // timestamp, date included) is exactly what accomplishes that — the same
  // "before vs. after" ambiguity that justifies preserving time on a
  // same-day scenario crossing doesn't excuse silently leaving an Activity
  // on its old date when it was dropped onto a different one.
  preserveOwnTiming = false,
): TripData {
  const activity = data.activities.find((a) => a._id === activityId);
  if (!activity) return data;

  // A 'front-takeover' drop (beforeFieldsAt's no-preceding-anchor fallback)
  // only genuinely displaces anything when the dragged Activity has a real
  // duration to occupy the front slot with. A duration-less Activity has
  // nothing to lend, so its own current startAt already sorts correctly on
  // its own merits (see the day-start/checkin-flightseeing precedent this
  // deliberately leaves untouched) — forcing it to the anchor's own instant
  // here would just be an unrequested time change with no real slot taken
  // over, so the drop falls back to "no real anchor" behavior instead: keep
  // the dragged Activity's own time, and don't cascade-shift anyone out of
  // the way of a takeover that never happened.
  const isNoOpFrontTakeover =
    dropMeta.kind === 'front-takeover' && activityDurationMinutes(activity) == null;
  const skipTakeover = preserveOwnTiming || isNoOpFrontTakeover;
  const anchorTimeLabel = skipTakeover ? null : dropMeta.anchorTimeLabel;
  const clock = tripClock(data);
  const endAt = skipTakeover ? null : dropEndOn(dropMeta, activityZone(activity), clock);

  let rest = data.activities.filter((a) => a._id !== activityId);

  // Either the drop lands on/after a fuzzy (no-startAt) neighbor — stay
  // fuzzy too, adopting that same label, instead of taking over the
  // neighbor's sort-key surrogate instant as a genuine startAt (see
  // DragMeta.anchorTimeLabel's own note on why this is what actually lands
  // the drop "after" a fuzzy neighbor the way its label implies) — or the
  // Activity being dragged is itself already fuzzy and this drop has no
  // real instant to hand it either (preserveOwnTiming, a duration-less
  // front-takeover, or a genuine no-anchor target like a mid-Stay "Staying"
  // row). resolveDropTiming's own "keep ownStartAt" fallback is a no-op for
  // a real-timed Activity, but ownStartAt is null here — so without this
  // branch it would fall all the way through to `dayStart` and get stamped
  // with a false, precise midnight, exactly like taking over a real anchor
  // would. A fuzzy Activity's own timeLabel (guaranteed non-null whenever
  // startAt is, per the invariant buildTripView enforces) is what "its own
  // time" actually means in that case, so that's what gets kept.
  const fuzzyLabel =
    anchorTimeLabel ?? (activity.startAt == null && endAt == null ? activity.timeLabel : null);

  // Only `startAt`/`timeLabel`/`date` differ between the fuzzy and real-timed
  // cases below — legId/scenarioId always reassign to dropMeta's the same
  // way, so `updated` is built once after this branch rather than twice.
  let timing: Pick<Activity, 'startAt' | 'timeLabel' | 'date'>;

  if (fuzzyLabel) {
    // Only `date` moves, to stay on the destination day (same as
    // applyBlockReorder already does for an unrouted fuzzy block member),
    // since `date` rather than startAt is what activitiesByDate reads for a
    // fuzzy Activity's day. A fuzzy drop takes over no fixed instant, so
    // there's nothing for cascadeActivityIds to displace — deliberately
    // left unapplied.
    timing = { startAt: null, timeLabel: fuzzyLabel, date: dateOnly(dayStart) };
  } else {
    const cascadeActivityIds = skipTakeover ? undefined : dropMeta.cascadeActivityIds;

    // Derived straight from the Activity's own current date, not threaded
    // down from DaysView.tsx's own container-crossing checks — a drop that
    // never leaves its own container can never cross days, so this stays
    // correct regardless of *why* endAt/skipTakeover ended up the way they
    // did (an empty destination day, a duration-less front-takeover, ...).
    // See resolveDropTiming's own note on why this still has to relocate
    // the Activity even with no real anchor to land on.
    const crossesDay =
      activity.startAt != null && dateOnly(activity.startAt) !== dateOnly(dayStart);
    const resolved = resolveDropTiming(endAt, dayStart, activity.startAt, crossesDay);
    timing = { startAt: resolved.startAt, timeLabel: null, date: null };

    if (cascadeActivityIds?.length) {
      rest = cascadeShift(
        rest,
        cascadeActivityIds,
        dropMeta.kind === 'day-start'
          ? { kind: 'uniform', shiftMinutes: activityDurationMinutes(activity) ?? 1 }
          : {
              kind: 'minimal',
              startAfter: {
                at: activityEndAt(
                  { ...activityStart(activity), at: resolved.startAt },
                  activity,
                  clock,
                ),
                zone: activityZone(activity),
              },
            },
        clock,
      );
    }
  }

  const updated: Activity = {
    ...activity,
    ...timing,
    legId: dropMeta.legId,
    scenarioId: dropMeta.scenarioId,
  };

  const insertAt = reinsertAfterAnchor(rest, dropMeta.anchorEntityId, 'activity');

  return {
    ...data,
    activities: [...rest.slice(0, insertAt), updated, ...rest.slice(insertAt)],
  };
}

// A routed drive (routeId set) never carries its own arrivesAt —
// buildTripView's route walk recomputes it, and every stage time, fresh
// from departsAt on every render, so only departsAt needs to move for it.
// An unrouted Transit's arrivesAt is its own authored field, though —
// shifting departsAt alone would silently collapse or inflate its
// duration, so arrivesAt shifts by the same real delta, on its destination's
// clock, to preserve it exactly. Shared by applyTransitReorder (a lone Transit
// drag), applyBlockReorder (every Transit in a dragged scenario-group bundle) and
// applyMoveToDay (moveToDay.ts).
export function shiftedArrivesAt(transit: Transit, deltaMinutes: number, clock: TripClock) {
  return transit.routeId || !transit.arrivesAt
    ? transit.arrivesAt
    : movedBy({ at: transit.arrivesAt, zone: transit.to.timeZone ?? null }, deltaMinutes, clock);
}

// Repositions a dragged entity within its own array, immediately after
// dropMeta.anchorEntityId when it names another entity of the same `kind` —
// shared by applyActivityReorder (kind: 'activity') and applyTransitReorder
// (kind: 'transit'). See DragMeta's own note on why array position matters:
// it's what makes an exact-timestamp tie against that anchor resolve in the
// dragged entity's favor.
function reinsertAfterAnchor<T extends { _id: string }>(
  rest: T[],
  anchorEntityId: AnchorEntity | null,
  kind: AnchorEntity['kind'],
): number {
  if (anchorEntityId?.kind !== kind) return rest.length;
  const anchorIdx = rest.findIndex((item) => item._id === anchorEntityId.id);
  return anchorIdx === -1 ? rest.length : anchorIdx + 1;
}

// Moves a Transit — dragged via its own Depart row's handle — as one
// compound unit: the whole Transit (Depart boundary, every route stage,
// Arrive boundary) travels together, since stages/Arrive are always
// derived from this Transit's own departsAt (routed: via buildTripView's
// route walk; unrouted: from its own authored arrivesAt), never
// independently authored the way an Activity's own position is. Mirrors
// applyActivityReorder's timing rules exactly (resolveDropTiming,
// crossesDay re-basing, preserveOwnTiming for a same-day container
// crossing) but operates on data.transits and never cascades bystanders —
// see the design spec's "No new auto-cascade for v1".
export function applyTransitReorder(
  data: TripData,
  dropMeta: DragMeta,
  transitId: string,
  dayStart: string,
  preserveOwnTiming = false,
): TripData {
  const transit = data.transits.find((t) => t._id === transitId);
  if (!transit) return data;

  const clock = tripClock(data);
  const endAt = preserveOwnTiming ? null : dropEndOn(dropMeta, transit.from.timeZone, clock);
  const crossesDay = dateOnly(transit.departsAt) !== dateOnly(dayStart);
  const timing = resolveDropTiming(endAt, dayStart, transit.departsAt, crossesDay);
  const departs = departure(transit);
  const deltaMinutes = minutesBetween(departs, { ...departs, at: timing.startAt }, clock);

  const updated: Transit = {
    ...transit,
    departsAt: timing.startAt,
    arrivesAt: shiftedArrivesAt(transit, deltaMinutes, clock),
    legId: dropMeta.legId,
    scenarioId: dropMeta.scenarioId,
  };

  const rest = data.transits.filter((t) => t._id !== transitId);
  const insertAt = reinsertAfterAnchor(rest, dropMeta.anchorEntityId, 'transit');

  return {
    ...data,
    transits: [...rest.slice(0, insertAt), updated, ...rest.slice(insertAt)],
  };
}

// Dragging a Stay's Check-in row onto a scenario tab's panel (or back out to
// the top-level day) only ever reassigns which branch it belongs to — unlike
// applyActivityReorder/applyTransitReorder, its checkInAt/checkOutAt are real
// booking facts, not something a drop position should rewrite. legId is left
// untouched too: a Stay's leg is whichever leg the trip's own itinerary puts
// it in, not something a scenario-tab drop should reassign the way crossing
// into a different leg's day does for a plain Activity/Transit.
export function applyStayReorder(data: TripData, dropMeta: DragMeta, stayId: string): TripData {
  return {
    ...data,
    stays: data.stays.map((s): Stay =>
      s._id === stayId ? { ...s, scenarioId: dropMeta.scenarioId } : s,
    ),
  };
}

// Moves an entire scenario-group bundle (every Activity/Transit/Stay across
// every branch under one ScenarioTabsNode, gathered by
// collectScenarioGroupMembers above) as one rigid block: every member keeps
// its own relative offset from the rest of the block, and — by default —
// its own scenarioId (which branch it's in); only legId reassigns
// unconditionally, to the drop's destination leg. See the design spec's
// "Decisions" section for why scenarioId is deliberately left alone for a
// genuine scenario-group bundle drag, unlike a plain Activity drop.
//
// `scenarioReassignIds` is the one exception: applyGroupDragEnd's own mixed
// multi-select case can combine a genuine scenario-group bundle (whose
// members must keep their own branch identity, per the above) with one or
// more plain Activity/Transit/Stay rows the user hand-picked alongside it —
// those plain rows were never carrying a scenario-branch identity of their
// own, so an id named here instead gets dropMeta.scenarioId, exactly like a
// lone drag of that same row would (applyActivityReorder/applyTransitReorder
// both reassign scenarioId unconditionally). A flat id set is enough since
// each lookup below is already gated by the entity's own kind-specific
// membership check (activityIds/transitIds/stayIds). Left empty (the
// default) for a lone scenario-group drag, where every member is rigid —
// see applySingleRowDragEnd's own call.
//
// No cascade (see applyTransitReorder's own note on why). A Stay member's
// own legId reassigns the same way, but — unlike Activity/Transit — its
// checkInAt/checkOutAt are never shifted by deltaMinutes: same
// real-booking-fact reasoning as applyStayReorder's own note on why a drop
// position should never rewrite them. A Stay's own timing is also left out
// of anchorTime's computation below for the same reason: it never moves, so
// it should never be what the rest of the block's shift is measured against.
export function applyBlockReorder(
  data: TripData,
  dropMeta: DragMeta,
  members: ReorderMembers,
  dayStart: string,
  scenarioReassignIds: ReadonlySet<string> = new Set(),
): TripData {
  const activityIds = new Set(members.activityIds);
  const transitIds = new Set(members.transitIds);
  const stayIds = new Set(members.stayIds);

  // A block with zero Transits and every Activity fuzzy (no startAt) has no
  // real time to anchor a shift from — anchorTime falls back to null (a
  // correct timing no-op below) rather than early-returning `data`
  // unchanged, so legId still reassigns to every member below even in that
  // edge case (the plan's own "legId reassigns unconditionally" requirement).
  // The earliest member in real time, each on its own clock, and the block
  // moves by real minutes, so members on other clocks keep their real offsets.
  const clock = tripClock(data);
  const anchor = earliestTime(
    [
      ...data.activities.filter((a) => activityIds.has(a._id) && a.startAt).map(activityStart),
      ...data.transits.filter((t) => transitIds.has(t._id)).map(departure),
    ],
    clock,
  );
  const anchorTime = anchor?.at ?? null;
  const crossesDay = anchorTime !== null && dateOnly(anchorTime) !== dateOnly(dayStart);
  const timing = anchor
    ? resolveDropTiming(dropEndOn(dropMeta, anchor.zone, clock), dayStart, anchor.at, crossesDay)
    : null;
  const deltaMinutes =
    anchor && timing ? minutesBetween(anchor, { ...anchor, at: timing.startAt }, clock) : 0;
  const reassignedScenarioId = (id: string, currentScenarioId: string | null) =>
    scenarioReassignIds.has(id) ? dropMeta.scenarioId : currentScenarioId;

  return {
    ...data,
    // A fuzzy (date-only, no startAt) member has no real time for the delta
    // shift above to touch — but it still needs to land on the destination
    // day: `date` (not startAt) is what activitiesByDate's own day grouping
    // reads for a member in that state, so leaving it at the block's
    // original day here would silently strand that member behind on drag,
    // even though its own timeLabel/legId otherwise moved. Every member of
    // one day's scenario-group bundle is already on `dayStart`'s own date if
    // fuzzy (layoutDay only ever folds a day's own same-date
    // Activities into its tracks), so retargeting unconditionally to
    // dateOnly(dayStart) is always correct, not just on an actual
    // day-crossing drop.
    activities: data.activities.map((a) => {
      if (!activityIds.has(a._id)) return a;
      return {
        ...a,
        startAt: a.startAt ? movedBy(activityStart(a), deltaMinutes, clock) : a.startAt,
        date: a.startAt ? a.date : dateOnly(dayStart),
        legId: dropMeta.legId,
        scenarioId: reassignedScenarioId(a._id, a.scenarioId),
      };
    }),
    transits: data.transits.map((t) => {
      if (!transitIds.has(t._id)) return t;
      return {
        ...t,
        departsAt: movedBy(departure(t), deltaMinutes, clock),
        arrivesAt: shiftedArrivesAt(t, deltaMinutes, clock),
        legId: dropMeta.legId,
        scenarioId: reassignedScenarioId(t._id, t.scenarioId),
      };
    }),
    stays: data.stays.map((s) => {
      if (!stayIds.has(s._id)) return s;
      return {
        ...s,
        legId: dropMeta.legId,
        scenarioId: reassignedScenarioId(s._id, s.scenarioId),
      };
    }),
  };
}

// Moves an entire multi-selected group of Activities together, as one
// contiguous back-to-back block landing at dropMeta's position and keeping
// the group's own original relative chronological order — DaysView.tsx's
// handleDragEnd calls this instead of applyActivityReorder when the dragged
// row was part of a DayTimeline.tsx drag-handle multi-select made up
// entirely of plain Activity rows (a selection that also includes a Transit
// row or a scenario-group bundle instead moves via applyBlockReorder — see
// handleDragEnd's own note on why). The selection itself can span more than
// one rendered Timeline, including across different calendar days (a
// multi-day selection — see RowSelection in TripSelectionsContextObject.ts,
// which tracks each selected row's own origin container rather than
// confining a selection to one container), so unlike a single-Activity drop
// this can't take one shared preserveOwnTiming flag for the whole group:
// `shouldPreserveOwnTiming` is
// asked per Activity, since a member being relocated onto a different
// calendar day than it started on must take over the destination's own
// anchor timestamp (see applyActivityReorder's own note on why that flag
// only ever applies to a same-day container crossing), while a member
// whose origin was already on the same day as the drop — just a different
// scenario container — keeps its own time untouched, same as a lone
// same-day cross-container drop would.
//
// Implemented by chaining applyActivityReorder once per Activity in
// `orderedActivityIds` rather than re-deriving its timing/cascade rules
// independently: the first call lands exactly like an ordinary
// single-Activity drop at `dropMeta`. Each following call re-anchors
// dropMeta to sit immediately after whichever Activity the previous
// iteration just placed — same `endAt`-from-precedingEndAt contract every
// other drop already uses — so the whole group ends up back-to-back in the
// order it started in. `anchorEntityId` always advances to the
// just-placed Activity even when it has no real startAt to lend (a fuzzy
// timeLabel-only Activity): that keeps every later group member inserting
// after it in the activities array, not before it, without forcing a
// timing change nothing asked for. Already-placed group members are
// stripped from later cascadeActivityIds lists, since a group member is
// never "in the way" of itself the way a genuine bystander Activity is.
export function applyGroupActivityReorder(
  data: TripData,
  dropMeta: DragMeta,
  orderedActivityIds: string[],
  dayStart: string,
  shouldPreserveOwnTiming: (activityId: string) => boolean,
): TripData {
  const isGroupMember = new Set(orderedActivityIds);
  let result = data;
  let nextDropMeta = dropMeta;
  for (const activityId of orderedActivityIds) {
    result = applyActivityReorder(
      result,
      nextDropMeta,
      activityId,
      dayStart,
      shouldPreserveOwnTiming(activityId),
    );
    const placed = result.activities.find((a) => a._id === activityId);
    if (!placed) continue;
    nextDropMeta = {
      ...nextDropMeta,
      // Read on the clock as it stands with this member placed, as the next
      // member's drop (applyActivityReorder) reads it.
      ...(placed.startAt && {
        endAt: activityEndAt(activityStart(placed), placed, tripClock(result)),
        endZone: activityStart(placed).zone,
      }),
      anchorEntityId: { kind: 'activity', id: placed._id },
      // Carries the just-placed Activity's own fuzzy label forward (or null
      // once a real startAt has taken over), same as buildDragMeta computes
      // it for an ordinary section Activity — otherwise every later group
      // member would keep inheriting the very first drop position's own
      // anchorTimeLabel regardless of what actually got placed there.
      anchorTimeLabel: fuzzyTimeLabelOf(placed),
      kind: 'after',
      cascadeActivityIds: nextDropMeta.cascadeActivityIds?.filter((id) => !isGroupMember.has(id)),
    };
  }
  return result;
}

// A container's own leading date — DayTimeline.tsx builds a top-level day's
// containerId as exactly its date ("2027-06-26") and a scenario tab's as
// `${date}::${scenarioId}`, so splitting on '::' recovers the calendar date
// either way. Comparing dates (not raw containerId) is what tells a same-day
// scenario-boundary crossing (resolveDragEndPlacement's own
// `preserveOwnTiming` — the dragged Activity's own time should carry over
// untouched) apart from a genuine cross-day move (where landing on the new
// day's own anchor position, date included, is the entire point of the
// drag).
export function dayOfContainer(containerId: string | null): string | null {
  return containerId ? containerId.split('::')[0] : null;
}

// Whether a drop lands on part of what is being dragged: a row whose entries are
// all moving, any row listed under a moving section (its day's plans, empty ones
// too), or the drop spot just above that section. Such a drop names no new place,
// and reading it as one would shift what moves by its own length. A row holding
// more than what moves, like the section around a nested one, is outside it. A stay
// shows on each of its days, and the same plan can too, so those count only on the
// day being dragged from.
export function dropsOnItself(
  overMeta: DragMeta,
  activeMeta: DragMeta,
  // The multi-selection being moved, when the drag moves one.
  selectedRows: Array<{ containerId: string; members: ReorderMembers }> | null,
): boolean {
  const moving = selectedRows
    ? selectedRows.map((row) => ({ day: dayOfContainer(row.containerId), members: row.members }))
    : [{ day: dateOnly(activeMeta.containerDayStart), members: rowMembersOf(activeMeta) }];
  const overDay = dateOnly(overMeta.containerDayStart);
  const inSection = moving.some(({ day, members }) => {
    const plans = members.scenarioIds;
    if (day !== overDay || !plans) return false;
    return (
      (overMeta.scenarioId !== null && plans.includes(overMeta.scenarioId)) ||
      Boolean(overMeta.beforeSection?.every((id) => plans.includes(id)))
    );
  });
  if (inSection) return true;
  const { shows } = overMeta;
  if (!shows) return false;
  const isMoving = (kind: 'activityIds' | 'transitIds' | 'stayIds') => (id: string) =>
    moving.some(
      ({ day, members }) => members[kind].includes(id) && (kind !== 'stayIds' || day === overDay),
    );
  const count = shows.activityIds.length + shows.transitIds.length + shows.stayIds.length;
  return (
    count > 0 &&
    shows.activityIds.every(isMoving('activityIds')) &&
    shows.transitIds.every(isMoving('transitIds')) &&
    shows.stayIds.every(isMoving('stayIds'))
  );
}

// Resolves dnd-kit's raw active/over pair down to the two things every
// single-row (or block) drop actually needs: `dropMeta` (which DragMeta's
// fields the drop should actually take its position from) and
// `preserveOwnTiming` (whether the dragged entity's own time should be left
// alone rather than taking over the drop target's instant).
//
// Only onDragEnd is handled — reorder.ts deliberately skips live
// cross-container reflow while dragging. Dropping directly onto a row is
// read as "insert immediately after this row" when the drag moved the
// entity later (down past its own start), but dnd-kit's own `over` never
// distinguishes "onto, meaning before" from "onto, meaning after" — it just
// names whichever row the pointer is over. Comparing `activeMeta`'s own
// index (its position before the drag) against `overMeta`'s is what tells
// the two apart: dragging upward past a row means the intent was to land
// before it, so the row's own `before` field (DragMeta's own note) is used
// instead of its plain fields.
//
// That index comparison is only meaningful within one buildDragMeta call,
// though — each rendered Timeline (the top-level day, and each scenario tab)
// builds its own DragMeta array with its own 0-based `index`, so comparing
// indices across two different ones is comparing unrelated numbers.
// `@dnd-kit/sortable`'s useSortable stamps every row's `data.current` with
// its own `sortable.containerId` alongside our DragMeta fields (see its
// SortableData type) — that, not our own `index`, is what actually
// identifies which rendered Timeline a row belongs to, so it's what detects
// a drag that crossed from one into another. applyActivityReorder/
// applyTransitReorder need to know this: without it, a same-day
// cross-container drop still resolves to some row's plain DragMeta and
// forces the dragged entity onto that row's own instant regardless of
// duration, which is exactly how dragging an Activity out of a scenario tab
// used to scramble its displayed time — the reported Homer-Spit bug. A drop
// that crosses onto a *different calendar day* is deliberately NOT treated
// this way — see `dayOfContainer`'s own note — since relocating onto the new
// day's own real anchor timestamp (date included) is the entire point of
// that drag, not something to guard against the way an ambiguous same-day
// "before vs. after" is.
function resolveDragEndPlacement(
  activeMeta: DragMeta,
  overMeta: DragMeta,
  activeContainerId: string | null,
  overContainerId: string | null,
): { dropMeta: DragMeta; preserveOwnTiming: boolean } {
  const containerChanged = activeContainerId !== overContainerId;
  // Only a same-day container crossing should leave the dragged entity's own
  // time untouched — a containerChanged drop that also lands on a different
  // calendar day needs the normal takeover so the destination day's own
  // anchor timestamp (and therefore the new date) actually applies.
  const preserveOwnTiming =
    containerChanged && dayOfContainer(activeContainerId) === dayOfContainer(overContainerId);
  const movingUp = !containerChanged && activeMeta.index > overMeta.index;
  const dropMeta = movingUp && overMeta.before ? { ...overMeta, ...overMeta.before } : overMeta;
  return { dropMeta, preserveOwnTiming };
}

// The single-row (non-multi-select) half of DaysView.tsx's handleDragEnd —
// dispatches on `activeMeta.source`'s own kind to the one applyXReorder
// function that actually knows how to move that kind of row, after resolving
// the shared movingUp/preserveOwnTiming/dropMeta placement every kind needs
// (resolveDragEndPlacement above). Returns null when `activeMeta` names a
// row with no source at all (a Stay's Check-out/Staying, a Transit's
// Arrive/stage, or a placeholder) — none of these can ever legitimately be
// the *active* (dragged) side of a drag-end event, since dnd-kit only lets a
// non-disabled row start a drag in the first place, but the null case is
// kept here rather than assumed away so a caller doesn't have to re-check
// `.source` itself before calling this.
export function applySingleRowDragEnd(
  data: TripData,
  activeMeta: DragMeta,
  overMeta: DragMeta,
  activeContainerId: string | null,
  overContainerId: string | null,
): TripData | null {
  if (!activeMeta.source) return null;
  if (dropsOnItself(overMeta, activeMeta, null)) return null;
  const { dropMeta, preserveOwnTiming } = resolveDragEndPlacement(
    activeMeta,
    overMeta,
    activeContainerId,
    overContainerId,
  );
  const dayStart = dropMeta.containerDayStart;
  switch (activeMeta.source.kind) {
    case 'scenario-group':
      return applyBlockReorder(data, dropMeta, activeMeta.source.members, dayStart);
    case 'transit':
      return applyTransitReorder(data, dropMeta, activeMeta.source.id, dayStart, preserveOwnTiming);
    case 'stay':
      return applyStayReorder(data, dropMeta, activeMeta.source.id);
    case 'activity':
      return applyActivityReorder(
        data,
        dropMeta,
        activeMeta.source.id,
        dayStart,
        preserveOwnTiming,
      );
  }
}

// The multi-select half of DaysView.tsx's handleDragEnd — a drag of a row
// that's itself part of a real (>1) multi-select moves every selected row
// together, regardless of container or day. `selectedRows` is
// RowSelection.rows' own values (TripSelectionsContextObject.ts) — passed
// structurally rather than importing that type here, since reorder.ts stays
// agnostic of the selection state layer.
//
// A selection made up entirely of plain Activity rows keeps the original
// insertion-chaining behavior (applyGroupActivityReorder, each member
// anchored right after the previous one) — this is established, tested
// behavior, unchanged from before mixed selections existed. A selection that
// includes a Transit row and/or a scenario-group bundle instead moves as one
// rigid formation (applyBlockReorder — every member shifted by the same
// delta, preserving each member's own offset from the rest of the group),
// since that's the only sensible way to keep e.g. a scenario's own
// Depart/Arrive/Activities and a plain Activity selected alongside it (a
// dinner right after) in the same relative arrangement on drop. A Stay row's
// own members always have activityIds.length === 0 (never 1), so any
// selection including one already fails the pure-activity check on its own
// and falls to the block-reorder branch below — the only sensible way to
// move a Stay at all, since applyGroupActivityReorder has no concept of one.
//
// Within that block-reorder branch, only a selected row that's itself a
// scenario-group bundle (`isScenarioGroup`) keeps its members' own
// scenarioId untouched — that's the one case where scenarioId genuinely
// encodes a branch identity the drag must preserve (applyBlockReorder's own
// note on why). A plain Activity/Transit/Stay row swept into the same
// multi-select — the common case this fixes: hand-picking a meal and a
// transit together and dragging them into a scenario tab — carries no
// branch identity of its own, so it should pick up the drop's destination
// scenarioId exactly like a lone drag of that same row already does
// (applyActivityReorder/applyTransitReorder). Leaving every member's
// scenarioId untouched here (the pre-fix behavior) silently stranded a
// mixed plain-row selection on its original branch — the reported "drag a
// meal and a transit into the alternate scenario does nothing" bug.
export function applyGroupDragEnd(
  data: TripData,
  activeMeta: DragMeta,
  overMeta: DragMeta,
  activeContainerId: string | null,
  overContainerId: string | null,
  selectedRows: Array<{ containerId: string; members: ReorderMembers; isScenarioGroup: boolean }>,
): TripData | null {
  if (dropsOnItself(overMeta, activeMeta, selectedRows)) return null;
  const { dropMeta } = resolveDragEndPlacement(
    activeMeta,
    overMeta,
    activeContainerId,
    overContainerId,
  );
  const dayStart = dropMeta.containerDayStart;
  const isPureActivitySelection = selectedRows.every(
    (row) => row.members.transitIds.length === 0 && row.members.activityIds.length === 1,
  );
  if (isPureActivitySelection) {
    // Each group member's own origin container may differ from the row that
    // was actually dragged (a multi-day selection) — so whether a given
    // member's own drop should preserve its own timing has to be asked per
    // Activity, against that Activity's own recorded origin day, rather than
    // reusing the single `preserveOwnTiming` flag derived from just the
    // dragged row.
    const originContainerByActivityId = new Map(
      selectedRows.map((row) => [row.members.activityIds[0], row.containerId]),
    );
    // Chained in the order the day list shows them (orderInstant).
    const clock = tripClock(data);
    const groupIds = data.activities
      .filter((a) => originContainerByActivityId.has(a._id))
      .map((a) => ({
        id: a._id,
        at: orderInstant({ ...activityStart(a), at: activitySortKey(a, dayStart) }, clock),
      }))
      .sort((x, y) => x.at - y.at)
      .map(({ id }) => id);
    const next = applyGroupActivityReorder(data, dropMeta, groupIds, dayStart, (id) => {
      const originContainerId = originContainerByActivityId.get(id) ?? null;
      return (
        originContainerId !== overContainerId &&
        dayOfContainer(originContainerId) === dayOfContainer(overContainerId)
      );
    });
    return next;
  }
  const activityIds = new Set<string>();
  const transitIds = new Set<string>();
  const stayIds = new Set<string>();
  const scenarioReassignIds = new Set<string>();
  for (const row of selectedRows) {
    row.members.activityIds.forEach((id) => activityIds.add(id));
    row.members.transitIds.forEach((id) => transitIds.add(id));
    row.members.stayIds.forEach((id) => stayIds.add(id));
    if (!row.isScenarioGroup) {
      row.members.activityIds.forEach((id) => scenarioReassignIds.add(id));
      row.members.transitIds.forEach((id) => scenarioReassignIds.add(id));
      row.members.stayIds.forEach((id) => scenarioReassignIds.add(id));
    }
  }
  const next = applyBlockReorder(
    data,
    dropMeta,
    { activityIds: [...activityIds], transitIds: [...transitIds], stayIds: [...stayIds] },
    dayStart,
    scenarioReassignIds,
  );
  return next;
}
