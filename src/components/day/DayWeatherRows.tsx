import Box from '@mui/material/Box';
import Skeleton from '@mui/material/Skeleton';
import { Fragment } from 'react';

import { getMoonPhase } from '../../model/moonPhase';
import type { Day } from '../../model/types';
import { weatherLines } from '../../model/weatherLines';
import { InfoLink } from '../shared/InfoLink';
import { VISUALLY_HIDDEN } from '../shared/visuallyHidden';
import { HeaderRow } from './HeaderRow';
import { useDayWeather } from './useDayWeather';
import { usePlaceWeatherLink } from './usePlaceWeatherLink';

// A Stay only ever carries deckGroup/shipZone when its Lodging is a cruise
// cabin (see Lodging's own "cruise-cabin-only extensions" note in
// model/types.ts) — the generic, trip-agnostic way to recognize "this day is
// aboard the ship" without hardcoding this trip's leg id.
function isCruiseDay(day: Day): boolean {
  return day.stays.some((s) => Boolean(s.lodging?.deckGroup || s.lodging?.shipZone));
}

// Sunrise or sunset: the time alone on screen, named for screen readers. A dash
// holds the place of one that couldn't be looked up, so the other still reads.
function SunTime({ name, time, href }: { name: string; time: string | null; href: string | null }) {
  if (!time) return '—';
  return (
    <InfoLink href={href}>
      <span style={VISUALLY_HIDDEN}>{name} </span>
      {time}
    </InfoLink>
  );
}

// The day header's Weather and "Sun and moon" rows, with their own live fetch
// behind the header's viewport gate: refetched on every visit, never saved with
// the trip. The moon needs only the date, so it always shows.
export function DayWeatherRows({ day, inView }: { day: Day; inView: boolean }) {
  const hasAnyPlace = Boolean(day.sunrisePlaceId || day.sunsetPlaceId || day.weatherPlaceId);
  // Air quality wants a place for every day, even one with no weatherPlaceId
  // of its own — the same fallback chain weatherPlaceId itself already falls
  // back through.
  const airQualityPlaceId = day.weatherPlaceId ?? day.sunsetPlaceId ?? day.sunrisePlaceId;
  const marinePlaceId = isCruiseDay(day) ? airQualityPlaceId : null;
  const { weather, pending } = useDayWeather(
    {
      sunrisePlaceId: day.sunrisePlaceId,
      sunsetPlaceId: day.sunsetPlaceId,
      weatherPlaceId: day.weatherPlaceId,
      airQualityPlaceId,
      marinePlaceId,
    },
    day.date,
    inView,
  );
  const sunriseHref = usePlaceWeatherLink(inView ? day.sunrisePlaceId : null);
  const sunsetHref = usePlaceWeatherLink(inView ? day.sunsetPlaceId : null);
  const hrefs = {
    weather: usePlaceWeatherLink(inView ? day.weatherPlaceId : null),
    aqi: usePlaceWeatherLink(inView ? airQualityPlaceId : null),
    marine: usePlaceWeatherLink(inView ? marinePlaceId : null),
  };

  const lines = weather ? weatherLines(weather) : [];
  const moon = getMoonPhase(day.date);
  const skeleton = <Skeleton variant="text" width={200} />;
  return (
    <>
      {hasAnyPlace && (!weather || lines.length > 0) && (
        <HeaderRow label="Weather">
          {pending && skeleton}
          {!pending && !weather && 'Weather unavailable'}
          {lines.map((line) => (
            <div key={line[0].text}>
              {line.map(({ text, source, color }, i) => (
                <Fragment key={source + text}>
                  {i > 0 && ' · '}
                  <InfoLink href={hrefs[source]}>
                    <Box component="span" sx={{ color, whiteSpace: 'nowrap' }}>
                      {text}
                    </Box>
                  </InfoLink>
                </Fragment>
              ))}
            </div>
          ))}
        </HeaderRow>
      )}
      <HeaderRow label="Sun and moon">
        {pending && skeleton}
        {(weather?.sunrise || weather?.sunset) && (
          <div>
            <SunTime name="Sunrise" time={weather.sunrise} href={sunriseHref} />
            {' – '}
            <SunTime name="Sunset" time={weather.sunset} href={sunsetHref} />
          </div>
        )}
        <div>
          {moon.emoji} {moon.name}
        </div>
      </HeaderRow>
    </>
  );
}
