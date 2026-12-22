import { describe, expect, it } from 'vitest';

import { type CruiseStay, cruiseStrip } from './cruiseStrip';
import { addMinutesIso, orderInstant } from './tripModel';
import type { DayRow, Onboard, PortCall } from './types';

const CLOCK = { at: [], zone: [] };
const call = (
  kind: PortCall['kind'],
  label: string,
  arrivesAt: string | null,
  departsAt: string | null,
  id = label.toLowerCase(),
): PortCall => ({ kind, place: { id, label }, arrivesAt, departsAt });
const onboard = (kind: Onboard['kind'] = 'ship'): Onboard => ({
  kind,
  vessel: 'Ship',
  boardAt: { id: 'a', label: 'Whittier' },
  leaveAt: { id: 'b', label: 'Vancouver' },
});
const strip = (stays: CruiseStay[], date: string, rows: DayRow[] = []) =>
  cruiseStrip(stays, date, CLOCK, rows);

// Embarks Jul 17, disembarks Jul 24: eight dates, no stop on the 17th, 23rd or 24th.
const ship: CruiseStay = {
  checkInAt: '2027-07-17T15:00',
  checkOutAt: '2027-07-24T07:30',
  onboard: onboard(),
  portCalls: [
    call('port', 'Juneau', '2027-07-21T06:30', '2027-07-21T16:15'),
    call('scenic', 'Glacier Bay', '2027-07-19T09:15', '2027-07-19T18:15'),
    call('port', 'Ketchikan', '2027-07-22T10:00', '2027-07-22T17:00'),
  ],
};
const at = (iso: string) => orderInstant({ at: iso, zone: null }, CLOCK);

describe('cruiseStrip', () => {
  it('counts the voyage from embarking to disembarking', () => {
    expect(strip([ship], '2027-07-17')).toMatchObject({ dayNumber: 1, totalDays: 8 });
    expect(strip([ship], '2027-07-21')).toMatchObject({ dayNumber: 5, totalDays: 8 });
  });

  it('shows on the days aboard, embarking and an at-sea day included, not the disembarking day', () => {
    expect(strip([ship], '2027-07-17')).not.toBeNull();
    expect(strip([ship], '2027-07-23')).not.toBeNull();
    expect(strip([ship], '2027-07-24')).toBeNull();
    expect(strip([ship], '2027-07-16')).toBeNull();
  });

  it('is absent without a ship stay or without stops', () => {
    const train: CruiseStay = { ...ship, onboard: onboard('train') };
    expect(strip([], '2027-07-21')).toBeNull();
    expect(strip([train], '2027-07-21')).toBeNull();
    expect(strip([{ ...ship, portCalls: [] }], '2027-07-21')).toBeNull();
  });

  it("gives a port day's time ashore, with progress and minutes left from the clock", () => {
    const today = strip([ship], '2027-07-21')?.today;
    expect(today).toMatchObject({ kind: 'port', label: 'Juneau', arrivesAt: '2027-07-21T06:30' });
    expect(today?.progressAt(at('2027-07-21T06:00'))).toBe(0);
    expect(today?.progressAt(at('2027-07-21T11:22'))).toBeCloseTo(0.5, 1);
    expect(today?.progressAt(at('2027-07-21T20:00'))).toBe(1);
    expect(today?.minutesLeftAt(at('2027-07-21T14:15'))).toBe(120);
    expect(today?.minutesLeftAt(at('2027-07-21T06:00'))).toBeNull();
    expect(today?.minutesLeftAt(at('2027-07-21T16:15'))).toBeNull();
  });

  it('has ended from all aboard on, on any later date too', () => {
    const today = strip([ship], '2027-07-21')?.today;
    expect(today?.endedAt(at('2027-07-21T16:14'))).toBe(false);
    expect(today?.endedAt(at('2027-07-21T16:15'))).toBe(true);
    expect(today?.endedAt(at('2027-07-25T09:00'))).toBe(true);
  });

  it('gives a scenic day its window, and a day with no stop none', () => {
    expect(strip([ship], '2027-07-19')?.today).toMatchObject({ kind: 'scenic' });
    expect(strip([ship], '2027-07-23')?.today).toBeNull();
  });

  it('has no window for a stop whose times are not both printed', () => {
    const open = { ...ship, portCalls: [call('port', 'Juneau', '2027-07-21T06:30', null)] };
    expect(strip([open], '2027-07-21')?.today).toBeNull();
  });

  it('prefers a port over a scenic pass on the same date', () => {
    const both = {
      ...ship,
      portCalls: [
        call('scenic', 'Glacier', '2027-07-21T05:00', '2027-07-21T06:00'),
        call('port', 'Juneau', '2027-07-21T06:30', '2027-07-21T16:15'),
      ],
    };
    expect(strip([both], '2027-07-21')?.today?.label).toBe('Juneau');
  });

  it('keeps an overnight stop on the dates between its arrival and departure', () => {
    const overnight = {
      ...ship,
      portCalls: [call('port', 'Skagway', '2027-07-20T20:00', '2027-07-22T02:00')],
    };
    expect(strip([overnight], '2027-07-21')?.today?.label).toBe('Skagway');
  });

  it('names the next stop by time, whatever order the stops are stored in', () => {
    const next = (date: string) => strip([ship], date)?.next;
    expect(next('2027-07-17')).toMatchObject({ label: 'Glacier Bay', date: '2027-07-19' });
    expect(next('2027-07-19')).toMatchObject({ label: 'Juneau', date: '2027-07-21' });
    expect(next('2027-07-21')).toMatchObject({ label: 'Ketchikan', arrivesAt: '2027-07-22T10:00' });
  });

  it('ends on the disembarkation once the last stop is past', () => {
    expect(strip([ship], '2027-07-23')?.next).toEqual({
      kind: 'disembark',
      label: 'Vancouver',
      date: '2027-07-24',
      arrivesAt: '2027-07-24T07:30',
      departsAt: null,
    });
  });

  it('offers a stop with only its departure printed as the next stop', () => {
    const half = { ...ship, portCalls: [call('port', 'Tracy Arm', null, '2027-07-22T17:00')] };
    expect(strip([half], '2027-07-21')?.next).toMatchObject({
      label: 'Tracy Arm',
      date: '2027-07-22',
      arrivesAt: null,
    });
  });

  it("offers a stop later the same date as next, but not one before today's", () => {
    const calls = [
      call('scenic', 'Glacier', '2027-07-21T05:00', '2027-07-21T06:00'),
      call('port', 'Juneau', '2027-07-21T06:30', '2027-07-21T16:15'),
      call('scenic', 'Tracy Arm', '2027-07-21T18:00', '2027-07-21T21:00'),
    ];
    const result = strip([{ ...ship, portCalls: calls }], '2027-07-21');
    expect(result?.today?.label).toBe('Juneau');
    expect(result?.next.label).toBe('Tracy Arm');
  });

  it('measures a window from a printed pair when the first stop has an end missing', () => {
    const calls = [
      call('port', 'Juneau', '2027-07-21T06:30', null),
      call('scenic', 'Glacier', '2027-07-21T18:00', '2027-07-21T21:00'),
    ];
    expect(strip([{ ...ship, portCalls: calls }], '2027-07-21')?.today?.label).toBe('Glacier');
  });

  it("reads a stop's window on its own zone", () => {
    const zoned = {
      ...ship,
      portCalls: [
        {
          ...call('port', 'Juneau', '2027-07-21T06:30', '2027-07-21T16:30'),
          place: { id: 'juneau', label: 'Juneau', timeZone: 'America/Juneau' },
        },
      ],
    };
    const today = strip([zoned], '2027-07-21')?.today;
    expect(today?.minutes).toBe(600);
    // 06:30 in Juneau (UTC-8 in July) is 14:30 UTC; ten hours later it has ended.
    expect(today?.minutesLeftAt(Date.parse('2027-07-21T14:30:00Z') + 60_000)).toBe(599);
    expect(today?.minutesLeftAt(Date.parse('2027-07-22T00:30:00Z'))).toBeNull();
  });

  describe('excursions', () => {
    // A synthetic Activity row at Juneau's dock place, starting at `start` for `minutes`.
    const activityRow = (
      id: string,
      start: string,
      minutes: number,
      extra: { mealType?: string; label?: string; fuzzy?: boolean; onboard?: boolean } = {},
    ): DayRow =>
      ({
        type: 'activity',
        key: start,
        event: {
          at: start,
          instant: at(start),
          endAt: extra.fuzzy ? null : addMinutesIso(start, minutes),
          fuzzy: !!extra.fuzzy,
        },
        activity: {
          _id: id,
          startAt: start,
          durationMinutes: minutes,
          text: extra.label ?? id,
          place: { id: 'juneau', label: 'Juneau', ...(extra.onboard && { onboard: true }) },
          timeLabel: extra.fuzzy ? 'Morning' : null,
          mealType: extra.mealType ?? null,
          diningFormat: null,
          options: null,
          booking: null,
        },
      }) as unknown as DayRow;
    const excursions = (rows: DayRow[], date = '2027-07-21') =>
      strip([ship], date, rows)?.excursions;

    it('is empty when nothing is planned ashore', () => {
      expect(excursions([])).toEqual([]);
    });

    it('lists one excursion with its times', () => {
      expect(excursions([activityRow('Tram', '2027-07-21T12:00', 60)])).toMatchObject([
        { label: 'Tram', startAt: '2027-07-21T12:00', endAt: '2027-07-21T13:00', warning: null },
      ]);
    });

    it('lists every non-meal Activity by time, whatever order the rows come in, meals left out', () => {
      const rows = [
        activityRow('Late', '2027-07-21T14:00', 60),
        activityRow('Lunch', '2027-07-21T12:00', 60, { mealType: 'lunch' }),
        activityRow('Early', '2027-07-21T08:00', 60),
      ];
      expect(excursions(rows)?.map((e) => e.label)).toEqual(['Early', 'Late']);
    });

    it("includes the active plan branch's activities and not an inactive one's", () => {
      const box = (active: boolean, id: string): DayRow =>
        ({
          type: 'box',
          tracks: [{ active, rows: [activityRow(id, '2027-07-21T09:00', 60)] }],
        }) as unknown as DayRow;
      expect(excursions([box(true, 'In'), box(false, 'Out')])?.map((e) => e.label)).toEqual(['In']);
    });

    it('has no start for an Activity that only has a time-of-day label', () => {
      expect(
        excursions([activityRow('Walk', '2027-07-21T09:00', 60, { fuzzy: true })]),
      ).toMatchObject([{ startAt: null, endAt: null }]);
    });

    it("flags an excursion that runs past all aboard, with the ship rule's own message", () => {
      const [late] = excursions([activityRow('Museum', '2027-07-21T15:30', 90)]) ?? [];
      expect(late?.warning).toBe('Ends after all aboard in Juneau at 4:15pm.');
    });

    it('leaves out an Activity aboard the ship', () => {
      const rows = [
        activityRow('Show', '2027-07-21T20:00', 60, { onboard: true }),
        activityRow('Tram', '2027-07-21T12:00', 60),
      ];
      expect(excursions(rows)?.map((e) => e.label)).toEqual(['Tram']);
    });

    it('lists none on a scenic day or a day with no stop', () => {
      expect(excursions([activityRow('Deck', '2027-07-19T10:00', 60)], '2027-07-19')).toEqual([]);
      expect(excursions([activityRow('Deck', '2027-07-23T10:00', 60)], '2027-07-23')).toEqual([]);
    });
  });
});
