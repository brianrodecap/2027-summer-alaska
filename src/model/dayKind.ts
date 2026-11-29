import { portCallsOn } from './tripModel';
import type { Day } from './types';

// What kind of day a live day is, from the data it already has; nothing is stored.
// The poster, its scene and its stamp all read this one answer.
export type DayKind = 'scenario' | 'port' | 'sea' | 'flight' | 'drive' | 'stay';

// How many plans a day offers: the tabs of its largest group, since the day's tabs
// are every group's together.
export function planCount(tracks: { groupKey: string }[]): number {
  const perGroup = new Map<string, number>();
  for (const { groupKey } of tracks) perGroup.set(groupKey, (perGroup.get(groupKey) ?? 0) + 1);
  return Math.max(0, ...perGroup.values());
}

// When several hold, the first of these wins, never an array position:
//   scenario: the day offers two or more plans; each plan keeps its own drive or
//             flight. A day showing a single plan takes the next kind that holds.
//   port:     a cruise stop where guests go ashore (beats sea: the day is spent ashore)
//   sea:      a cruise that only cruises past (Hubbard Glacier, Glacier Bay)
//   flight:   a flight departs (beats a drive: the drive is getting to the plane)
//   drive:    a drive departs
//   stay:     none of the above
// `stays` and `transits` are the live ones (liveHeader's in-scope lists).
export function dayKind(
  day: Pick<Day, 'date' | 'scenarioTracks'> & {
    stays: Pick<Day['stays'][number], 'portCalls'>[];
    transits: Pick<Day['transits'][number], 'mode'>[];
  },
): DayKind {
  if (planCount(day.scenarioTracks) >= 2) return 'scenario';
  const calls = portCallsOn(day.stays, day.date);
  if (calls.some((call) => call.kind === 'port')) return 'port';
  if (calls.length > 0) return 'sea';
  if (day.transits.some((t) => t.mode === 'flight')) return 'flight';
  if (day.transits.some((t) => t.mode === 'drive')) return 'drive';
  return 'stay';
}
