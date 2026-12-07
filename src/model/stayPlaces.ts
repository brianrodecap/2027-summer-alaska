import type { OnboardStay, Place, Stay, StayRelation } from './types';

// Where a Stay is, by kind. A lodging stay sits at its lodging's place for all
// of it. An onboard stay (a cruise cabin, a sleeper car) travels: it boards at
// one place and leaves at another, and has none in between. Every reader of a
// stay's place goes through here, so the two kinds can't drift.

// An onboard stay's Check in and Check out are scheduled events at their own
// place, among the day's plans; a lodging's are pinned to the day's start and end.
export const isOnboard = (stay: Pick<Stay, 'onboard'>): stay is OnboardStay => !!stay.onboard;

// The place a row of this stay sits at, or null when it has none: Staying aboard.
export function stayRowPlace(
  stay: Pick<Stay, 'lodging' | 'onboard'>,
  relation: StayRelation,
): Place | null {
  if (!stay.onboard) return stay.lodging?.place ?? null;
  if (relation === 'Check in') return stay.onboard.boardAt;
  if (relation === 'Check out') return stay.onboard.leaveAt;
  return null;
}

// What the stay is called: the lodging's name, or the vessel's.
export const stayName = (stay: Pick<Stay, 'lodging' | 'onboard'>): string | null =>
  (stay.onboard ? stay.onboard.vessel : stay.lodging?.place.label) || null;

// The room, cabin or berth, wherever it is: the lodging's, or the vessel's.
export const stayRoom = (stay: Pick<Stay, 'lodging' | 'onboard'>) => stay.onboard ?? stay.lodging;
