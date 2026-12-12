import { describe, expect, it } from 'vitest';

import { MemoryStorage } from '../test/memoryStorage';
import { clearDay, dismissalKey, getDismissed, setDismissed } from './dismissedAttention';

describe('dismissedAttention', () => {
  it('keeps what was put away, for each trip apart', () => {
    const storage = new MemoryStorage();
    const keys = new Set([dismissalKey('2027-06-29', 'note:n_1')]);
    setDismissed('trip', keys, storage);
    expect(getDismissed('trip', storage)).toEqual(keys);
    expect(getDismissed('other', storage).size).toBe(0);
  });

  it('puts a note away on its own day only', () => {
    expect(dismissalKey('2027-06-29', 'day:n_1')).not.toBe(dismissalKey('2027-06-30', 'day:n_1'));
  });

  it('brings back one day’s only', () => {
    const keys = new Set([dismissalKey('2027-06-29', 'a'), dismissalKey('2027-06-30', 'a')]);
    expect(clearDay(keys, '2027-06-29')).toEqual(new Set([dismissalKey('2027-06-30', 'a')]));
  });

  it('starts empty when nothing or something unreadable is stored', () => {
    expect(getDismissed('trip', new MemoryStorage()).size).toBe(0);
    for (const raw of ['{"a":1}', '[1]', 'not json']) {
      expect(getDismissed('trip', new MemoryStorage({ 'dismissed:trip': raw })).size).toBe(0);
    }
  });
});
