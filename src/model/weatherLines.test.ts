import { describe, expect, it } from 'vitest';

import type { DayWeather } from './weather';
import { weatherReadings } from './weatherLines';

const nothing: DayWeather = {
  sunrise: '5:00am',
  sunset: '9:00pm',
  sunsetNextDay: false,
  allDaySun: false,
  daylight: null,
  visibilityMi: null,
  highF: null,
  lowF: null,
  basis: 'average' as const,
  cloudCoverPct: null,
  precipProbabilityPct: null,
  windMph: null,
  aqi: null,
  waveHeightFt: null,
};

const texts = (weather: DayWeather) => weatherReadings(weather).map((r) => r.text);

describe('the weather readings of a day header', () => {
  it('has none when only the sun is known', () => {
    expect(weatherReadings(nothing)).toEqual([]);
  });

  it('orders temperature, rain and wind, cloud and visibility, then air and sea', () => {
    const all = {
      ...nothing,
      highF: 58,
      lowF: 49,
      basis: 'forecast' as const,
      precipProbabilityPct: 0,
      windMph: 14,
      cloudCoverPct: 90,
      visibilityMi: 3,
      aqi: 34,
      waveHeightFt: 3.2,
    };
    expect(texts(all)).toEqual([
      '58°/49° (forecast)',
      'Rain 0%',
      'Wind 14 mph',
      'Cloud 90%',
      'Visibility down to 3 mi',
      'AQI 34 (Good)',
      '3.2 ft seas',
    ]);
    const colorOf = (kind: string) => weatherReadings(all).find((r) => r.kind === kind)?.color;
    expect(colorOf('air')).toBeDefined();
    expect(colorOf('temperature')).toBeDefined();
  });

  it('drops a missing reading', () => {
    expect(texts({ ...nothing, windMph: 8 })).toEqual(['Wind 8 mph']);
  });
});
