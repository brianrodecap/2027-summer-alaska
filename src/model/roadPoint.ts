// A spot on a road, written where a place id goes: what a city via is steered by, so
// the road isn't sent to the city's center (areaVias.ts). Never saved.
export interface RoadPoint {
  lat: number;
  lng: number;
  heading: number; // degrees clockwise from north, the way the road is being driven
}

const PREFIX = 'road:';

export const roadPointId = ({ lat, lng, heading }: RoadPoint): string =>
  `${PREFIX}${lat.toFixed(5)},${lng.toFixed(5)},${Math.round(heading)}`;

export function parseRoadPoint(id: string): RoadPoint | null {
  if (!id.startsWith(PREFIX)) return null;
  const [lat, lng, heading] = id.slice(PREFIX.length).split(',').map(Number);
  return { lat, lng, heading };
}
