import { describe, expect, it } from 'vitest';

import { isAtSea } from './weather';

const lodging = (extra: { deckGroup?: string; shipZone?: string }) => ({
  stays: [{ lodging: { place: { id: null, label: 'Lodging' }, ...extra } }],
});

describe('whether a day is spent aboard', () => {
  it('is when the lodging is a cabin with a deck or a ship zone', () => {
    expect(isAtSea(lodging({ deckGroup: 'Upper' }))).toBe(true);
    expect(isAtSea(lodging({ shipZone: 'Aft' }))).toBe(true);
  });

  it('is not for any other lodging, or none', () => {
    expect(isAtSea(lodging({}))).toBe(false);
    expect(isAtSea({ stays: [] })).toBe(false);
  });
});
