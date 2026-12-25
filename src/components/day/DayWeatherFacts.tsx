import Box from '@mui/material/Box';
import Skeleton from '@mui/material/Skeleton';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

import { getMoonPhase } from '../../model/moonPhase';
import type { Day } from '../../model/types';
import { type WeatherReading, weatherReadings } from '../../model/weatherLines';
import { SettingsLink } from '../shared/SettingsLink';
import { VISUALLY_HIDDEN } from '../shared/visuallyHidden';
import { HeaderFact, HeaderFacts } from './HeaderFact';
import { ReadingTip } from './ReadingTip';
import { useDayWeather } from './useDayWeather';
import { usePlaceWeatherLink } from './usePlaceWeatherLink';

const READING_ICON: Record<WeatherReading['kind'], string> = {
  temperature: 'thermostat',
  rain: 'water_drop',
  wind: 'air',
  cloud: 'cloud_queue',
  visibility: 'visibility',
  air: 'grain',
  seas: 'waves',
};

// Sunrise or sunset: the time alone on screen, named for screen readers and in
// its tooltip. A dash holds the place of one that couldn't be looked up, so the
// other still reads.
function SunTime({
  name,
  time,
  reading,
}: {
  name: string;
  time: string | null;
  reading: { tip: string; href: string | null };
}) {
  if (!time) return '—';
  return (
    <ReadingTip {...reading}>
      <span style={VISUALLY_HIDDEN}>{name} </span>
      {time}
    </ReadingTip>
  );
}

// The day header's weather, sun and moon. Their live fetch waits for the header's
// viewport gate; it's refetched on every visit and never saved with the trip. The
// moon needs only the date, so it always shows. `leading` shares the weather's line.
export function DayWeatherFacts({
  day,
  inView,
  leading,
}: {
  day: Day;
  inView: boolean;
  leading?: ReactNode;
}) {
  const { sunrisePlace, sunsetPlace, weatherPlace } = day;
  const { weather, pending, needsKey } = useDayWeather(day, inView);
  const sunriseHref = usePlaceWeatherLink((inView && sunrisePlace?.id) || null);
  const sunsetHref = usePlaceWeatherLink((inView && sunsetPlace?.id) || null);
  const weatherHref = usePlaceWeatherLink((inView && weatherPlace?.id) || null);
  const sunrise = { tip: `Sunrise at ${sunrisePlace?.label}`, href: sunriseHref };
  const sunset = { tip: `Sunset at ${sunsetPlace?.label}`, href: sunsetHref };
  // The daylight words give one of those times, so they read as it does. A
  // daylight length is the sunset place's.
  const daylight = weather?.wordsGive
    ? { sunrise, sunset }[weather.wordsGive]
    : { tip: `Daylight at ${sunsetPlace?.label}`, href: null };

  const readings = weather ? weatherReadings(weather) : [];
  const moon = getMoonPhase(day.date);
  const skeleton = <Skeleton variant="text" width={140} />;
  return (
    <>
      <HeaderFacts>
        {/* a line of its own on a phone, so the facts' icons start in one column */}
        <Box sx={{ width: { xs: '100%', sm: 'auto' }, '&:empty': { display: 'none' } }}>
          {leading}
        </Box>
        {weatherPlace && (pending || !weather) && (
          <HeaderFact label="Weather" icon="thermostat">
            {pending ? (
              skeleton
            ) : needsKey ? (
              <SettingsLink>Add a Google key in Settings for weather</SettingsLink>
            ) : (
              'Weather unavailable'
            )}
          </HeaderFact>
        )}
        {weatherPlace &&
          readings.map(({ kind, text, color }) => (
            <HeaderFact key={kind} label="Weather" icon={READING_ICON[kind]} color={color}>
              <ReadingTip tip={`Weather at ${weatherPlace.label}`} href={weatherHref}>
                <Box component="span" sx={{ whiteSpace: 'nowrap' }}>
                  {text}
                </Box>
              </ReadingTip>
            </HeaderFact>
          ))}
      </HeaderFacts>
      <HeaderFacts>
        {(pending || (weather && (weather.sunrise || weather.sunset || weather.daylight))) && (
          <HeaderFact label="Sun" icon="light_mode">
            {pending && skeleton}
            {weather && (weather.sunrise || weather.sunset) && (
              <>
                <SunTime name="Sunrise" time={weather.sunrise} reading={sunrise} />
                {' – '}
                <SunTime name="Sunset" time={weather.sunset} reading={sunset} />
                {weather.sunsetNextDay && ' (next day)'}
                {weather.daylight && ' · '}
              </>
            )}
            {weather?.daylight && (
              <ReadingTip {...daylight}>
                <Box component="span" sx={{ whiteSpace: 'nowrap' }}>
                  {weather.daylight}
                </Box>
              </ReadingTip>
            )}
          </HeaderFact>
        )}
        {/* the moon's own emoji is its icon */}
        <Typography variant="body2" component="div" sx={{ whiteSpace: 'nowrap' }}>
          <Box component="span" sx={{ mr: 0.75 }}>
            {moon.emoji}
          </Box>
          {moon.name}
        </Typography>
      </HeaderFacts>
    </>
  );
}
