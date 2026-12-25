// A Day's sun, temperature, sky, air quality and (at sea) wave height, resolved
// at render time from the place ids the Day carries, using Open-Meteo (free,
// keyless, CORS-enabled — three separate API hosts: forecast/archive,
// air-quality and marine, each with its own rate limit). Deliberately never
// written back into the trip's own JSON: unlike stays.json/activities.json this
// is refetched on every visit, so it's only ever as of whenever the site is
// opened, never baked in as of whenever this code shipped.
import { hasGoogleApiKey } from '../config/apiKeys';
import { isOfflineError, memoizeAsync, PartlyOffline } from './asyncCache';
import { METERS_PER_MILE } from './directions';
import { persisted } from './idbCache';
import { parseIsoDateUTC, parseMonthDayUTC } from './isoDate';
import { fetchOpenMeteoJson, NoAnswer } from './openMeteoClient';
import { type Coordinates, coordKey, getCoordinates } from './placeCoordinates';
import { daySun, type SunTimes, sunTimes } from './sunTimes';
import { addDaysStr, isKnownZone, wallClockIn, wallClockMs } from './tripModel';
import type { Day } from './types';

// Where a reading came from: Open-Meteo's forecast, its record of a day already
// past, or a multi-year climate average.
export type WeatherBasis = 'forecast' | 'actual' | 'average';

// One place's weather on one date. Its sun, temperature and sky ride on one
// Open-Meteo request (on the climate path, the archive's), so they're fetched
// and cached together.
interface PlaceForecast extends SunTimes {
  highF: number | null;
  lowF: number | null;
  basis: WeatherBasis;
  // These four are null on the climate-average path (see averageForMonthDay's own
  // note), and the chance of rain once the day is over.
  cloudCoverPct: number | null;
  precipProbabilityPct: number | null;
  windMph: number | null;
  // The day's lowest, night included.
  visibilityMi: number | null;
}

// A day's weather: the sun from where it starts and ends, everything else at its
// weather place. `aqi` (US AQI, 0-500+) is null outside the air quality model's
// shorter window, and `waveHeightFt` for any day not aboard a ship.
export interface DayWeather extends PlaceForecast {
  aqi: number | null;
  waveHeightFt: number | null;
}

// Open-Meteo's forecast model only covers a rolling window from today —
// this must match what the trip actually means by "the 10-day forecast".
const FORECAST_WINDOW_DAYS = 10;
// How far back the forecast API still has a day's own weather.
const PAST_DAYS = 90;
// Kept short on purpose: this is an average, not a record, so 5 years is
// plenty to smooth out a single unusual year while keeping the archive
// requests (and the cache entry they're persisted into) a fraction
// of the size a multi-decade pull would be.
const CLIMATE_YEARS = 5;
// How far (in days) either side of the target calendar date each year's
// archive window reaches, and how far either side averageForMonthDay will
// later accept a match from — see the chat message alongside this file for
// the trade-off this width encodes.
const CLIMATE_WINDOW_DAYS = 3;

// Versions this file's own persisted cache entries (climate averages) — see
// placeCoordinates.ts/elevation.ts for their own independent versions of the
// same idea, since coordinates/elevation moved out to their own modules.
const CACHE_VERSION = 'v6';

// Climate history shifts slowly — a month is a comfortable margin against
// re-pulling the whole archive every single session, while still picking up
// each new year's data reasonably promptly after it rolls in.
const CLIMATE_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// The cache key for a forecast-type reading (forecast, air quality, waves): the
// point, the date, and the day it was asked on — such a reading is issued
// afresh each day as the date approaches, so a page left open into the next day
// asks again.
function forecastKey(coords: Coordinates, date: string, today: string): string {
  return `${coordKey(coords)}|${date}|${today}`;
}

// Whole-day difference between `date` and `today` (the caller's today, useToday).
function daysFromToday(date: string, today: string): number {
  return Math.round((parseIsoDateUTC(date) - parseIsoDateUTC(today)) / 86_400_000);
}

interface DailyBlock {
  time: string[];
  temperature_2m_max: number[];
  temperature_2m_min: number[];
  sunrise: string[];
  sunset: string[];
  daylight_duration: number[];
  // Only present on the widened forecast request (fetchForecastDay) — the
  // climate archive request never asks for these, so they're optional here
  // rather than on a separate type, to keep one shape for both.
  cloud_cover_mean?: number[];
  precipitation_probability_max?: number[];
  wind_speed_10m_max?: number[];
  visibility_min?: (number | null)[]; // meters
}

// Miles to a tenth under 10, where the difference matters, else whole.
function miles(meters: number | null | undefined): number | null {
  if (meters == null) return null;
  const mi = meters / METERS_PER_MILE;
  return mi < 10 ? Math.round(mi * 10) / 10 : Math.round(mi);
}

interface DailyResponse<T> {
  utc_offset_seconds?: number;
  timezone?: string;
  daily?: T;
}

// A response's daily block with its sunrise and sunset on the place's own clock;
// null when it has no days. Open-Meteo writes every time in a response on one UTC
// offset (utc_offset_seconds, the zone's offset when asked), so a summer date
// asked about in winter comes back an hour early.
export function onLocalClock<T extends { time: string[]; sunrise?: string[]; sunset?: string[] }>(
  response: DailyResponse<T> | null,
): T | null {
  const daily = response?.daily;
  if (!daily?.time?.length) return null;
  const { utc_offset_seconds: offset, timezone } = response as DailyResponse<T>;
  if (offset === undefined || !timezone || !isKnownZone(timezone)) return daily;
  const local = (times: string[] | undefined) =>
    times?.map((at) => wallClockIn(wallClockMs(at) - offset * 1000, timezone));
  return {
    ...daily,
    ...(daily.sunrise && { sunrise: local(daily.sunrise) }),
    ...(daily.sunset && { sunset: local(daily.sunset) }),
  };
}

interface ClimateDay {
  monthDay: string; // 'MM-DD'
  highF: number;
  lowF: number;
  sunrise: string;
  sunset: string;
  daylightSeconds: number;
}

// Adds `offsetDays` to a given year's occurrence of `monthDay` ('MM-DD'),
// returning the result as an ISO date — used to build each year's narrow
// archive window below. Deliberately allowed to cross into the adjacent
// calendar year (a target date in early January subtracts into December of
// the prior year): Open-Meteo's archive API just wants a valid contiguous
// start/end pair, not a range confined to one year.
function shiftMonthDayInYear(year: number, monthDay: string, offsetDays: number): string {
  return addDaysStr(`${year}-${monthDay}`, offsetDays);
}

function averageForMonthDay(years: ClimateDay[], monthDay: string): PlaceForecast | null {
  if (!years.length) return null;
  const target = parseMonthDayUTC(monthDay, 2001); // arbitrary non-leap reference year
  const matches = years.filter((y) => {
    const yearDate = parseMonthDayUTC(y.monthDay, 2001);
    const diff = Math.abs(yearDate - target) / 86_400_000;
    return Math.min(diff, 365 - diff) <= CLIMATE_WINDOW_DAYS;
  });
  if (!matches.length) return null;
  const average = (nums: number[]) => nums.reduce((a, b) => a + b, 0) / nums.length;
  // The sun barely drifts year to year for the same calendar date, so
  // one representative year (the exact date if one of the matches is it) is
  // used rather than averaged.
  const exact = matches.find((y) => y.monthDay === monthDay) ?? matches[0];
  return {
    highF: Math.round(average(matches.map((y) => y.highF))),
    lowF: Math.round(average(matches.map((y) => y.lowF))),
    ...sunTimes(exact.sunrise, exact.sunset, exact.daylightSeconds),
    basis: 'average',
    // Cloud cover, rain, wind and visibility stay null on the climate-average
    // path on purpose — a high/low range still describes something real about a
    // date ("typically 60s/40s"), but day-to-day cloud cover, whether it
    // rains, and wind speed swing far more than temperature does, so
    // averaging them across a handful of unrelated years wouldn't describe
    // anything a reader could actually plan around. Only Open-Meteo's real
    // forecast (fetchForecastDay, within FORECAST_WINDOW_DAYS) ever answers
    // these.
    cloudCoverPct: null,
    precipProbabilityPct: null,
    windMph: null,
    visibilityMi: null,
  };
}

export interface PlaceTemperature {
  highF: number;
  lowF: number;
  basis: WeatherBasis;
}

// ---- air quality — US AQI at the day's weather place. Open-Meteo's
// air-quality model's own forecast horizon is shorter and less precisely
// documented than the main weather forecast's, so this is deliberately
// conservative about how far out it'll answer — see
// AIR_QUALITY_FORECAST_WINDOW_DAYS. ----------

// Open-Meteo doesn't document an exact air-quality forecast horizon the way
// the main weather forecast's ~16-day window is documented; 7 days is a
// conservative assumption based on the CAMS global model's typical
// published range. No climate-average fallback exists for this one at
// all — a smoke/dust event is inherently day-specific, so an "average AQI"
// would be actively misleading rather than just imprecise.
const AIR_QUALITY_FORECAST_WINDOW_DAYS = 7;
// ---- marine conditions — max wave height, for a day aboard the ship only. No
// climate-average fallback: wave height climatology isn't something Open-Meteo's
// marine archive exposes in the same reusable "one decade, filtered to nearby
// calendar days" shape the land climate archive does, and a single-day forecast
// is the whole point here (is it going to be rough the day we're crossing the
// Gulf of Alaska), not a typical-July average. ----------

interface MarineDailyBlock {
  time: string[];
  wave_height_max: number[];
}

const MARINE_FORECAST_WINDOW_DAYS = FORECAST_WINDOW_DAYS;
// What a Day's weather is read from: sunrise comes from wherever the day starts,
// sunset and daylight from wherever it ends, and every other reading from the
// weather place.
export type DayWeatherSource = Pick<
  Day,
  'date' | 'sunrisePlace' | 'sunsetPlace' | 'weatherPlace' | 'aboard'
>;

// A day with a stay aboard a ship is a day aboard (Day.aboard).
export function isAtSea(day: { stays: Pick<Day['stays'][number], 'onboard'>[] }): boolean {
  return day.stays.some((s) => s.onboard?.kind === 'ship');
}

// What a weather client fetches and caches with: the app's own Open-Meteo queue,
// Places coordinates, Google key check and IndexedDB cache by default; tests
// pass their own.
export interface WeatherEnv {
  fetchJson: (url: string) => Promise<unknown>;
  coordinates: (placeId: string) => Promise<Coordinates>;
  hasKey: () => boolean;
  persist: typeof persisted;
}

// One set of lookups and their caches per client; the app shares the one below.
export function createWeatherClient(env: WeatherEnv) {
  // Every Open-Meteo daily-block response (forecast, archive, marine) nests
  // its arrays under `.daily` the same way — generic over which fields a
  // particular request actually asked for.
  function fetchOpenMeteoDaily<T extends { time: string[] }>(url: string): Promise<T | null> {
    return env.fetchJson(url).then((json) => onLocalClock(json as DailyResponse<T> | null));
  }
  // Keyed by forecastKey — unlike coordinates/climate, a forecast is only ever
  // right for the one date it was fetched for, on the day it was issued. Kept
  // in-memory only (not persisted), so a new visit never serves a stale
  // forecast either.
  // This still dedupes the repeat calls that happen within one page load —
  // remounts, StrictMode's double-invoke, a multi-night Stay reusing the
  // same place on adjacent days.
  const forecastCache = new Map<string, Promise<PlaceForecast | null>>();

  // The forecast API's answer for one day: a forecast inside the model window
  // (today..+9 days), and for the last PAST_DAYS what the day turned out to be.
  function fetchForecastDay(
    coords: Coordinates,
    date: string,
    today: string,
  ): Promise<PlaceForecast | null> {
    const { lat, lng } = coords;
    const key = forecastKey(coords, date, today);
    const past = date < today;
    return memoizeAsync(forecastCache, key, () => {
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
        `&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,daylight_duration,cloud_cover_mean,precipitation_probability_max,wind_speed_10m_max,visibility_min` +
        `&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=auto&start_date=${date}&end_date=${date}`;
      return fetchOpenMeteoDaily<DailyBlock>(url).then((daily) => {
        // A day at the edge of the model can come back blank: the average stands in,
        // rather than a blank reading as 0°.
        if (!daily || daily.temperature_2m_max[0] == null || daily.temperature_2m_min[0] == null) {
          return null;
        }
        return {
          ...sunTimes(daily.sunrise[0], daily.sunset[0], daily.daylight_duration[0]),
          highF: Math.round(daily.temperature_2m_max[0]),
          lowF: Math.round(daily.temperature_2m_min[0]),
          basis: past ? ('actual' as const) : ('forecast' as const),
          cloudCoverPct: daily.cloud_cover_mean?.[0] ?? null,
          precipProbabilityPct: past ? null : (daily.precipitation_probability_max?.[0] ?? null),
          windMph:
            daily.wind_speed_10m_max?.[0] != null ? Math.round(daily.wind_speed_10m_max[0]) : null,
          visibilityMi: miles(daily.visibility_min?.[0]),
        };
      });
    });
  }
  const climateCache = new Map<string, Promise<ClimateDay[]>>();

  // One archive request *per year*, each narrowed to just the ±CLIMATE_WINDOW_
  // DAYS window around that year's occurrence of the target date — not one
  // request spanning all CLIMATE_YEARS full years. Open-Meteo's archive API
  // takes a single contiguous date range, so "the days near this date, in each
  // of the last 5 years" can't be expressed as one call; it's either this (5
  // small requests) or 1 request for entire years, most of which
  // averageForMonthDay would immediately throw away. Given every Open-Meteo
  // call already funnels through the paced single-request queue above, 5 small
  // requests beat 1 request carrying ~50x the data neither getPlaceWeather nor
  // averageForMonthDay ever reads.
  //
  // Never asks for the forecast-only readings: see averageForMonthDay's note.
  async function fetchClimateYears(
    { lat, lng }: Coordinates,
    monthDay: string,
    endYear: number,
  ): Promise<ClimateDay[]> {
    const startYear = endYear - (CLIMATE_YEARS - 1);
    const years = Array.from({ length: CLIMATE_YEARS }, (_, i) => startYear + i);
    const perYear = await Promise.all(
      years.map(async (year) => {
        const start = shiftMonthDayInYear(year, monthDay, -CLIMATE_WINDOW_DAYS);
        const end = shiftMonthDayInYear(year, monthDay, CLIMATE_WINDOW_DAYS);
        const url =
          `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lng}` +
          `&start_date=${start}&end_date=${end}` +
          `&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,daylight_duration` +
          `&temperature_unit=fahrenheit&timezone=auto`;
        const daily = await fetchOpenMeteoDaily<DailyBlock>(url);
        // These are kept for a month, so a missing year fails the lot.
        if (!daily) throw new Error('Open-Meteo sent no days');
        const days = daily.time.map((date, i) => ({
          monthDay: date.slice(5),
          highF: daily.temperature_2m_max[i],
          lowF: daily.temperature_2m_min[i],
          sunrise: daily.sunrise[i],
          sunset: daily.sunset[i],
          daylightSeconds: daily.daylight_duration[i],
        }));
        // A day the archive hasn't filled yet comes back blank, which would
        // average in as 0°.
        return days.filter((day) => day.highF != null && day.lowF != null);
      }),
    );
    return perYear.flat();
  }

  function getClimateYears(
    coords: Coordinates,
    monthDay: string,
    endYear: number,
  ): Promise<ClimateDay[]> {
    // The end year is in the key, so a new year's average is fetched fresh.
    const key = `${coordKey(coords)}|${monthDay}|${endYear}`;
    // CLIMATE_YEARS and CLIMATE_WINDOW_DAYS are folded into the storage key so
    // that changing either invalidates old entries automatically instead of
    // serving a stale-shaped average under the new settings.
    const storageKey = `weather-climate:${CACHE_VERSION}:${key}:${CLIMATE_YEARS}:${CLIMATE_WINDOW_DAYS}`;
    return memoizeAsync(climateCache, key, () =>
      env.persist(storageKey, CLIMATE_CACHE_TTL_MS, () =>
        fetchClimateYears(coords, monthDay, endYear),
      ),
    );
  }

  // Sunrise/sunset/high/low for one specific place — the sunrise, sunset, and
  // high/low temperature shown for a Day can each come from a *different*
  // place (see DayWeatherSource below), so this resolves just one of them;
  // getDayWeather composes the three.
  async function getPlaceWeather(
    placeId: string,
    date: string,
    today: string,
  ): Promise<PlaceForecast | null> {
    const coords = await env.coordinates(placeId);
    const daysAway = daysFromToday(date, today);
    let offline: unknown = null;
    if (daysAway >= -PAST_DAYS && daysAway < FORECAST_WINDOW_DAYS) {
      // With no answer the average stands in, and the next ask tries the day itself
      // again. A past day the API turns down has only the average.
      const reading = await fetchForecastDay(coords, date, today).catch((err: unknown) => {
        if (isOfflineError(err)) offline = err;
        else if (!(err instanceof NoAnswer) && daysAway >= 0) throw err;
        return null;
      });
      if (reading) return reading;
    }
    const average = await averageFor(coords, date, today).catch((err: unknown) => {
      throw offline ?? err;
    });
    // With no signal the saved average still shows, and the day is asked again.
    if (offline) {
      if (!average) throw offline;
      throw new PartlyOffline(average);
    }
    return average;
  }

  async function averageFor(
    coords: Coordinates,
    date: string,
    today: string,
  ): Promise<PlaceForecast | null> {
    const monthDay = date.slice(5);
    // The average ends with the last year whose window around the date is over.
    let endYear = Number(today.slice(0, 4)) - 1;
    if (shiftMonthDayInYear(endYear, monthDay, CLIMATE_WINDOW_DAYS) >= today) endYear -= 1;
    return averageForMonthDay(await getClimateYears(coords, monthDay, endYear), monthDay);
  }

  // Single-place high/low + forecast-vs-average flag, for a per-entity "show
  // weather at this place" row (see PlaceConditionsLine) — same forecast-
  // window/climate-average fallback as the day header's own temperature row
  // (getPlaceWeather above), narrowed to just the fields that row needs.
  async function getPlaceTemperature(
    placeId: string,
    date: string,
    today: string,
  ): Promise<PlaceTemperature | null> {
    if (!env.hasKey()) return null;
    const narrowed = (weather: PlaceForecast | null) =>
      !weather || weather.highF === null || weather.lowF === null
        ? null
        : { highF: weather.highF, lowF: weather.lowF, basis: weather.basis };
    return getPlaceWeather(placeId, date, today).then(narrowed, (err: unknown) => {
      if (err instanceof PartlyOffline) throw new PartlyOffline(narrowed(err.value));
      throw err;
    });
  }

  // Single-place sun times, for a fuzzy-timed ('Sunrise'/'Sunset' timeLabel, no
  // startAt) Activity's own row — same forecast-vs-climate-average fallback as
  // getPlaceTemperature above. Unlike Place's own showWeather/showElevation this
  // isn't an opt-in toggle: an Activity that names itself "Sunrise"/"Sunset" is
  // inherently making a time claim, so resolving what that actually means is
  // always relevant, not a nice-to-have extra.
  async function getPlaceSunriseSunset(
    placeId: string,
    date: string,
    today: string,
  ): Promise<SunTimes | null> {
    if (!env.hasKey()) return null;
    return getPlaceWeather(placeId, date, today);
  }

  const airQualityCache = new Map<string, Promise<number | null>>();

  async function fetchAirQuality(
    coords: Coordinates,
    date: string,
    today: string,
  ): Promise<number | null> {
    const key = forecastKey(coords, date, today);
    return memoizeAsync(airQualityCache, key, () => {
      const url =
        `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${coords.lat}&longitude=${coords.lng}` +
        `&hourly=us_aqi&timezone=auto&start_date=${date}&end_date=${date}`;
      return env.fetchJson(url).then((json) => {
        const values = (json as { hourly?: { us_aqi?: (number | null)[] } }).hourly?.us_aqi;
        const valid = (values ?? []).filter((v): v is number => v !== null);
        return valid.length ? Math.round(valid.reduce((a, b) => a + b, 0) / valid.length) : null;
      });
    });
  }

  async function getAirQuality(
    placeId: string | null,
    date: string,
    today: string,
  ): Promise<number | null> {
    if (!placeId) return null;
    const daysAway = daysFromToday(date, today);
    if (daysAway < 0 || daysAway >= AIR_QUALITY_FORECAST_WINDOW_DAYS) return null;
    const coords = await env.coordinates(placeId);
    return fetchAirQuality(coords, date, today);
  }

  const waveHeightCache = new Map<string, Promise<number | null>>();

  function fetchWaveHeightFt(
    coords: Coordinates,
    date: string,
    today: string,
  ): Promise<number | null> {
    const key = forecastKey(coords, date, today);
    return memoizeAsync(waveHeightCache, key, async () => {
      const url =
        `https://marine-api.open-meteo.com/v1/marine?latitude=${coords.lat}&longitude=${coords.lng}` +
        `&daily=wave_height_max&length_unit=imperial&timezone=auto&start_date=${date}&end_date=${date}`;
      const daily = await fetchOpenMeteoDaily<MarineDailyBlock>(url);
      const height = daily?.wave_height_max?.[0];
      return height == null ? null : Math.round(height * 10) / 10;
    });
  }

  async function getWaveHeightFt(
    placeId: string | null,
    date: string,
    today: string,
  ): Promise<number | null> {
    if (!placeId) return null;
    const daysAway = daysFromToday(date, today);
    if (daysAway < 0 || daysAway >= MARINE_FORECAST_WINDOW_DAYS) return null;
    const coords = await env.coordinates(placeId);
    return fetchWaveHeightFt(coords, date, today);
  }

  async function getDayWeather(day: DayWeatherSource, today: string): Promise<DayWeather | null> {
    if (!env.hasKey()) return null;
    const [sunriseId, sunsetId, weatherId] = [
      day.sunrisePlace,
      day.sunsetPlace,
      day.weatherPlace,
    ].map((place) => place?.id ?? null);
    const uniqueIds = [
      ...new Set([sunriseId, sunsetId, weatherId].filter((id): id is string => id !== null)),
    ];
    if (!uniqueIds.length) return null;

    // One place's lookup failing (a place id the Places API can't resolve, or
    // an Open-Meteo request that exhausts its retries) shouldn't blank out the
    // other fields — allSettled lets each role degrade on its own rather than
    // one bad place taking the whole strip down with it. Air quality and
    // marine are separate API hosts entirely, so they're fetched alongside
    // (not gated behind) the sunrise/sunset/temperature places resolving.
    const resolved = new Map<string, PlaceForecast | null>();
    let offline = false;
    const missing = (err: unknown) => {
      offline ||= isOfflineError(err);
      return null;
    };
    const [settled, aqi, marine] = await Promise.all([
      Promise.allSettled(
        uniqueIds.map(async (id) => [id, await getPlaceWeather(id, day.date, today)] as const),
      ),
      // Each of these degrades alone too: a failed one is just a missing reading.
      getAirQuality(weatherId, day.date, today).catch(missing),
      getWaveHeightFt(day.aboard ? weatherId : null, day.date, today).catch(missing),
    ]);
    for (const outcome of settled) {
      if (outcome.status === 'fulfilled') resolved.set(...outcome.value);
    }
    // With no signal a place may still have its saved average to show.
    settled.forEach((outcome, i) => {
      if (outcome.status === 'fulfilled') return;
      if (outcome.reason instanceof PartlyOffline) {
        offline = true;
        resolved.set(uniqueIds[i], outcome.reason.value as PlaceForecast);
      } else missing(outcome.reason);
    });
    // Every place's lookup failing (no signal) is a failure the caller can retry,
    // not a day without weather.
    const [first] = settled;
    // With no signal, whatever did arrive is still shown (below).
    if (!offline && first?.status === 'rejected' && settled.every((o) => o.status === 'rejected')) {
      throw first.reason;
    }

    const sunriseWeather = sunriseId ? resolved.get(sunriseId) : null;
    const sunsetWeather = sunsetId ? resolved.get(sunsetId) : null;
    const tempWeather = weatherId ? resolved.get(weatherId) : null;
    if (!sunriseWeather && !sunsetWeather && !tempWeather && aqi === null && marine === null) {
      if (offline) throw new PartlyOffline(null);
      return null;
    }

    const weather = {
      ...daySun(sunriseWeather ?? null, sunsetWeather ?? null),
      highF: tempWeather?.highF ?? null,
      lowF: tempWeather?.lowF ?? null,
      basis: tempWeather?.basis ?? 'average',
      cloudCoverPct: tempWeather?.cloudCoverPct ?? null,
      precipProbabilityPct: tempWeather?.precipProbabilityPct ?? null,
      windMph: tempWeather?.windMph ?? null,
      visibilityMi: tempWeather?.visibilityMi ?? null,
      aqi,
      waveHeightFt: marine,
    };
    if (offline) throw new PartlyOffline(weather);
    return weather;
  }

  return { getDayWeather, getPlaceTemperature, getPlaceSunriseSunset };
}

export const { getDayWeather, getPlaceTemperature, getPlaceSunriseSunset } = createWeatherClient({
  fetchJson: fetchOpenMeteoJson,
  coordinates: getCoordinates,
  hasKey: hasGoogleApiKey,
  persist: persisted,
});
