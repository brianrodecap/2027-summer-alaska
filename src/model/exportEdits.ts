import type { CollectionName } from './changeLog';
import type { StagedTripEntities } from './proposalImport';
import { loadTripData } from './tripModel';
import type {
  Activity,
  Booking,
  Leg,
  Note,
  Scenario,
  Stay,
  Transit,
  Trip,
  TripData,
  TripsIndexEntry,
} from './types';

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  // Revoked later: Safari cancels the download if the URL goes away first.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadJson(filename: string, data: unknown): void {
  const json = JSON.stringify(data, null, 2);
  downloadBlob(filename, new Blob([json], { type: 'application/json' }));
}

// The complete per-trip file set, shared by exportNewTrip and
// exportTripRename (both produce the whole per-trip file set a trip's own
// public/data/<slug>/ directory holds).
function downloadTripBundle(bundle: {
  trip: Trip;
  legs: Leg[];
  stays: Stay[];
  transits: Transit[];
  activities: Activity[];
  bookings: Booking[];
  scenarios: Scenario[];
  notes: Note[];
  travelModeOverrides: TripData['travelModeOverrides'];
  dayTitles: TripData['dayTitles'];
}): void {
  downloadJson('trip.json', bundle.trip);
  downloadJson('legs.json', bundle.legs);
  downloadJson('stays.json', bundle.stays);
  downloadJson('transits.json', bundle.transits);
  downloadJson('activities.json', bundle.activities);
  downloadJson('bookings.json', bundle.bookings);
  downloadJson('scenarios.json', bundle.scenarios);
  downloadJson('notes.json', bundle.notes);
  downloadJson('travelModeOverrides.json', bundle.travelModeOverrides);
  downloadJson('dayTitles.json', bundle.dayTitles);
}

function downloadManifest(manifest: TripsIndexEntry[]): void {
  downloadJson(
    'trips.json',
    manifest.map((entry) => ({ slug: entry.slug })),
  );
}

// There's no backend this can write to — a static site served from
// public/data/<slug>/*.json has nowhere to save an edit back to. This is
// the other half of that: downloads whichever collection(s) an edit
// actually touched so they can be manually copied back into
// public/data/<slug>/ — the same hand-authoring path this trip's data
// already went through once.
export function exportEdits(data: TripData, dirty: Set<CollectionName>): void {
  for (const collection of dirty) {
    downloadJson(`${collection}.json`, data[collection]);
  }
}

// Same manual-copy-back path, extended to cover a trip that doesn't exist on
// disk at all yet: loadTripData fetches every one of a trip's files
// unconditionally, so a brand-new trip needs its default Leg's legs.json and
// (when Add trip was started from a document) whatever Stays/Transits/
// Activities that document produced, alongside its trip.json, plus the
// trips.json manifest with this trip's slug added. Notes are the ones that
// document's import proposed (staged.notes); scenarios and travelModeOverrides
// are always empty — nothing creates those at trip-creation time.
export function exportNewTrip(
  trip: Trip,
  legs: Leg[],
  staged: StagedTripEntities,
  manifest: TripsIndexEntry[],
): void {
  downloadTripBundle({
    trip,
    legs,
    stays: staged.stays,
    transits: staged.transits,
    activities: staged.activities,
    bookings: staged.bookings,
    scenarios: [],
    notes: staged.notes,
    // A brand-new trip has no viewer-chosen travel-mode overrides or titles yet.
    travelModeOverrides: [],
    dayTitles: [],
  });
  downloadManifest(manifest);
}

// Same manual-copy-back path, for editing an existing trip's own top-level
// fields (name, summary — see TripEditDialog) without a slug change: only
// trip.json changed, plus legs.json when TripEditDialog's own "Add a leg"
// section queued any new Legs.
export function exportTripEdit(trip: Trip, legs?: Leg[]): void {
  downloadJson('trip.json', trip);
  if (legs) downloadJson('legs.json', legs);
}

// The slug is never hand-typed anymore (see slug.ts/TripEditDialog) — it's
// derived from the name, so renaming a trip renames its slug too, and the
// slug is also the public/data/<slug>/ directory name. There's still no
// backend that can rename a directory on disk, so this re-fetches every one
// of that trip's own files from its *old* slug's directory (the in-memory
// TripsIndexEntry only carries the subset loadTripsIndex needs for the trips
// list, not scenarios/notes/travelModeOverrides) and re-downloads the
// complete per-trip file set — the same full bundle exportNewTrip produces —
// so the whole directory can be copied over to public/data/<newSlug>/ and
// the old one deleted, same as a manual `git mv` would do. legs comes from
// the caller rather than that fetch, since it's the one collection
// TripsIndexEntry already carries in memory — the caller's copy reflects
// any Leg TripEditDialog's own "Add a leg" section queued during this same
// edit, which the on-disk *old* slug's legs.json wouldn't have yet.
export async function exportTripRename(
  oldSlug: string,
  trip: Trip,
  legs: Leg[],
  manifest: TripsIndexEntry[],
): Promise<void> {
  const {
    stays,
    transits,
    activities,
    bookings,
    scenarios,
    notes,
    travelModeOverrides,
    dayTitles,
  } = await loadTripData(oldSlug);
  downloadTripBundle({
    trip,
    legs,
    stays,
    transits,
    activities,
    bookings,
    scenarios,
    notes,
    travelModeOverrides,
    dayTitles,
  });
  downloadManifest(manifest);
}
