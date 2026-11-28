// The day header's weather readings: which there are, in what order, in what
// words and colors.
import { temperatureLabel } from './formatting';
import type { DayWeather } from './weather';
import { aqiBand, CLOUD_COLOR, RAIN_COLOR, temperatureColor } from './weatherColors';

export interface WeatherReading {
  kind: 'temperature' | 'rain' | 'wind' | 'cloud' | 'visibility' | 'air' | 'seas';
  text: string;
  color?: string; // its icon's, where the reading has one of its own
}

function airReading(aqi: number): WeatherReading {
  const { label, color } = aqiBand(aqi);
  return { kind: 'air', text: `AQI ${aqi} (${label})`, color };
}

export function weatherReadings(weather: DayWeather): WeatherReading[] {
  const { highF, lowF, aqi } = weather;
  const reading = (
    kind: WeatherReading['kind'],
    value: number | null,
    words: (value: number) => string,
    color?: string,
  ): WeatherReading[] => (value === null ? [] : [{ kind, text: words(value), color }]);
  return [
    ...(highF === null || lowF === null
      ? []
      : [
          {
            kind: 'temperature' as const,
            text: temperatureLabel(highF, lowF, weather.isForecast),
            color: temperatureColor(highF),
          },
        ]),
    ...reading('rain', weather.precipProbabilityPct, (pct) => `Rain ${pct}%`, RAIN_COLOR),
    ...reading('wind', weather.windMph, (mph) => `Wind ${mph} mph`),
    ...reading('cloud', weather.cloudCoverPct, (pct) => `Cloud ${pct}%`, CLOUD_COLOR),
    ...reading('visibility', weather.visibilityMi, (mi) => `Visibility down to ${mi} mi`),
    ...(aqi === null ? [] : [airReading(aqi)]),
    ...reading('seas', weather.waveHeightFt, (ft) => `${ft} ft seas`),
  ];
}
