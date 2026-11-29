import { beforeEach, describe, expect, it } from 'vitest';
import { checkForUpdate, compareVersions, newestUpdate } from '../src/lib/updates';
import { apkUrl } from '../src/lib/apkUpdate';
import { notificationsT } from '../src/lib/store';
import { freshDb } from './helpers';

const release = (tag: string, extra: Record<string, unknown> = {}) =>
  (async () => new Response(JSON.stringify({ tag_name: tag, html_url: `https://example.test/${tag}`, body: '## What\'s new\n- Life tracker', ...extra }), { status: 200 })) as unknown as typeof fetch;

beforeEach(async () => {
  await freshDb();
});

describe('update check', () => {
  it('compares dotted versions, with or without a leading v', () => {
    expect(compareVersions('v0.9.0', '0.8.1.0')).toBeGreaterThan(0);
    expect(compareVersions('0.8.1.0', '0.8.1')).toBe(0);
    expect(compareVersions('0.8.1.1', '0.8.1.0')).toBeGreaterThan(0);
    expect(compareVersions('0.8.0', 'v0.8.1.0')).toBeLessThan(0);
  });

  it('adds one inbox notice for a newer release, and none for the same or an older one', async () => {
    expect(await checkForUpdate({ force: true, fetcher: release('v0.8.1.0'), current: '0.8.1.0' })).toBeNull();
    expect(await checkForUpdate({ force: true, fetcher: release('v0.9.0'), current: '0.8.1.0' })).toBe('0.9.0');
    expect(await checkForUpdate({ force: true, fetcher: release('v0.9.0'), current: '0.8.1.0' })).toBe('0.9.0');
    const notes = notificationsT.all().filter((n) => n.kind === 'update');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ version: '0.9.0', url: 'https://example.test/v0.9.0', read: false });
  });

  it('knows the newest version still to install, and where its APK is', () => {
    const u = (version: string) => ({ kind: 'update' as const, version });
    expect(newestUpdate([u('0.9.1.0'), u('0.9.2.0'), { kind: 'below' }], '0.9.1.0')).toBe('0.9.2.0');
    expect(newestUpdate([u('0.9.1.0')], '0.9.1.0')).toBeNull();
    expect(apkUrl('0.9.2.0')).toBe('https://github.com/balogconnor-design/the-grimoire/releases/download/v0.9.2.0/the-grimoire-0.9.2.0.apk');
  });

  it('ignores drafts and pre-releases', async () => {
    expect(await checkForUpdate({ force: true, fetcher: release('v2.0.0', { prerelease: true }), current: '0.8.1.0' })).toBeNull();
    expect(notificationsT.all()).toEqual([]);
  });
});
