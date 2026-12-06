import { activeTrackOf } from '../../model/tripModel';
import type { DayRow, ScenarioTrack } from '../../model/types';

// A day's top-level strip can list the tabs of more than one eligible group
// (two groups sharing a date whose gates are both satisfied); each group is
// its own independent choice, so each gets its own strip.
export function tracksByGroup(tracks: ScenarioTrack[]): ScenarioTrack[][] {
  const groups = new Map<string, ScenarioTrack[]>();
  for (const track of tracks) {
    const key = track.groupKey;
    const list = groups.get(key);
    if (list) list.push(track);
    else groups.set(key, [track]);
  }
  return [...groups.values()];
}

// The plan choices a day offers, in timeline order: each group with more than one
// plan, then any nested inside its active plan.
export function planChoices(rows: DayRow[]): ScenarioTrack[][] {
  return rows.flatMap((row) =>
    row.type !== 'box'
      ? []
      : tracksByGroup(row.tracks).flatMap((group) => {
          const active = activeTrackOf(group);
          if (!active) return [];
          const nested = planChoices(active.rows);
          return group.length > 1 ? [group, ...nested] : nested;
        }),
  );
}
