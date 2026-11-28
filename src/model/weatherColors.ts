// Colors describing weather conditions, for the day header's air quality, a card's
// temperature and the alerts banner, in one pure module. Each is readable on both
// themes' backgrounds.

export const CLOUD_COLOR = '#6d848f'; // overcast blue-grey
export const RAIN_COLOR = '#1e7fd6'; // rain blue

// A fixed palette keyed to how a high actually feels, rather than one flat
// "weather" color for every day — a 42° glacier day and a 78° cruise-port
// day shouldn't read the same at a glance.
export function temperatureColor(highF: number): string {
  if (highF >= 75) return '#d84315'; // hot
  if (highF >= 60) return '#cc5f00'; // warm
  if (highF >= 45) return '#388e3c'; // mild
  if (highF >= 32) return '#1e7fd6'; // cool
  return '#9c4dcc'; // freezing
}

// Standard EPA US AQI breakpoints — same six-category scale AirNow and every
// other US air-quality display uses, so this doesn't invent its own scale.
// One ladder shared by color and label, rather than two parallel if-chains
// over the same breakpoints.
const AQI_BANDS: { max: number; color: string; label: string }[] = [
  { max: 50, color: '#388e3c', label: 'Good' },
  { max: 100, color: '#a8770a', label: 'Moderate' },
  { max: 150, color: '#cc5f00', label: 'USG' },
  { max: 200, color: '#d84315', label: 'Unhealthy' },
  { max: 300, color: '#9c4dcc', label: 'Very unhealthy' },
  { max: Infinity, color: '#a65d57', label: 'Hazardous' },
];

export function aqiBand(aqi: number): { color: string; label: string } {
  return AQI_BANDS.find((band) => aqi <= band.max) ?? AQI_BANDS[AQI_BANDS.length - 1];
}

// Exported for DayAlertsBanner, which reuses this exact amber for its own
// Moderate severity — see AQI_BANDS' own worst-first-scale note above.
export const AQI_MODERATE_COLOR = AQI_BANDS.find((band) => band.label === 'Moderate')!.color;
