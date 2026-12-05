import { describe, expect, it } from 'vitest';
import { installPortableUpdate, portableZipUrl } from '../src/lib/portableUpdate';

const answer = (status: number, body: string, type = 'application/json') =>
  (async () => new Response(body, { status, headers: { 'Content-Type': type } })) as unknown as typeof fetch;

describe('portable self-update', () => {
  it('points at the zip the release workflow attaches', () => {
    expect(portableZipUrl('0.9.6.0')).toBe('https://github.com/balogconnor-design/the-grimoire/releases/download/v0.9.6.0/the-grimoire-0.9.6.0-portable.zip');
  });

  it('sends the version with the header the launcher requires', async () => {
    let sent: RequestInit | undefined;
    const fetcher = (async (_url: string, init?: RequestInit) => {
      sent = init;
      return new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch;
    await installPortableUpdate('0.9.6.0', fetcher);
    expect(sent?.method).toBe('POST');
    expect((sent?.headers as Record<string, string>)['X-Grimoire-Update']).toBe('1');
    expect(JSON.parse(String(sent?.body))).toEqual({ version: '0.9.6.0' });
  });

  it("passes on the launcher's error message", async () => {
    await expect(installPortableUpdate('0.9.6.0', answer(500, '{"ok":false,"error":"Version 0.9.6.0 has no portable download."}')))
      .rejects.toThrow('has no portable download');
  });

  it('explains when the launcher is too old to update itself', async () => {
    await expect(installPortableUpdate('0.9.6.0', answer(200, '<!doctype html>', 'text/html; charset=utf-8'))).rejects.toThrow('too old');
  });

  it('explains when the launcher is not running', async () => {
    const down = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    await expect(installPortableUpdate('0.9.6.0', down)).rejects.toThrow('launcher');
  });
});
