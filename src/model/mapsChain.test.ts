import { describe, expect, it } from 'vitest';

import { isAboardHop } from './dayMap';
import { dayLegs, type TravelLeg } from './listHops';
import { mapsLinks, mapsUrlTo, nextMapsUrl } from './mapsChain';
import type { DayMapRouteNode } from './tripModel';
import { activityNodeKey } from './tripModel';
import type { DayRow, TravelMode } from './types';

const leg = (from: string, to: string, over: Partial<TravelLeg> = {}): TravelLeg => ({
  originId: from,
  destinationId: to,
  from: { id: from, label: from.toUpperCase() },
  to: { id: to, label: to.toUpperCase() },
  arrivalKey: `row-${to}`,
  segmentKey: `${from}>${to}`,
  boards: false,
  ...over,
});

// Legs a>b, b>c, … through the given letters.
const road = (stops: string) => [...stops].slice(1).map((to, i) => leg(stops[i], to));

const drive: (leg: TravelLeg) => TravelMode = () => 'DRIVE';

// The place ids a link visits, in order.
function visits(url: string | null | undefined): string[] {
  const params = new URL(url as string).searchParams;
  const way = params.get('waypoint_place_ids')?.split('|') ?? [];
  return [...way, params.get('destination_place_id') as string];
}

const linkAt = (legs: TravelLeg[], key: string, modeOf = drive) =>
  mapsLinks(legs, modeOf, 'reader').get(key);

describe('mapsLinks', () => {
  it('starts where the reader is and runs through the stops ahead', () => {
    const url = linkAt(road('abcd'), 'b>c');
    expect(new URL(url as string).searchParams.has('origin')).toBe(false);
    expect(visits(url)).toEqual(['c', 'd']);
  });

  it('holds ten stops at most', () => {
    expect(visits(linkAt(road('abcdefghijklm'), 'a>b'))).toEqual([...'bcdefghijk']);
  });

  it('ends where the next leg starts somewhere else', () => {
    expect(visits(linkAt([leg('a', 'b'), leg('x', 'y')], 'a>b'))).toEqual(['b']);
  });

  it('ends where the party boards, even to come back to the same stop', () => {
    const legs = [leg('hotel', 'airfield', { boards: true }), leg('airfield', 'dinner')];
    expect(visits(linkAt(legs, 'hotel>airfield'))).toEqual(['airfield']);
  });

  it('ends where the mode changes, and takes that mode', () => {
    const modeOf = (l: TravelLeg): TravelMode => (l.originId === 'c' ? 'DRIVE' : 'WALK');
    const url = linkAt(road('abcd'), 'a>b', modeOf);
    expect(visits(url)).toEqual(['b', 'c']);
    expect(new URL(url as string).searchParams.get('travelmode')).toBe('walking');
  });

  it('is one leg by public transit', () => {
    expect(visits(linkAt(road('abc'), 'a>b', () => 'TRANSIT'))).toEqual(['b']);
  });

  it('starts where the leg does when asked, for planning', () => {
    const url = mapsLinks(road('abc'), drive, 'leg').get('b>c');
    expect(new URL(url as string).searchParams.get('origin_place_id')).toBe('b');
    expect(visits(url)).toEqual(['c']);
  });
});

describe('nextMapsUrl', () => {
  it('is the whole day off today', () => {
    expect(visits(nextMapsUrl(road('abc'), null, drive, 'reader'))).toEqual(['b', 'c']);
  });

  it('starts after the last finished row', () => {
    expect(visits(nextMapsUrl(road('abcd'), new Set(['row-b']), drive, 'reader'))).toEqual([
      'c',
      'd',
    ]);
  });

  it('is nothing once every stop is behind', () => {
    expect(nextMapsUrl(road('ab'), new Set(['row-b']), drive, 'reader')).toBeNull();
  });
});

describe('mapsUrlTo', () => {
  it('goes through the stops on the way', () => {
    expect(visits(mapsUrlTo(road('abc'), drive))).toEqual(['b', 'c']);
  });

  it('goes straight to the last stop when one link can’t hold the way there', () => {
    const modeOf = (l: TravelLeg): TravelMode => (l.originId === 'b' ? 'WALK' : 'DRIVE');
    expect(visits(mapsUrlTo(road('abc'), modeOf))).toEqual(['c']);
    expect(visits(mapsUrlTo(road('abc'), () => 'TRANSIT'))).toEqual(['c']);
    expect(visits(mapsUrlTo(road('abcdefghijklm'), drive))).toEqual(['m']);
  });

  it('drives straight there when any of the way is a drive', () => {
    const modeOf = (l: TravelLeg): TravelMode => (l.originId === 'b' ? 'WALK' : 'DRIVE');
    const url = mapsUrlTo(road('abc'), modeOf);
    expect(new URL(url as string).searchParams.get('travelmode')).toBe('driving');
  });

  it('is nothing with nowhere to go', () => {
    expect(mapsUrlTo([], drive)).toBeNull();
  });
});

describe('dayLegs', () => {
  const visit = (id: string) =>
    ({
      type: 'activity',
      activity: { _id: id },
      event: { place: { id, label: id } },
    }) as unknown as DayRow;
  const box = (...rows: DayRow[]) =>
    ({ type: 'box', tracks: [{ active: true, groupKey: 'g', rows }] }) as unknown as DayRow;

  it('names the card a leg into a plan section ends at, not the section', () => {
    const legs = dayLegs([visit('a'), box(visit('b')), visit('c')], '2027-07-01');
    const finished = new Set([legs[0].arrivalKey]);
    expect(legs.map((l) => l.destinationId)).toEqual(['b', 'c']);
    expect(visits(nextMapsUrl(legs, finished, drive, 'reader'))).toEqual(['c']);
    expect(legs[0].arrivalKey).toBe(activityNodeKey('b'));
  });

  const stop = (id: string, mode: string, phase: 'depart' | 'stage') =>
    ({
      type: 'transit',
      phase,
      stageIndex: 0,
      stage: { place: { id, label: id } },
      transit: { _id: id, mode, routeId: 'r', from: { id, label: id }, showEndpointsOnMap: true },
      event: { place: { id, label: id } },
    }) as unknown as DayRow;
  const ends = (...rows: DayRow[]) =>
    dayLegs(rows, '2027-07-01').map((l) => `${l.originId}>${l.destinationId}`);

  it('has no travel between a bus’s stops, or to the next of them', () => {
    const ride = [stop('b', 'bus', 'stage'), stop('c', 'bus', 'stage'), visit('d')];
    expect(ends(visit('a'), ...ride)).toEqual([]);
  });

  it('keeps the way to the bus, and a drive’s own stops', () => {
    expect(ends(visit('a'), stop('b', 'bus', 'depart'))).toEqual(['a>b']);
    expect(ends(stop('b', 'drive', 'stage'), stop('c', 'drive', 'stage'))).toEqual(['b>c']);
  });

  it('has the day map skip the same stretches', () => {
    const ref = (kind: string, mode?: string) =>
      ({ ref: { kind, entity: { mode } } }) as unknown as DayMapRouteNode;
    const [place, bus, drive] = [
      ref('activity'),
      ref('transit-stage', 'bus'),
      ref('transit-stage', 'drive'),
    ];
    expect(isAboardHop(place, bus)).toBe(true);
    expect(isAboardHop(bus, place)).toBe(true);
    expect(isAboardHop(place, drive)).toBe(false);
  });
});
