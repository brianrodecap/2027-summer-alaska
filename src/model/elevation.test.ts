import { describe, expect, it } from 'vitest';

import { createElevationClient } from './elevation';

describe('an elevation client, with no network', () => {
  it('reads a place’s ground height in feet, once per place', async () => {
    let asked = 0;
    const { getElevationFt } = createElevationClient({
      fetchJson: async () => {
        asked += 1;
        return { elevation: 1000 };
      },
      coordinates: async () => ({ lat: 63.7, lng: -148.9 }),
      persist: (_key, _ttl, compute) => compute(),
    });
    expect(await getElevationFt('p_denali')).toBe(3281);
    expect(await getElevationFt('p_denali')).toBe(3281);
    expect(asked).toBe(1);
  });
});
