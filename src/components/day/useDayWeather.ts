import { hasGoogleApiKey } from '../../config/apiKeys';
import { useKeyedAsync } from '../../hooks/useKeyedAsync';
import { todayDateStr } from '../../model/tripModel';
import { type DayWeather, type DayWeatherPlaces, getDayWeather } from '../../model/weather';

interface DayWeatherState {
  weather: DayWeather | null;
  // Still to be looked up or being looked up; false once there's an answer, or
  // there never will be one.
  pending: boolean;
}

// Same "key the last result by what it was fetched for" pattern as
// usePlaceDetails (see useKeyedAsync), keyed on the place ids + date together:
// the same place can be looked up for several different days (a multi-night
// Stay), and each one needs its own forecast-vs-average result. `active` is the
// caller's viewport gate.
export function useDayWeather(
  places: DayWeatherPlaces,
  date: string,
  active: boolean,
): DayWeatherState {
  const ids = Object.values(places);
  const canFetch = ids.some(Boolean) && hasGoogleApiKey();
  const key = canFetch && active ? `${ids.join('|')}|${date}` : null;
  const { value: weather, loading } = useKeyedAsync(key, key !== null, () =>
    getDayWeather(places, date, todayDateStr()),
  );
  return { weather, pending: canFetch && (!active || loading) };
}
