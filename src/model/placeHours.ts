// Google lists a week of hours as "Saturday: 7:00 AM – 2:00 PM", one line a weekday.
// `hoursOn` picks the line for a calendar date ('YYYY-MM-DD'), or null when the list has none.
export function hoursOn(weekdayDescriptions: string[] | undefined, date: string): string | null {
  const weekday = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    timeZone: 'UTC',
  });
  return weekdayDescriptions?.find((line) => line.startsWith(`${weekday}:`)) ?? null;
}
