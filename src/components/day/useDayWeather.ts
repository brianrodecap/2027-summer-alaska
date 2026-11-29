import { hasGoogleApiKey } from '../../config/apiKeys';
import { useKeyedAsync } from '../../hooks/useKeyedAsync';
import { useToday } from '../../hooks/useToday';
import {
  type DayWeather,
  type DayWeatherSource,
  getDayWeather,
  isAtSea,
} from '../../model/weather';

interface DayWeatherState {
  weather: DayWeather | null;
  // Still to be looked up or being looked up; false once there's an answer, or
  // there never will be one.
  pending: boolean;
  // The day has a place to read weather at, but this browser has no Google key
  // to place it with (entered in Settings), so nothing is looked up.
  needsKey: boolean;
}

// Same "key the last result by what it was fetched for" pattern as
// usePlaceDetails (see useKeyedAsync), keyed on everything the lookup reads: the
// same place can be looked up for several different days (a multi-night Stay),
// and each one needs its own forecast-vs-average result. A day with no weather
// place has no places at all. `active` is the caller's viewport gate.
export function useDayWeather(day: DayWeatherSource, active: boolean): DayWeatherState {
  const hasPlace = day.weatherPlace !== null;
  const hasKey = hasGoogleApiKey();
  const canFetch = hasPlace && hasKey;
  const today = useToday();
  // Today is in the key: a forecast is issued afresh each day.
  const key =
    canFetch && active
      ? [
          day.date,
          day.sunrisePlace?.id,
          day.sunsetPlace?.id,
          day.weatherPlace?.id,
          isAtSea(day),
          today,
        ].join('|')
      : null;
  const { value: weather, loading } = useKeyedAsync(key, key !== null, () =>
    getDayWeather(day, today),
  );
  return {
    weather,
    pending: canFetch && (!active || loading),
    needsKey: hasPlace && !hasKey,
  };
}
