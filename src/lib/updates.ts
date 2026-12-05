// Android app and portable Windows app: look for a newer release on GitHub and put an "Update available"
// notice in the inbox. The website never needs this: its service worker picks up each deploy by itself.

import { updatesInApp } from './device';
import { getSettings, notificationsT, setSettings } from './store';
import type { AppNotification } from '../types';

export const RELEASES_API = 'https://api.github.com/repos/balogconnor-design/the-grimoire/releases/latest';
export const RELEASES_PAGE = 'https://github.com/balogconnor-design/the-grimoire/releases/latest';
const CHECK_EVERY = 24 * 60 * 60 * 1000;

/** Compare dotted versions ("0.8.1.0" vs "v0.9.0"): positive when a is newer. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => v.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const x = parse(a), y = parse(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

interface Release { tag_name: string; html_url: string; body?: string | null; draft?: boolean; prerelease?: boolean }

/**
 * Check once a day (or now, with `force`). Adds one notification per new version. Returns the newer
 * version, or null. `fetcher` is replaceable in tests.
 */
export async function checkForUpdate({ force = false, fetcher = fetch, current = __APP_VERSION__ } = {}): Promise<string | null> {
  const s = getSettings();
  if (!force && (s.checkUpdates === false || Date.now() - (s.lastUpdateCheck ?? 0) < CHECK_EVERY)) return null;
  const res = await fetcher(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const r = (await res.json()) as Release;
  setSettings({ lastUpdateCheck: Date.now() });
  if (r.draft || r.prerelease || compareVersions(r.tag_name, current) <= 0) return null;
  const version = r.tag_name.replace(/^v/i, '');
  if (!notificationsT.all().some((n) => n.kind === 'update' && n.version === version)) {
    const now = Date.now();
    await notificationsT.put({
      id: `update-${version}`, kind: 'update', watchId: '', cardId: '', cardName: `The Grimoire ${version}`,
      version, url: r.html_url || RELEASES_PAGE, notes: (r.body ?? '').slice(0, 600), read: false, createdAt: now, updatedAt: now,
    }, false);
  }
  return version;
}

/** The newest version that update notices know of, if it's newer than this app (else null). */
export function newestUpdate(list: Pick<AppNotification, 'kind' | 'version'>[], current = __APP_VERSION__): string | null {
  let best: string | null = null;
  for (const n of list) if (n.kind === 'update' && n.version && compareVersions(n.version, best ?? current) > 0) best = n.version;
  return best;
}

/** On launch in the Android or portable app (quietly: no network, no notice). */
export function startUpdateChecks() {
  if (!updatesInApp()) return;
  void checkForUpdate().catch(() => undefined);
  // Phones keep the app in the background for days: check again on coming back (still at most once a day).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkForUpdate().catch(() => undefined);
  });
}
