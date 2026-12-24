import { describe, expect, it } from 'vitest';

import { createElevationClient } from './elevation';
import { NoAnswer } from './openMeteoClient';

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

  it('saves nothing when Open-Meteo gives no answer, and asks again', async () => {
    const saved: unknown[] = [];
    let answer: unknown = null; // none yet, as when the quota is spent
    const { getElevationFt } = createElevationClient({
      fetchJson: async () => {
        if (!answer) throw new NoAnswer();
        return answer;
      },
      coordinates: async () => ({ lat: 63.7, lng: -148.9 }),
      persist: async (_key, _ttl, compute) => {
        const value = await compute();
        saved.push(value);
        return value;
      },
    });
    await expect(getElevationFt('p_denali')).rejects.toThrow('Open-Meteo gave no answer');
    expect(saved).toEqual([]);
    answer = { elevation: 1000 };
    expect(await getElevationFt('p_denali')).toBe(3281);
  });
});
