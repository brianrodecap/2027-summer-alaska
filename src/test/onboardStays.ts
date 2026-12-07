import type { Onboard, OnboardStay, Place } from '../model/types';

// The fields that make a Stay a cruise cabin instead of a lodging: spread them
// into a stay fixture, with its portCalls.
export function shipStay(
  vessel = 'Ship',
  ends: { boardAt?: Place; leaveAt?: Place } = {},
  cabin: Partial<Onboard> = {},
): Pick<OnboardStay, 'onboard'> & { lodging: undefined } {
  return {
    lodging: undefined,
    onboard: {
      kind: 'ship',
      vessel,
      boardAt: ends.boardAt ?? { id: null, label: 'Embarkation' },
      leaveAt: ends.leaveAt ?? { id: null, label: 'Disembarkation' },
      ...cabin,
    },
  };
}
