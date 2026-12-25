import { afterEach, describe, expect, it, vi } from 'vitest';

import { PartlyOffline } from './asyncCache';
import { alertEndLabel, getAlertsForPlaces, type NwsAlert } from './nwsAlerts';

vi.mock('./placeCoordinates', () => ({
  getCoordinates: async (id: string) => ({
    lat: { p_denali: 63.7, p_seward: 60.1, p_healy: 63.9, p_sitka: 57.1, p_nome: 64.5 }[
      id
    ] as number,
    lng: -148.9,
  }),
  coordKey: ({ lat }: { lat: number }) => String(lat),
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

  it('reports a place lost to no signal, with the alerts that did arrive', async () => {
    const feature = { id: 'a2', properties: { event: 'Gale Warning', severity: 'Severe' } };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('60.1')) throw new TypeError('Failed to fetch');
        return { ok: true, json: async () => ({ features: [feature] }) };
      }),
    );
    const err: unknown = await getAlertsForPlaces(['p_healy', 'p_seward']).catch((e) => e);
    expect(err).toBeInstanceOf(PartlyOffline);
    expect((err as PartlyOffline<NwsAlert[]>).value.map((a) => a.id)).toEqual(['a2']);
  });

  it('joins NWS’s fixed-width lines, keeping paragraphs and list items', async () => {
    const description =
      '* WHAT...South winds with gusts\nnear 60 mph.\n\n* WHERE...Tolland.\n- Hartford\n  Vernon';
    const feature = { id: 'a5', properties: { event: 'Wind', severity: 'Minor', description } };
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ features: [feature] }) }));
    const [alert] = await getAlertsForPlaces(['p_nome']);
    expect(alert.description).toBe(
      '* WHAT...South winds with gusts near 60 mph.\n\n* WHERE...Tolland.\n- Hartford\n  Vernon',
    );
  });

  it('ends an alert with its event, not with the message about it', async () => {
    const feature = (id: string, ends: string | null) => ({
      id,
      properties: {
        event: id,
        severity: 'Severe',
        expires: '2027-07-01T06:00:00-08:00',
        ends,
      },
    });
    vi.stubGlobal('fetch', async () => ({
      ok: true,
      json: async () => ({
        features: [feature('a3', '2027-07-03T18:00:00-08:00'), feature('a4', null)],
      }),
    }));
    const alerts = await getAlertsForPlaces(['p_sitka']);
    expect(alerts.map((a) => alertEndLabel(a, '2027-07-01'))).toEqual([
      'Sat Jul 3, 6:00pm',
      '6:00am',
    ]);
  });
});
