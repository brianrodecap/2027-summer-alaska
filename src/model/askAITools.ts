// The read-only tools the Ask AI assistant can call on its own, mid-turn, to look
// things up instead of guessing: a day's live timeline, an entry's full record, notes,
// weather, travel time, real places, and the budget. Each wraps logic the site
// already has (live days, getDayWeather, lookupTravelInfo, searchPlaces, the budget
// view) and returns plain text for the model. None of them can change anything — the
// only way the assistant affects the trip is askAI.ts's propose_* tools, which queue a
// draft for human review.
import type { BetaTool } from '@anthropic-ai/sdk/resources/beta/messages/messages';

import { PartlyOffline } from './asyncCache';
import { bookingById, bookingIdsOf } from './bookings';
import { lookupTravelInfo } from './directions';
import { portCallRowLabel } from './entityDetails';
import { TRAVEL_MODES, uniqueById } from './formatting';
import { isIsoDate } from './isoDate';
import type { PlaceSearchResult } from './places';
import type { PlaceSearches } from './proposals';
import { stayName, stayRowPlace } from './stayPlaces';
import { activityHeadline, formatMoney, formatTime } from './tripModel';
import type { Booking, Day, DayRow, Note, Place, TravelMode, TripData, TripView } from './types';
import { type DayWeather, getDayWeather } from './weather';

// Everything the tools read, captured when a question is sent. `byDate` is the live
// days — what the reader actually sees for their current scenario/route/meal picks.
export interface AskAIToolContext {
  data: TripData;
  view: TripView;
  byDate: ReadonlyMap<string, Day>;
  // The reader's date when the turn started: where the forecast window begins.
  today: string;
  // Where search_places records what it found (see PlaceSearches).
  placeSearches: PlaceSearches;
  // Runs search_places' query: Google's Text Search, or a test's stub.
  searchPlaces: (query: string) => Promise<PlaceSearchResult[]>;
}

export class ToolInputError extends Error {}

// With eager input streaming on, the API stops validating tool input, so every
// executor checks its own fields; a bad input goes back to the model as an error
// result it can correct, rather than throwing out of the turn.
function stringField(input: unknown, key: string, required: true): string;
function stringField(input: unknown, key: string, required: false): string | undefined;
function stringField(input: unknown, key: string, required: boolean): string | undefined {
  const value = (input as Record<string, unknown> | null)?.[key];
  if (value === undefined || value === null || value === '') {
    if (required) throw new ToolInputError(`Missing required field "${key}".`);
    return undefined;
  }
  if (typeof value !== 'string') throw new ToolInputError(`"${key}" must be a string.`);
  return value;
}

function isoDate(input: unknown): string {
  const date = stringField(input, 'date', true);
  if (!isIsoDate(date)) throw new ToolInputError('"date" must be YYYY-MM-DD.');
  return date;
}

function dayFor(ctx: AskAIToolContext, date: string): Day {
  const day = ctx.byDate.get(date);
  if (day) return day;
  const range = ctx.view.dateRange;
  throw new ToolInputError(
    range
      ? `No trip day on ${date}; the trip runs ${range.startDate} to ${range.endDate}.`
      : `No trip day on ${date}.`,
  );
}

// ---------- get_day ----------

function placeTag(place: Place | null | undefined): string {
  if (!place) return '';
  return place.id ? ` @ ${place.label} (placeId ${place.id})` : ` @ ${place.label}`;
}

function bookingTag(entry: { booking: Booking | null }): string {
  return entry.booking ? ` [booking ${entry.booking.status}]` : '';
}

function rowTime(at: string, fuzzy: boolean): string {
  return fuzzy ? `~${formatTime(at)}` : formatTime(at);
}

function describeRows(rows: DayRow[], indent: string): string[] {
  return rows.flatMap((row): string[] => {
    switch (row.type) {
      case 'activity': {
        const a = row.activity;
        const tags = [
          a.mealType,
          a.durationMinutes ? `${a.durationMinutes} min` : null,
          a.clockZone ? `clockZone ${a.clockZone}` : null,
          a.booking ? `booking ${a.booking.status}` : null,
        ].filter(Boolean);
        const line = `${indent}${rowTime(row.event.at, row.event.fuzzy)} Activity ${a._id}: ${activityHeadline(a) || '(untitled)'}${placeTag(row.event.place ?? a.place)}${tags.length ? ` [${tags.join(', ')}]` : ''}`;
        // A meal still being decided lists its candidates (the first is the default).
        const candidates = (a.options ?? []).map(
          (o) => `${indent}  candidate:${placeTag(o.place)} (${o.diningFormat})`,
        );
        return [line, ...candidates];
      }
      case 'stay': {
        const s = row.stay;
        const when = row.event ? rowTime(row.event.at, row.event.fuzzy) : 'all day';
        return [
          `${indent}${when} ${row.relation}: ${stayName(s) ?? '(unnamed lodging)'} — Stay ${s._id}${placeTag(stayRowPlace(s, row.relation) ?? undefined)}${s.clockZone ? ` [clockZone ${s.clockZone}]` : ''}${bookingTag(s)}`,
        ];
      }
      case 'transit': {
        const t = row.transit;
        const when = rowTime(row.event.at, row.event.fuzzy);
        if (row.phase === 'stage') {
          return [
            `${indent}${when} Route stop (Transit ${t._id})${placeTag({ ...row.stage.place, id: row.stage.placeId })}`,
          ];
        }
        const verb = row.phase === 'depart' ? 'Depart' : 'Arrive';
        return [
          `${indent}${when} ${verb}: ${t.from.label} → ${t.to.label} (${t.mode}) — Transit ${t._id}${bookingTag(t)}`,
        ];
      }
      case 'port':
        return [
          `${indent}${rowTime(row.event.at, row.event.fuzzy)} ${portCallRowLabel(row.call, row.phase)}: ${row.call.place.label} — Stay ${row.stay._id}${placeTag(row.call.place)}`,
        ];
      case 'box':
        return row.tracks.flatMap((track) => [
          `${indent}Option ${track.scenario._id} "${track.scenario.label}" (${track.scenario.tone}, ${track.active ? 'currently selected' : 'not selected'}):`,
          ...(track.active
            ? describeRows(track.rows, `${indent}  `)
            : [`${indent}  (entries hidden while another option is selected)`]),
        ]);
    }
  });
}

function describeNote(note: Note): string {
  return `Note ${note._id} (${note.kind}): ${note.text}`;
}

export function describeDay(day: Day): string {
  return [
    `${day.dateLabel} (${day.date}) — ${day.title}`,
    `Location: ${day.location}. Leg "${day.leg.name}" (legId ${day.leg._id}).`,
    'Timeline, as the reader currently has options selected:',
    ...describeRows(day.rows, '  '),
    ...(day.notes.length ? ['Day notes:', ...day.notes.map((n) => `  ${describeNote(n)}`)] : []),
  ].join('\n');
}

// ---------- get_entity ----------

export function findEntity(data: TripData, id: string): { kind: string; entity: unknown } | null {
  const collections = [
    ['activity', data.activities],
    ['stay', data.stays],
    ['transit', data.transits],
    ['scenario', data.scenarios],
    ['note', data.notes],
    ['leg', data.legs],
    ['route', data.routes],
  ] as const;
  for (const [kind, items] of collections) {
    const entity = (items as { _id: string }[]).find((item) => item._id === id);
    if (entity) return { kind, entity };
  }
  return null;
}

// Entities store only a bookingId (one Booking can cover several entities),
// so the bookings an entity and its meal options point at are looked up here
// for get_entity — the model can't see cost or confirmation otherwise.
function bookingsOf(data: TripData, entity: unknown): Booking[] {
  const ids = bookingIdsOf(entity as Parameters<typeof bookingIdsOf>[0]);
  return uniqueById(ids.map((id) => bookingById(data.bookings, id)));
}

function notesConcerning(data: TripData, id: string): Note[] {
  return data.notes.filter((n) => n.concerns.some((ref) => 'entity' in ref && ref.id === id));
}

// ---------- the tool set ----------

const DATE_PROPERTY = { type: 'string', description: 'ISO date, YYYY-MM-DD.' } as const;

const READ_TOOL_DEFINITIONS: BetaTool[] = [
  {
    name: 'get_day',
    description:
      "One trip day's timeline exactly as the reader currently sees it (their selected scenario options, route variants and meal choices): every activity, stay boundary, transit departure/arrival and route stop with times, ids, place ids and booking status, the day's options, and its notes.",
    input_schema: {
      type: 'object',
      properties: { date: DATE_PROPERTY },
      required: ['date'],
    },
  },
  {
    name: 'get_entity',
    description:
      'The full stored record for one activity, stay, transit, scenario, note, leg or route by its id — meal options, packages — plus the bookings it and its options reference by bookingId (status, pricing, confirmation, payment dates) and every note attached to it.',
    input_schema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The entity _id.' } },
      required: ['id'],
    },
  },
  {
    name: 'search_notes',
    description:
      "Find the trip's notes (warnings, info, footnotes) by text and/or by the date they concern.",
    input_schema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Case-insensitive text to look for.' },
        date: { ...DATE_PROPERTY, description: 'Only notes that concern this date (YYYY-MM-DD).' },
      },
    },
  },
  {
    name: 'get_weather',
    description:
      "Weather for a trip day at that day's own places: sunrise, sunset (sunsetNextDay when after midnight), daylight length, high/low °F, and, inside the 10-day forecast window only, cloud cover, chance of rain, wind and the day's lowest visibility in miles. Air quality and wave height show when forecast. With no sunrise or sunset, daylight says why: 24 or 0 hr daylight, or 'Sun up from/until' a time when only one end of the day has sun all day. A past day has what it turned out to be (basis actual). Beyond the window temperatures are a multi-year climate average (basis average); say so when you use it.",
    input_schema: {
      type: 'object',
      properties: { date: DATE_PROPERTY },
      required: ['date'],
    },
  },
  {
    name: 'get_travel_time',
    description:
      'Travel time and distance between two real places by their Google place ids (from get_day, get_entity or search_places).',
    input_schema: {
      type: 'object',
      properties: {
        fromPlaceId: { type: 'string' },
        toPlaceId: { type: 'string' },
        mode: { type: 'string', enum: TRAVEL_MODES, description: 'Defaults to DRIVE.' },
      },
      required: ['fromPlaceId', 'toPlaceId'],
    },
  },
  {
    name: 'search_places',
    description:
      'Search Google Places for a real place (restaurant, trailhead, museum, ...) — returns up to five matches with their place ids, which propose_edit, propose_day_plan, propose_alternative and propose_route accept as placeId.',
    input_schema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Name plus town, e.g. "Alaska SeaLife Center Seward".',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_budget',
    description:
      'Trip budget totals — spent, pending and estimated amounts, the number of entries with no cost yet — overall and per leg.',
    input_schema: { type: 'object', properties: {} },
  },
];

// Eager input streaming sends tool input as it's generated instead of buffering it;
// the executors below validate it themselves, since the API no longer does.
export const READ_TOOLS: BetaTool[] = READ_TOOL_DEFINITIONS.map((tool) => ({
  ...tool,
  eager_input_streaming: true,
}));

export const READ_TOOL_NAMES: ReadonlySet<string> = new Set(READ_TOOLS.map((t) => t.name));

export async function runReadTool(
  name: string,
  input: unknown,
  ctx: AskAIToolContext,
): Promise<string> {
  switch (name) {
    case 'get_day':
      return describeDay(dayFor(ctx, isoDate(input)));

    case 'get_entity': {
      const id = stringField(input, 'id', true);
      const found = findEntity(ctx.data, id);
      if (!found) throw new ToolInputError(`No entity with id ${id}.`);
      const notes = found.kind === 'note' ? [] : notesConcerning(ctx.data, id);
      const bookings = bookingsOf(ctx.data, found.entity);
      return JSON.stringify({ kind: found.kind, entity: found.entity, bookings, notes });
    }

    case 'search_notes': {
      const text = stringField(input, 'text', false)?.toLowerCase();
      const date = stringField(input, 'date', false);
      const pool = date ? dayFor(ctx, date).notes : ctx.data.notes;
      const matches = text ? pool.filter((n) => n.text.toLowerCase().includes(text)) : pool;
      if (!matches.length) return 'No matching notes.';
      const shown = matches.slice(0, 25).map(describeNote);
      const more = matches.length > 25 ? [`(${matches.length - 25} more not shown)`] : [];
      return [...shown, ...more].join('\n');
    }

    case 'get_weather': {
      const date = isoDate(input);
      const day = dayFor(ctx, date);
      // Readings lost to a weak signal don't cost the ones that arrived.
      let note: string | undefined;
      const weather = await getDayWeather(day, ctx.today).catch((err: unknown) => {
        if (err instanceof PartlyOffline && err.value) {
          note =
            'Some readings could not be fetched (no connection): a null may be one of them, and basis average may be standing in for the day itself.';
          return err.value as DayWeather;
        }
        throw err;
      });
      if (!weather) return `No weather is available for ${date} (no resolvable place that day).`;
      return JSON.stringify({ date, location: day.location, ...weather, note });
    }

    case 'get_travel_time': {
      const from = stringField(input, 'fromPlaceId', true);
      const to = stringField(input, 'toPlaceId', true);
      const mode = (stringField(input, 'mode', false) ?? 'DRIVE') as TravelMode;
      if (!TRAVEL_MODES.includes(mode)) throw new ToolInputError(`Unknown mode ${mode}.`);
      const travel = await lookupTravelInfo(from, to, mode);
      if (!travel) return `No ${mode.toLowerCase()} route found between those places.`;
      return JSON.stringify({ mode, minutes: travel.minutes, miles: travel.miles });
    }

    case 'search_places': {
      const query = stringField(input, 'query', true);
      // A search that can't run (no Google key, an API error) finds nothing
      // too, so a place can still be proposed as not on Google.
      const results = await ctx.searchPlaces(query).catch((err: unknown) => {
        ctx.placeSearches.emptyQueries.add(query);
        throw err;
      });
      // A place that has closed for good is told, but never recorded, so it can't be proposed.
      const open = results.filter((p) => !p.closed);
      for (const p of open) {
        ctx.placeSearches.placeIds.add(p.id);
        if (p.timeZone) ctx.placeSearches.timeZones.set(p.id, p.timeZone);
      }
      if (!open.length) ctx.placeSearches.emptyQueries.add(query);
      if (!results.length) return 'No places found.';
      return results
        .map((p) =>
          p.closed
            ? `${p.label} — ${p.address} (permanently closed, so don't propose it)`
            : `${p.label} — ${p.address} (placeId ${p.id})`,
        )
        .join('\n');
    }

    case 'get_budget': {
      const { budget } = ctx.view;
      const totals = (t: typeof budget.totals) => ({
        spent: formatMoney(t.currency ? { amount: t.spent, currency: t.currency } : null),
        pending: formatMoney(t.currency ? { amount: t.pending, currency: t.currency } : null),
        estimated: formatMoney(t.currency ? { amount: t.estimated, currency: t.currency } : null),
        entriesWithNoCost: t.unplannedCount,
      });
      return JSON.stringify({
        overall: totals(budget.totals),
        byLeg: budget.byLeg.map((g) => ({
          leg: g.leg.name,
          legId: g.leg._id,
          ...totals(g.totals),
        })),
      });
    }

    default:
      throw new ToolInputError(`Unknown tool ${name}.`);
  }
}

// The one-line label the chat shows for each lookup while the turn runs, e.g.
// "Looked at 2027-07-14" — what the assistant checked, in the reader's terms.
export function readToolLabel(name: string, input: unknown): string {
  const field = (key: string) => (input as Record<string, unknown> | null)?.[key];
  switch (name) {
    case 'get_day':
      return `Looked at ${String(field('date') ?? 'a day')}`;
    case 'get_entity':
      return 'Read an entry';
    case 'search_notes':
      return 'Searched notes';
    case 'get_weather':
      return `Checked weather for ${String(field('date') ?? 'a day')}`;
    case 'get_travel_time':
      return 'Checked travel time';
    case 'search_places':
      return `Searched places for "${String(field('query') ?? '')}"`;
    case 'get_budget':
      return 'Checked the budget';
    default:
      return name;
  }
}
