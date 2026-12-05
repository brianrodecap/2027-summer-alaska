import { describe, expect, it } from 'vitest';

import { MemoryStorage } from '../test/memoryStorage';
import { getStoredDayMode, setStoredDayMode } from './dayModePreference';

describe('dayModePreference', () => {
  it('is null until the reader picks, so the default follows the screen', () => {
    expect(getStoredDayMode(new MemoryStorage())).toBeNull();
  });

  it('keeps the pick', () => {
    const storage = new MemoryStorage();
    setStoredDayMode('trip', storage);
    expect(getStoredDayMode(storage)).toBe('trip');
  });

  it('ignores a value that is not a mode', () => {
    const storage = new MemoryStorage();
    storage.setItem('dayMode', 'map');
    expect(getStoredDayMode(storage)).toBeNull();
  });
});
