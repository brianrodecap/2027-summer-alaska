// The day header's weather, as the lines it shows: which readings there are, in
// what order, in what words. `source` names the place each reading is for, so
// the header can link it.
import { temperatureLabel } from './formatting';
import type { DayWeather } from './weather';
import { aqiBand } from './weatherColors';

export interface WeatherReading {
  text: string;
  source: 'weather' | 'aqi' | 'marine';
  color?: string;
}

function airReading(aqi: number): WeatherReading {
  const { label, color } = aqiBand(aqi);
  return { source: 'aqi', text: `AQI ${aqi} (${label})`, color };
}

export function weatherLines(weather: DayWeather): WeatherReading[][] {
  const { highF, lowF, precipProbabilityPct, windMph, cloudCoverPct, aqi, waveHeightFt } = weather;
  const at = (
    source: WeatherReading['source'],
    value: number | null,
    words: (value: number) => string,
  ): WeatherReading[] => (value === null ? [] : [{ source, text: words(value) }]);
  return [
    highF === null || lowF === null
      ? []
      : [{ source: 'weather' as const, text: temperatureLabel(highF, lowF, weather.isForecast) }],
    [
      ...at('weather', precipProbabilityPct, (pct) => `Rain ${pct}%`),
      ...at('weather', windMph, (mph) => `Wind ${mph} mph`),
      ...at('weather', cloudCoverPct, (pct) => `Cloud ${pct}%`),
    ],
    [
      ...(aqi === null ? [] : [airReading(aqi)]),
      ...at('marine', waveHeightFt, (ft) => `${ft} ft seas`),
    ],
  ].filter((line) => line.length > 0);
}
