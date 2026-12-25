// A spot on a road, written where a place id goes: what a city via is steered by, so
// the road isn't sent to the city's center (areaVias.ts). Never saved.
export interface RoadPoint {
  lat: number;
  lng: number;
  // Degrees clockwise from north, the way the road is being driven; null when not known.
  heading: number | null;
}

const PREFIX = 'road:';

export const roadPointId = ({ lat, lng, heading }: RoadPoint): string =>
  `${PREFIX}${lat.toFixed(5)},${lng.toFixed(5)}${heading === null ? '' : `,${Math.round(heading)}`}`;

export function parseRoadPoint(id: string): RoadPoint | null {
  if (!id.startsWith(PREFIX)) return null;
  const [lat, lng, heading] = id.slice(PREFIX.length).split(',').map(Number);
  return { lat, lng, heading: heading ?? null };
}

// The same spot for a drive the other way, which the heading would send round to the
// wrong side of the road.
export function eitherWay(id: string): string {
  const point = parseRoadPoint(id);
  return point ? roadPointId({ ...point, heading: null }) : id;
}
