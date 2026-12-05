// The two ways to read a trip's days: Plan (the day list, for editing) and Trip
// (one day at a time, for reading on the go). Same data and edits; each has its
// own route so a phone can save Trip to the home screen.
export const DAY_MODES = ['plan', 'trip'] as const;
export type DayMode = (typeof DAY_MODES)[number];

const ROUTE_SEGMENT: Record<DayMode, string> = { plan: 'days', trip: 'trip' };

export function dayModePath(slug: string, mode: DayMode, date?: string): string {
  return `/${slug}/${ROUTE_SEGMENT[mode]}${date ? `/${date}` : ''}`;
}

// The day Trip opens on: today during the trip, else day one (before it starts
// and after it ends). A day missing from `dates` mid-trip opens the next one.
export function tripOpeningDate(dates: string[], today: string): string | null {
  const sorted = [...dates].sort();
  return sorted.find((date) => date >= today) ?? sorted[0] ?? null;
}
