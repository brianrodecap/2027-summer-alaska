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
  const { sunrisePlaceId, sunsetPlaceId, weatherPlaceId } = day;
  const { weather, pending } = useDayWeather(day, inView);
  const sunriseHref = usePlaceWeatherLink(inView ? sunrisePlaceId : null);
  const sunsetHref = usePlaceWeatherLink(inView ? sunsetPlaceId : null);
  const weatherHref = usePlaceWeatherLink(inView ? weatherPlaceId : null);

  const lines = weather ? weatherLines(weather) : [];
  const moon = getMoonPhase(day.date);
  const skeleton = <Skeleton variant="text" width={200} />;
  return (
    <>
      {weatherPlaceId && (!weather || lines.length > 0) && (
        <HeaderRow label="Weather">
          {pending && skeleton}
          {!pending && !weather && 'Weather unavailable'}
          {lines.map((line) => (
            <div key={line[0].text}>
              {line.map(({ text, color }, i) => (
                <Fragment key={text}>
                  {i > 0 && ' · '}
                  <InfoLink href={weatherHref}>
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
        {weather && (
          <div>
            {(weather.sunrise || weather.sunset) && (
              <>
                <SunTime name="Sunrise" time={weather.sunrise} href={sunriseHref} />
                {' – '}
                <SunTime name="Sunset" time={weather.sunset} href={sunsetHref} />
                {weather.sunsetNextDay && ' (next day)'}
                {weather.daylight && ' · '}
              </>
            )}
            {weather.daylight && (
              <Box component="span" sx={{ whiteSpace: 'nowrap' }}>
                {weather.daylight}
              </Box>
            )}
          </div>
        )}
        <div>
          {moon.emoji} {moon.name}
        </div>
      </HeaderRow>
    </>
  );
}
