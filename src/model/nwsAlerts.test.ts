import { afterEach, describe, expect, it, vi } from 'vitest';

import { getAlertsForPlaces } from './nwsAlerts';

vi.mock('./placeCoordinates', () => ({
  getCoordinates: async () => ({ lat: 63.7, lng: -148.9 }),
  coordKey: () => '63.70,-148.90',
}));

describe('weather alerts for a day’s places', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks again after the service failed, rather than holding “no alerts”', async () => {
    const feature = {
      id: 'a1',
      properties: { event: 'Flood Watch', severity: 'Severe', description: null },
    };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ features: [feature] }) });
    vi.stubGlobal('fetch', fetch);
    expect(await getAlertsForPlaces(['p_denali'])).toEqual([]);
    expect((await getAlertsForPlaces(['p_denali'])).map((a) => a.event)).toEqual(['Flood Watch']);
  });
});
