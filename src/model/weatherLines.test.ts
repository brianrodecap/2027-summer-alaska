import { describe, expect, it } from 'vitest';

import type { DayWeather } from './weather';
import { weatherLines } from './weatherLines';

const nothing: DayWeather = {
  sunrise: '5:00am',
  sunset: '9:00pm',
  sunsetNextDay: false,
  allDaySun: false,
  daylight: null,
  visibilityMi: null,
  highF: null,
  lowF: null,
  isForecast: false,
  cloudCoverPct: null,
  precipProbabilityPct: null,
  windMph: null,
  aqi: null,
  waveHeightFt: null,
};

const texts = (weather: DayWeather) => weatherLines(weather).map((l) => l.map((r) => r.text));

describe('the weather lines of a day header', () => {
  it('has no lines when only the sun is known, so the row can be left out', () => {
    expect(weatherLines(nothing)).toEqual([]);
  });

  it('orders temperature, rain and wind, cloud and visibility, then air and sea', () => {
    const all = {
      ...nothing,
      highF: 58,
      lowF: 49,
      isForecast: true,
      precipProbabilityPct: 0,
      windMph: 14,
      cloudCoverPct: 90,
      visibilityMi: 3,
      aqi: 34,
      waveHeightFt: 3.2,
    };
    expect(texts(all)).toEqual([
      ['58°/49° (forecast)'],
      ['Rain 0%', 'Wind 14 mph'],
      ['Cloud 90%', 'Visibility down to 3 mi'],
      ['AQI 34 (Good)', '3.2 ft seas'],
    ]);
    expect(weatherLines(all)[3][0].color).toBeDefined();
  });

  it('drops a missing reading and a line left empty', () => {
    expect(texts({ ...nothing, windMph: 8 })).toEqual([['Wind 8 mph']]);
  });
});
