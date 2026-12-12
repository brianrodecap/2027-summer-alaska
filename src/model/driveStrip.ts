// A drive day's strip: the route's miles and driving time, its stops placed along
// the road by distance, and how far along the clock says the party is. Pure.
import { variantColorIndex, variantSplit } from './routePlanner';
import { orderInstant, type TripClock } from './tripModel';
import type { EnrichedTransit, Route, RouteVariant } from './types';

export interface DriveMark {
  label: string;
  // The wall-clock time the party is there (a stop's arrival), and where along the road, 0 to 1.
  at: string;
  fraction: number;
  end: 'start' | 'finish' | null;
}

export interface DriveStrip {
  miles: number;
  drivingMinutes: number;
  departsAt: string;
  arrivesAt: string;
  // The stops the road passes through, ends included; vias are pass-throughs and not marked.
  marks: DriveMark[];
  // Which of the theme's routeVariants colors the selected variant draws in.
  colorIndex: number;
  // Where the party is at a time, 0 to 1, from the planned times alone.
  progressAt: (now: number) => number;
}

export type StripTransit = Pick<
  EnrichedTransit,
  'departsAt' | 'from' | 'to' | 'routeInfo' | 'routeId'
>;

// The drive's strip, or null when it has no route (nothing to place stops on) or the
// route has no distance stored.
export function driveStrip(
  transit: StripTransit,
  route: Pick<Route, 'variants'> | undefined,
  clock: TripClock,
): DriveStrip | null {
  const info = transit.routeInfo;
  const resolved = info?.variants.find((v) => v.id === info.selectedId);
  const variantIndex = route?.variants.findIndex((v) => v.id === info?.selectedId) ?? -1;
  const variant: RouteVariant | undefined = route?.variants[variantIndex];
  // Stages and places line up one to one, or the route changed since routeInfo was walked.
  if (
    !info ||
    !resolved ||
    !route ||
    !variant ||
    resolved.stages.length !== variant.places.length
  ) {
    return null;
  }

  const legs = [...variant.places.map((p) => p.travel), variant.finalTravel];
  const legMiles = legs.map((t) => t?.miles ?? 0);
  // A leg that takes time but has no distance would freeze the bar while the clock runs.
  const unmeasured = legs.some((t) => t && t.minutes > 0 && !t.miles);
  const miles = legMiles.reduce((a, b) => a + b, 0);
  if (unmeasured || miles <= 0) return null;
  const drivingMinutes = variantSplit(variant).drive;

  // The road as pieces: each runs from a time and a distance to the next, and a stop
  // in between holds the distance still.
  const instant = (at: string, zone: string | null) => orderInstant({ at, zone }, clock);
  const departZone = transit.from.timeZone ?? null;
  const points: { t: number; mile: number }[] = [
    { t: instant(transit.departsAt, departZone), mile: 0 },
  ];
  const marks: DriveMark[] = [
    { label: transit.from.label, at: transit.departsAt, fraction: 0, end: 'start' },
  ];
  let mile = 0;
  resolved.stages.forEach((stage, i) => {
    mile += legMiles[i];
    points.push({ t: instant(stage.key, stage.zone), mile });
    points.push({ t: instant(stage.leavesAt, stage.zone), mile });
    if (stage.kind === 'waypoint') {
      marks.push({ label: stage.place.label, at: stage.key, fraction: mile / miles, end: null });
    }
  });
  points.push({ t: instant(resolved.arrivesAt, resolved.arrivesZone), mile: miles });
  marks.push({ label: transit.to.label, at: resolved.arrivesAt, fraction: 1, end: 'finish' });
  // Two ends and nothing between them is a bar with no story.
  if (marks.length < 3) return null;

  // From the planned times alone, so a stop or an Activity folded into a leg moves it
  // a little early or late: the bar says where the plan has the party, not where they are.
  const progressAt = (now: number): number => {
    if (now <= points[0].t) return 0;
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      if (now < b.t) {
        const span = b.t - a.t;
        return (a.mile + (span > 0 ? ((now - a.t) / span) * (b.mile - a.mile) : 0)) / miles;
      }
    }
    return 1;
  };

  return {
    miles: Math.round(miles),
    drivingMinutes,
    departsAt: transit.departsAt,
    arrivesAt: resolved.arrivesAt,
    marks,
    colorIndex: variantColorIndex(route.variants, variantIndex),
    progressAt,
  };
}

// The strip of a day's first drive that has one: its transits are the live ones, and
// the earliest to depart wins, never the list's order.
export function dayDriveStrip(
  transits: (StripTransit & Pick<EnrichedTransit, 'mode'>)[],
  routes: (Pick<Route, 'variants'> & { _id: string })[],
  clock: TripClock,
): DriveStrip | null {
  const departure = (t: StripTransit) =>
    orderInstant({ at: t.departsAt, zone: t.from.timeZone ?? null }, clock);
  const drives = transits
    .filter((t) => t.mode === 'drive' && t.routeId)
    .sort((a, b) => departure(a) - departure(b));
  for (const t of drives) {
    const strip = driveStrip(
      t,
      routes.find((r) => r._id === t.routeId),
      clock,
    );
    if (strip) return strip;
  }
  return null;
}

// The marks that get a name under the bar: the ends always, a stop between only where
// it leaves `minGap` (of the road) clear of the name before it and of the finish.
export function labelledMarks(marks: DriveMark[], minGap: number): DriveMark[] {
  const shown: DriveMark[] = [];
  for (const mark of marks) {
    const last = shown[shown.length - 1];
    if (mark.end) shown.push(mark);
    else if (mark.fraction - (last?.fraction ?? 0) >= minGap && 1 - mark.fraction >= minGap) {
      shown.push(mark);
    }
  }
  return shown;
}
