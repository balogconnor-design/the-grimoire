import { afterEach, describe, expect, it, vi } from 'vitest';
import { getNamed, retryAfterMs, ScryfallError } from '../src/lib/scryfall';

const card = { object: 'card', id: 'sol', oracle_id: 'o-sol', name: 'Sol Ring', cmc: 1 };
const ok = () => new Response(JSON.stringify(card), { status: 200 });
const tooMany = (retryAfter?: string) =>
  new Response(JSON.stringify({ details: 'Too many requests' }), {
    status: 429,
    headers: retryAfter ? { 'Retry-After': retryAfter } : {},
  });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('retryAfterMs', () => {
  it('reads seconds, an HTTP date, or falls back to 1 second', () => {
    expect(retryAfterMs('2')).toBe(2000);
    expect(retryAfterMs('0')).toBe(0);
    expect(retryAfterMs(null)).toBe(1000);
    expect(retryAfterMs('nonsense')).toBe(1000);
    const now = Date.parse('2026-11-29T12:00:00Z');
    expect(retryAfterMs('Sun, 29 Nov 2026 12:00:05 GMT', now)).toBe(5000);
    expect(retryAfterMs('Sun, 29 Nov 2026 11:59:00 GMT', now)).toBe(0);
  });
});

describe('Scryfall 429 retry', () => {
  it('waits the Retry-After time, then retries once and succeeds', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockResolvedValueOnce(tooMany('2')).mockResolvedValueOnce(ok());
    vi.stubGlobal('fetch', fetch);
    const result = getNamed('Sol Ring');
    await vi.advanceTimersByTimeAsync(1500);
    expect(fetch).toHaveBeenCalledTimes(1); // still waiting
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toMatchObject({ name: 'Sol Ring' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('gives up after one retry', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockResolvedValue(tooMany('1'));
    vi.stubGlobal('fetch', fetch);
    const result = getNamed('Sol Ring').catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(10_000); // generous: the throttle remembers the last test's request time
    const error = await result;
    expect(error).toBeInstanceOf(ScryfallError);
    expect((error as ScryfallError).status).toBe(429);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('does not wait out a very long Retry-After', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockResolvedValue(tooMany('120'));
    vi.stubGlobal('fetch', fetch);
    const result = getNamed('Sol Ring').catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(15_000); // less than the 120 s asked for
    expect(await result).toMatchObject({ status: 429 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
