import { describe, expect, it } from 'vitest';

import { aqiBand, CLOUD_COLOR, RAIN_COLOR, temperatureColor } from './weatherColors';

// The page backgrounds of the dark and light themes (theme.ts).
const BACKGROUNDS = { dark: '#1a140c', light: '#f6efe0' };

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

describe('the weather icon colors', () => {
  const colors = [
    ...[25, 75, 125, 175, 250, 400].map((aqi) => aqiBand(aqi).color),
    ...[90, 65, 50, 40, 10].map(temperatureColor),
    RAIN_COLOR,
    CLOUD_COLOR,
  ];

  it.each(Object.entries(BACKGROUNDS))('show on the %s theme (3:1, as an icon needs)', (_, bg) => {
    expect(colors.filter((color) => contrast(color, bg) < 3)).toEqual([]);
  });
});
