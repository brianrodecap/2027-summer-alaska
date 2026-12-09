// The day the wide layout's single-day panel shows: the URL's date when the filters
// still show it, else the first day left. Null when no day is left.
export function selectedDayDate(dates: string[], urlDate: string | undefined): string | null {
  return urlDate && dates.includes(urlDate) ? urlDate : (dates[0] ?? null);
}

// The day `step` places from `current` among the days shown; null past either end.
export function neighborDate(dates: string[], current: string | null, step: -1 | 1): string | null {
  const at = dates.indexOf(current ?? '');
  return at < 0 ? null : (dates[at + step] ?? null);
}
