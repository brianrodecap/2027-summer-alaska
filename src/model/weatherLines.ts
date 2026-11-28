// The day header's weather, as the lines it shows: which readings there are, in
// what order, in what words.
import { temperatureLabel } from './formatting';
import type { DayWeather } from './weather';
import { aqiBand } from './weatherColors';

export interface WeatherReading {
  text: string;
  color?: string;
}

function airReading(aqi: number): WeatherReading {
  const { label, color } = aqiBand(aqi);
  return { text: `AQI ${aqi} (${label})`, color };
}

export function weatherLines(weather: DayWeather): WeatherReading[][] {
  const { highF, lowF, aqi } = weather;
  const reading = (value: number | null, words: (value: number) => string): WeatherReading[] =>
    value === null ? [] : [{ text: words(value) }];
  return [
    highF === null || lowF === null
      ? []
      : [{ text: temperatureLabel(highF, lowF, weather.isForecast) }],
    [
      ...reading(weather.precipProbabilityPct, (pct) => `Rain ${pct}%`),
      ...reading(weather.windMph, (mph) => `Wind ${mph} mph`),
    ],
    [
      ...reading(weather.cloudCoverPct, (pct) => `Cloud ${pct}%`),
      ...reading(weather.visibilityMi, (mi) => `Visibility down to ${mi} mi`),
    ],
    [
      ...(aqi === null ? [] : [airReading(aqi)]),
      ...reading(weather.waveHeightFt, (ft) => `${ft} ft seas`),
    ],
  ].filter((line) => line.length > 0);
}
