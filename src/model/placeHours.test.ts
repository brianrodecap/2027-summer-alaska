import { describe, expect, it } from 'vitest';

import { hoursOn } from './placeHours';

const WEEK = [
  'Monday: 7:00 AM – 2:00 PM',
  'Tuesday: Closed',
  'Wednesday: 7:00 AM – 2:00 PM',
  'Thursday: 7:00 AM – 2:00 PM',
  'Friday: 7:00 AM – 2:00 PM',
  'Saturday: 8:00 AM – 3:00 PM',
  'Sunday: 8:00 AM – 3:00 PM',
];

describe('hoursOn', () => {
  it('picks the line for the date’s weekday', () => {
    expect(hoursOn(WEEK, '2027-07-17')).toBe('Saturday: 8:00 AM – 3:00 PM'); // a Saturday
    expect(hoursOn(WEEK, '2027-07-13')).toBe('Tuesday: Closed');
  });

  it('is null when the list has no line for that weekday, or no list', () => {
    expect(hoursOn(WEEK.slice(0, 1), '2027-07-17')).toBeNull();
    expect(hoursOn(undefined, '2027-07-17')).toBeNull();
  });
});
