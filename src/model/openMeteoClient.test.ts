import { describe, expect, it } from 'vitest';

import { fakeClock } from '../test/fakeClock';
import { createOpenMeteoClient } from './openMeteoClient';

// A client on a fake clock: `sleep` advances it instead of waiting, and each
// request gets the next of `bodies` back.
function fakeClient(bodies: unknown[], status = 200) {
  const start = Date.UTC(2027, 6, 1, 12, 30);
  const clock = fakeClock(start);
  const urls: string[] = [];
  const slept: number[] = [];
  const client = createOpenMeteoClient({
    fetch: async (url) => {
      urls.push(String(url));
      return new Response(JSON.stringify(bodies.shift() ?? {}), { status });
    },
    now: clock.now,
    sleep: async (ms) => {
      slept.push(ms);
      await clock.sleep(ms);
    },
  });
  return { ...client, urls, slept, advance: clock.advance };
}

describe('openMeteoClient', () => {
  it('retries a per-minute limit after backing off', async () => {
    const client = fakeClient([
      { error: true, reason: 'Minutely API request limit exceeded.' },
      { ok: 1 },
    ]);
    await expect(client.fetchOpenMeteoJson('https://example.test/a')).resolves.toEqual({ ok: 1 });
    expect(client.urls).toHaveLength(2);
    expect(client.slept).toContain(1000);
  });

  it('stops asking until the hour turns once the hourly quota is spent', async () => {
    const client = fakeClient([
      { error: true, reason: 'Hourly API request limit exceeded.' },
      { ok: 2 },
    ]);
    await expect(client.fetchOpenMeteoJson('https://example.test/a')).rejects.toThrow(
      'Open-Meteo gave no answer',
    );
    client.advance(20 * 60 * 1000);
    await expect(client.fetchOpenMeteoJson('https://example.test/b')).rejects.toThrow(
      'Open-Meteo gave no answer',
    );
    expect(client.urls).toHaveLength(1);
    // 12:30 + 30 min to the hour + a minute's slack.
    client.advance(11 * 60 * 1000 - 1);
    await expect(client.fetchOpenMeteoJson('https://example.test/c')).rejects.toThrow(
      'Open-Meteo gave no answer',
    );
    expect(client.urls).toHaveLength(1);
    client.advance(1);
    await expect(client.fetchOpenMeteoJson('https://example.test/c')).resolves.toEqual({ ok: 2 });
  });

  it('does not repeat a request the service refused', async () => {
    const client = fakeClient([{ error: true, reason: 'Date out of range' }], 400);
    await expect(client.fetchOpenMeteoJson('https://example.test/a')).rejects.toThrow(
      'Open-Meteo gave no answer',
    );
    expect(client.urls).toHaveLength(1);
  });

  it('holds off a request that outlasted its retries, then sends it again', async () => {
    const failing = { error: true, reason: 'Something broke' };
    const client = fakeClient([...Array(10).fill(failing), { ok: 1 }]);
    const ask = () => client.fetchOpenMeteoJson('https://example.test/a');
    await expect(ask()).rejects.toThrow('Open-Meteo gave no answer');
    await expect(ask()).rejects.toThrow('Open-Meteo gave no answer');
    expect(client.urls).toHaveLength(10);
    client.advance(60 * 1000);
    await expect(ask()).resolves.toEqual({ ok: 1 });
  });

  it('retries a failing server that sends no JSON', async () => {
    const answers = [new Response('<html>', { status: 502 }), new Response('{"ok":1}')];
    const client = createOpenMeteoClient({
      fetch: async () => answers.shift() as Response,
      now: () => 0,
      sleep: async () => {},
    });
    await expect(client.fetchOpenMeteoJson('https://example.test/a')).resolves.toEqual({ ok: 1 });
  });

  it('takes an unreadable page as no answer', async () => {
    const client = createOpenMeteoClient({
      fetch: async () => new Response('<html>Sign in</html>'),
      now: () => 0,
      sleep: async () => {},
    });
    await expect(client.fetchOpenMeteoJson('https://example.test/a')).rejects.toThrow(
      'Open-Meteo gave no answer',
    );
  });

  // A client whose fetch answers from `answer`, on a clock that stands still.
  const clientFor = (answer: (url: string) => Response) => {
    const urls: string[] = [];
    const client = createOpenMeteoClient({
      fetch: async (url) => {
        urls.push(String(url));
        return answer(String(url));
      },
      now: () => 0,
      sleep: async () => {},
    });
    return { ...client, urls };
  };

  it('gives a failing host a few tries, then asks it nothing more, others as usual', async () => {
    const client = clientFor((url) =>
      url.startsWith('https://down.test')
        ? new Response('<html>', { status: 502 })
        : new Response('{"ok":1}'),
    );
    const queued = ['https://down.test/a', 'https://down.test/b'].map((url) =>
      expect(client.fetchOpenMeteoJson(url)).rejects.toThrow('Open-Meteo gave no answer'),
    );
    await expect(client.fetchOpenMeteoJson('https://up.test/a')).resolves.toEqual({ ok: 1 });
    await Promise.all(queued);
    expect(client.urls.filter((u) => u.includes('down.test'))).toEqual(
      Array(4).fill('https://down.test/a'),
    );
  });

  it('holds a refused request, but not the rest of its host', async () => {
    const client = clientFor((url) =>
      url.endsWith('/bad')
        ? new Response('{"error":true}', { status: 400 })
        : new Response('{"ok":1}'),
    );
    const bad = () => client.fetchOpenMeteoJson('https://example.test/bad');
    await expect(bad()).rejects.toThrow('Open-Meteo gave no answer');
    await expect(bad()).rejects.toThrow('Open-Meteo gave no answer');
    await expect(client.fetchOpenMeteoJson('https://example.test/ok')).resolves.toEqual({ ok: 1 });
    expect(client.urls).toHaveLength(2);
  });

  it('reports a signal lost mid-answer as no signal', async () => {
    const client = clientFor(
      () =>
        ({
          status: 200,
          ok: true,
          json: async () => {
            throw new TypeError('network error');
          },
        }) as unknown as Response,
    );
    await expect(client.fetchOpenMeteoJson('https://example.test/a')).rejects.toThrow(TypeError);
  });
});
