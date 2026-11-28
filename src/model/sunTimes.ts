// A place's sun on one date, in the words the site shows, from Open-Meteo's
// local ISO times and daylight length. Far north the times alone mislead: a day
// of unbroken sun reads midnight to midnight, and a sunset can fall after it.
import { dateOnly, formatTime } from './tripModel';

export interface SunTimes {
  // Null on a day the sun never sets or never rises, and when not known.
  sunrise: string | null;
  sunset: string | null;
  sunsetNextDay: boolean;
  allDaySun: boolean;
  // The daylight length, or on a day with sun all day at only one end, the
  // words that stand in for the times.
  daylight: string | null;
  // Set when `daylight` holds such words: which of the two times they give.
  wordsGive?: 'sunrise' | 'sunset';
}

const DAY_MINUTES = 24 * 60;

export function sunTimes(
  sunriseIso: string | null | undefined,
  sunsetIso: string | null | undefined,
  daylightSeconds: number | null | undefined,
): SunTimes {
  const minutes = daylightSeconds == null ? null : Math.round(daylightSeconds / 60);
  if (minutes === 0 || (minutes !== null && minutes >= DAY_MINUTES - 1)) {
    const daylight = `${minutes === 0 ? 0 : 24} hr daylight`;
    const allDaySun = minutes > 0;
    return { sunrise: null, sunset: null, sunsetNextDay: false, allDaySun, daylight };
  }
  return {
    sunrise: sunriseIso ? formatTime(sunriseIso) : null,
    sunset: sunsetIso ? formatTime(sunsetIso) : null,
    sunsetNextDay: Boolean(sunriseIso && sunsetIso && dateOnly(sunsetIso) > dateOnly(sunriseIso)),
    allDaySun: false,
    daylight: minutes === null ? null : `${Math.floor(minutes / 60)}h ${minutes % 60}m daylight`,
  };
}

// A day with only `words` to say about its sun: no times, and no daylight length,
// which would be just one end's.
const only = (words: string, wordsGive: 'sunrise' | 'sunset'): SunTimes => ({
  wordsGive,
  sunrise: null,
  sunset: null,
  sunsetNextDay: false,
  allDaySun: false,
  daylight: words,
});

// A day's sun: sunrise where the day starts, sunset and daylight length where it
// ends. With sun all day at just one end, it says when the sun is up from or
// until. Where it ends in unbroken sun or darkness otherwise, the daylight length
// says it all.
export function daySun(start: SunTimes | null, end: SunTimes | null): SunTimes {
  if (end?.allDaySun && start?.sunrise) return only(`Sun up from ${start.sunrise}`, 'sunrise');
  if (start?.allDaySun && end?.sunset) {
    return only(`Sun up until ${end.sunset}${end.sunsetNextDay ? ' (next day)' : ''}`, 'sunset');
  }
  // Rebuilt field by field: a caller's place weather carries more than its sun.
  const sunset = end?.sunset ?? null;
  const noTimesAtEnd = Boolean(end?.daylight && !end.sunrise && !sunset);
  return {
    sunrise: noTimesAtEnd ? null : (start?.sunrise ?? null),
    sunset,
    sunsetNextDay: end?.sunsetNextDay ?? false,
    allDaySun: end?.allDaySun ?? false,
    daylight: end?.daylight ?? null,
  };
}
