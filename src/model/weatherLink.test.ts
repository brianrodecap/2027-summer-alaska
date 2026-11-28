import { describe, expect, it } from 'vitest';

import { weatherAppUrl } from './weatherLink';

const coords = { lat: 61.2, lng: -149.9 };

describe('the link to the Weather app', () => {
  it.each(['(iPhone; CPU iPhone OS 18_0)', '(iPad; CPU OS 18_0)', '(Macintosh; Intel Mac OS X)'])(
    'is offered on %s',
    (userAgent) => {
      expect(weatherAppUrl(coords, userAgent)).toBe('weather://?lat=61.2&long=-149.9');
    },
  );

  it.each(['(Linux; Android 15)', '(Windows NT 10.0; Win64; x64)'])(
    'is left out on %s, where nothing opens it',
    (userAgent) => {
      expect(weatherAppUrl(coords, userAgent)).toBeNull();
    },
  );
});
