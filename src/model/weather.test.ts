import { describe, expect, it } from 'vitest';

import { shipStay } from '../test/onboardStays';
import { PartlyOffline } from './asyncCache';
import { NoAnswer } from './openMeteoClient';
import { addDaysStr } from './tripModel';
import { createWeatherClient, type DayWeather, isAtSea, onLocalClock } from './weather';

const onboard = (kind: 'ship' | 'train') => ({
  stays: [shipStay('Vessel', {}, { kind })],
});

describe('whether a day is spent aboard', () => {
  it('is when a stay is aboard a ship', () => {
    expect(isAtSea(onboard('ship'))).toBe(true);
  });

  it('is not for a sleeper train, a lodging, or no stay', () => {
    expect(isAtSea(onboard('train'))).toBe(false);
    expect(isAtSea({ stays: [{ onboard: undefined }] })).toBe(false);
    expect(isAtSea({ stays: [] })).toBe(false);
  });
});

// Open-Meteo gives every time in one response on one UTC offset, which it states,
// whatever the offset was on the date asked about.
describe('sun times as the place’s clock read them', () => {
  const response = (sunrise: string, sunset: string) => ({
    utc_offset_seconds: -32_400,
    timezone: 'America/Anchorage',
    daily: { time: [sunrise.slice(0, 10)], sunrise: [sunrise], sunset: [sunset] },
  });

  it('moves a summer time off the winter offset it came on', () => {
    expect(onLocalClock(response('2026-06-26T03:23', '2026-06-26T22:42'))).toMatchObject({
      sunrise: ['2026-06-26T04:23'],
      sunset: ['2026-06-26T23:42'],
    });
  });

  it('leaves a time already on its date’s offset', () => {
    expect(onLocalClock(response('2026-01-15T09:56', '2026-01-15T16:23'))).toMatchObject({
      sunrise: ['2026-01-15T09:56'],
      sunset: ['2026-01-15T16:23'],
    });
  });

  it('carries a late sunset over midnight into the next day', () => {
    expect(onLocalClock(response('2026-07-09T01:10', '2026-07-09T23:30'))).toMatchObject({
      sunset: ['2026-07-10T00:30'],
    });
  });

  it('keeps the times when the response names no zone, and passes over no data', () => {
    const daily = { time: ['2026-06-26'], sunrise: ['2026-06-26T03:23'] };
    expect(onLocalClock({ daily })).toEqual(daily);
    expect(onLocalClock(null)).toBeNull();
  });
});

describe('a weather client, with no network', () => {
  // One place everywhere; Open-Meteo answers by host.
  const day = (date: string) => {
    const place = { id: 'p_town', label: 'Town' };
    return { date, sunrisePlace: place, sunsetPlace: place, weatherPlace: place, aboard: false };
  };
  const forecast = (date: string) => ({
    daily: {
      time: [date],
      temperature_2m_max: [61.4],
      temperature_2m_min: [48.6],
      sunrise: [`${date}T04:30`],
      sunset: [`${date}T22:00`],
      daylight_duration: [63_000],
      cloud_cover_mean: [40],
      precipitation_probability_max: [20],
      wind_speed_10m_max: [9.6],
      visibility_min: [16_093],
    },
  });
  const archive = (url: string) => {
    const start = new URL(url).searchParams.get('start_date') as string;
    const time = Array.from({ length: 7 }, (_, i) => addDaysStr(start, i));
    return {
      daily: {
        time,
        temperature_2m_max: time.map(() => 60),
        temperature_2m_min: time.map(() => 50),
        sunrise: time.map((d) => `${d}T04:40`),
        sunset: time.map((d) => `${d}T21:50`),
        daylight_duration: time.map(() => 61_000),
      },
    };
  };
  const client = (hasKey = true, offlineFor = 0) => {
    const urls: string[] = [];
    let offline = offlineFor;
    const weather = createWeatherClient({
      fetchJson: async (url) => {
        urls.push(url);
        if (offline > 0) {
          offline -= 1;
          throw new TypeError('Failed to fetch');
        }
        if (url.includes('archive-api')) return archive(url);
        if (url.includes('api.open-meteo.com/v1/forecast')) {
          return forecast(new URL(url).searchParams.get('start_date') as string);
        }
        if (url.includes('air-quality-api')) throw new Error('Open-Meteo error 502');
        throw new NoAnswer(); // marine
      },
      coordinates: async () => ({ lat: 58.3, lng: -134.4 }),
      hasKey: () => hasKey,
      persist: (_key, _ttl, compute) => compute(),
    });
    return { weather, urls };
  };

  it('looks nothing up without a Google key to place the day with', async () => {
    const { weather, urls } = client(false);
    expect(await weather.getDayWeather(day('2027-07-18'), '2027-07-15')).toBeNull();
    expect(urls).toEqual([]);
  });

  it('reads the forecast for a date inside its window', async () => {
    const { weather } = client();
    expect(await weather.getDayWeather(day('2027-07-18'), '2027-07-15')).toMatchObject({
      highF: 61,
      lowF: 49,
      basis: 'forecast',
      windMph: 10,
      visibilityMi: 10,
    });
  });

  it('averages the last full years for a date past the forecast', async () => {
    const { weather, urls } = client();
    expect(await weather.getDayWeather(day('2027-07-18'), '2026-11-28')).toMatchObject({
      highF: 60,
      lowF: 50,
      basis: 'average',
      windMph: null,
    });
    expect(urls.filter((u) => u.includes('archive-api'))).toHaveLength(5);
    expect(urls.some((u) => u.includes('start_date=2025-07-15'))).toBe(true);
  });

  it('reads what a day past turned out to be, with no chance of rain', async () => {
    const { weather } = client();
    expect(await weather.getDayWeather(day('2027-07-10'), '2027-07-15')).toMatchObject({
      highF: 61,
      basis: 'actual',
      precipProbabilityPct: null,
    });
  });

  it('averages a day past too long ago to be on record', async () => {
    const { weather } = client();
    expect(await weather.getDayWeather(day('2027-01-10'), '2027-07-15')).toMatchObject({
      basis: 'average',
    });
  });

  it('shows the average, to be asked again, when the forecast finds no signal', async () => {
    const { weather } = client(true, 1);
    const err: unknown = await weather
      .getDayWeather(day('2027-07-18'), '2027-07-15')
      .catch((e) => e);
    expect(err).toBeInstanceOf(PartlyOffline);
    expect((err as PartlyOffline<DayWeather>).value).toMatchObject({ highF: 60, basis: 'average' });
    const place = client(true, 1).weather;
    const failed: unknown = await place
      .getPlaceTemperature('p_town', '2027-07-18', '2027-07-15')
      .catch((e) => e);
    expect((failed as PartlyOffline<unknown>).value).toEqual({
      highF: 60,
      lowF: 50,
      basis: 'average',
    });
  });

  it('ends the average with a year whose window is already over', async () => {
    const { weather, urls } = client();
    await weather.getDayWeather(day('2027-12-30'), '2027-01-02');
    expect(urls.some((u) => u.includes('start_date=2025-12-27'))).toBe(true);
    expect(urls.some((u) => u.includes('start_date=2026-12-27'))).toBe(false);
  });

  it('asks again after a lookup failed, rather than staying unavailable', async () => {
    const { weather } = client(true, 1);
    await expect(weather.getDayWeather(day('2027-07-18'), '2027-07-15')).rejects.toThrow(
      'never reached their server',
    );
    expect(await weather.getDayWeather(day('2027-07-18'), '2027-07-15')).toMatchObject({
      highF: 61,
    });
  });

  it('saves no climate average while any year of it is missing', async () => {
    const saved: unknown[] = [];
    let spent = true;
    const weather = createWeatherClient({
      // One year of the five comes back empty, as when the quota runs out part way.
      fetchJson: async (url) => {
        if (url.includes('archive-api') && !(spent && url.includes('start_date=2023'))) {
          return archive(url);
        }
        throw new NoAnswer();
      },
      coordinates: async () => ({ lat: 58.3, lng: -134.4 }),
      hasKey: () => true,
      persist: async (_key, _ttl, compute) => {
        const value = await compute();
        saved.push(value);
        return value;
      },
    });
    const ask = () => weather.getPlaceTemperature('p_juneau', '2027-07-18', '2026-11-28');
    await expect(ask()).rejects.toThrow('Open-Meteo gave no answer');
    expect(saved).toEqual([]);
    spent = false;
    expect(await ask()).toMatchObject({ highF: 60, lowF: 50 });
    expect(saved).toHaveLength(1);
  });

  it('asks for a fresh forecast on a new day, and reuses it within one', async () => {
    const { weather, urls } = client();
    const forecasts = () => urls.filter((u) => u.includes('/v1/forecast')).length;
    await weather.getDayWeather(day('2027-07-18'), '2027-07-15');
    await weather.getDayWeather(day('2027-07-18'), '2027-07-15');
    expect(forecasts()).toBe(1);
    await weather.getDayWeather(day('2027-07-18'), '2027-07-16');
    expect(forecasts()).toBe(2);
  });

  it('keeps the forecast when the air quality lookup fails', async () => {
    const { weather } = client();
    expect(await weather.getDayWeather(day('2027-07-18'), '2027-07-15')).toMatchObject({
      highF: 61,
      aqi: null,
    });
  });

  it('asks again for readings Open-Meteo gave no answer for, with the average meanwhile', async () => {
    let spent = true;
    const weather = createWeatherClient({
      fetchJson: async (url) => {
        if (url.includes('archive-api')) return archive(url);
        if (spent) throw new NoAnswer();
        if (url.includes('air-quality-api')) return { hourly: { us_aqi: [30] } };
        if (url.includes('marine-api'))
          return { daily: { time: ['2027-07-18'], wave_height_max: [3] } };
        return forecast('2027-07-18');
      },
      coordinates: async () => ({ lat: 58.3, lng: -134.4 }),
      hasKey: () => true,
      persist: (_key, _ttl, compute) => compute(),
    });
    const ask = () => weather.getDayWeather({ ...day('2027-07-18'), aboard: true }, '2027-07-15');
    expect(await ask()).toMatchObject({ basis: 'average', aqi: null, waveHeightFt: null });
    spent = false;
    expect(await ask()).toMatchObject({ basis: 'forecast', aqi: 30, waveHeightFt: 3 });
  });

  it('asks for the whole day again when one reading was lost to no signal', async () => {
    const weather = createWeatherClient({
      fetchJson: async (url) => {
        if (url.includes('air-quality-api')) throw new TypeError('Failed to fetch');
        return forecast('2027-07-18');
      },
      coordinates: async () => ({ lat: 58.3, lng: -134.4 }),
      hasKey: () => true,
      persist: (_key, _ttl, compute) => compute(),
    });
    const err: unknown = await weather
      .getDayWeather(day('2027-07-18'), '2027-07-15')
      .catch((e) => e);
    expect(err).toBeInstanceOf(PartlyOffline);
    expect((err as PartlyOffline<DayWeather>).value).toMatchObject({ highF: 61, aqi: null });
  });

  it('reports no signal, not the first place’s own error, so the day is asked again', async () => {
    const weather = createWeatherClient({
      fetchJson: async () => {
        throw new TypeError('Failed to fetch');
      },
      coordinates: async (id) => {
        if (id === 'p_bad') throw new Error('Places error 404');
        return { lat: 58.3, lng: -134.4 };
      },
      hasKey: () => true,
      persist: (_key, _ttl, compute) => compute(),
    });
    const two = { ...day('2027-07-18'), sunrisePlace: { id: 'p_bad', label: 'Bad' } };
    await expect(weather.getDayWeather(two, '2027-07-15')).rejects.toBeInstanceOf(PartlyOffline);
  });
});
