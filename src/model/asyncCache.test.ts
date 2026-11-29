import { describe, expect, it } from 'vitest';

import { isOfflineError, memoizeAsync } from './asyncCache';

describe('memoizeAsync', () => {
  it('asks once for a key, however many times it is asked', async () => {
    const cache = new Map<string, Promise<number>>();
    let calls = 0;
    const ask = () => memoizeAsync(cache, 'k', async () => ++calls);
    expect(await Promise.all([ask(), ask()])).toEqual([1, 1]);
    expect(await ask()).toBe(1);
  });

  it('forgets a lookup that failed, so the next ask tries again', async () => {
    const cache = new Map<string, Promise<number>>();
    let calls = 0;
    const ask = () =>
      memoizeAsync(cache, 'k', async () => {
        calls += 1;
        if (calls === 1) throw new Error('offline');
        return calls;
      });
    await expect(ask()).rejects.toThrow('offline');
    expect(await ask()).toBe(2);
    expect(await ask()).toBe(2);
  });
});

describe('which failures are worth asking again', () => {
  it('is a fetch that never reached its server, in each browser’s words', () => {
    for (const message of [
      'Failed to fetch',
      'Load failed',
      'NetworkError when attempting to fetch resource.',
    ]) {
      expect(isOfflineError(new TypeError(message))).toBe(true);
    }
  });

  it('is not an answer a server gave, nor a bug in the code', () => {
    expect(isOfflineError(new Error('Places API error 404'))).toBe(false);
    expect(
      isOfflineError(new TypeError("Cannot read properties of undefined (reading 'id')")),
    ).toBe(false);
  });
});
