import { describe, expect, it } from 'vitest';

import { type DayKind, dayKind, planCount } from './dayKind';
import type { PortCall } from './types';

const DATE = '2027-07-10';

const call = (kind: PortCall['kind'], arrivesAt: string, departsAt: string): PortCall => ({
  kind,
  place: { id: `p_${kind}`, label: kind },
  arrivesAt,
  departsAt,
});

// A day made of just the parts the kind reads.
// `plans` are the tabs of one scenario group; `groups` adds further groups of
// that many tabs each.
interface Parts {
  modes?: string[];
  calls?: PortCall[];
  plans?: number;
  groups?: number;
}

function day(parts: Parts) {
  const tabs = (groupKey: string) => Array.from({ length: parts.plans ?? 0 }, () => ({ groupKey }));
  return {
    date: DATE,
    scenarioTracks: Array.from({ length: parts.groups ?? 1 }, (_, i) =>
      tabs(`g${i}`),
    ).flat() as never,
    stays: [{ portCalls: parts.calls ?? null }],
    transits: (parts.modes ?? []).map((mode) => ({ mode })),
  };
}

const kind = (parts: Parts): DayKind => dayKind(day(parts));

describe('the kind of a day', () => {
  it('is a flight when a flight departs', () => {
    expect(kind({ modes: ['flight'] })).toBe('flight');
  });

  it('is a drive when a drive departs', () => {
    expect(kind({ modes: ['drive'] })).toBe('drive');
  });

  it('is a day with plans when it offers two or more', () => {
    expect(kind({ plans: 2 })).toBe('scenario');
    expect(kind({ plans: 3 })).toBe('scenario');
  });

  it('takes the next kind that holds when it shows a single plan', () => {
    expect(kind({ plans: 1, modes: ['flight'] })).toBe('flight');
    expect(kind({ plans: 1, modes: ['drive'] })).toBe('drive');
    expect(kind({ plans: 1, calls: [call('port', `${DATE}T08:00`, `${DATE}T17:00`)] })).toBe(
      'port',
    );
    expect(kind({ plans: 1 })).toBe('stay');
  });

  it('counts the plans of one group, not one tab from each of several groups', () => {
    expect(kind({ plans: 1, groups: 2, modes: ['flight'] })).toBe('flight');
    expect(kind({ plans: 2, groups: 2 })).toBe('scenario');
  });

  it('is in port when the ship stops and guests go ashore', () => {
    expect(kind({ calls: [call('port', `${DATE}T08:00`, `${DATE}T17:00`)] })).toBe('port');
  });

  it('is at sea when the ship only cruises past', () => {
    expect(kind({ calls: [call('scenic', `${DATE}T09:00`, `${DATE}T11:00`)] })).toBe('sea');
  });

  it('is a stay put when nothing else happens, and for a ferry', () => {
    expect(kind({})).toBe('stay');
    expect(kind({ modes: ['ferry'] })).toBe('stay');
  });

  it('ignores a port call on another day', () => {
    expect(kind({ calls: [call('port', '2027-07-11T08:00', '2027-07-11T17:00')] })).toBe('stay');
  });
});

describe('which kind wins when several hold', () => {
  const port = call('port', `${DATE}T08:00`, `${DATE}T17:00`);
  const scenic = call('scenic', `${DATE}T05:00`, `${DATE}T07:00`);

  it('plans win over a flight, a drive and a cruise', () => {
    expect(kind({ plans: 2, modes: ['flight', 'drive'], calls: [port] })).toBe('scenario');
  });

  it('a port beats cruising past, in either order of the calls', () => {
    expect(kind({ calls: [scenic, port] })).toBe('port');
    expect(kind({ calls: [port, scenic] })).toBe('port');
  });

  it('a cruise beats a flight and a drive', () => {
    expect(kind({ calls: [scenic], modes: ['flight', 'drive'] })).toBe('sea');
  });

  it('a flight beats a drive, in either order of the transits', () => {
    expect(kind({ modes: ['drive', 'flight'] })).toBe('flight');
    expect(kind({ modes: ['flight', 'drive'] })).toBe('flight');
  });
});

describe('how many plans a day offers', () => {
  it('counts the plans of the largest group, not every tab on the day', () => {
    const tab = (groupKey: string) => ({ groupKey });
    expect(planCount([tab('a'), tab('a'), tab('b'), tab('b')])).toBe(2);
    expect(planCount([tab('a'), tab('a'), tab('a'), tab('b')])).toBe(3);
    expect(planCount([tab('a')])).toBe(1);
    expect(planCount([])).toBe(0);
  });
});
