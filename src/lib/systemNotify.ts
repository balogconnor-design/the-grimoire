// System notifications for watchlist alerts: the phone's notification shade in the Android app, the
// browser's notifications on the website. Opt-in (Settings → Notifications), on top of the in-app inbox.
// There's no server, so these only appear when a check runs, which is while the app is open.
import type { AlertKind, AppNotification } from '../types';
import { isNativeApp } from './device';
import { formatUSD } from './rules';
import { getSettings } from './store';

export const KIND_LABEL: Record<AlertKind, string> = { below: '▼ Price at or below your target', above: '▲ Price at or above your target', printing: '★ New printing', update: '⬆ Update available' };

/** The one-line detail under the card name, in the inbox and in system notifications. */
export function notificationDetail(n: Pick<AppNotification, 'kind' | 'notes' | 'setName' | 'setCode' | 'oldPrice' | 'newPrice' | 'target'>) {
  if (n.kind === 'update') return n.notes ? n.notes.split('\n').find((l) => l.trim())?.replace(/^[#*\-\s]+/, '') ?? 'See what\'s new' : 'Download it from the release page';
  if (n.kind === 'printing') return `${n.setName ?? 'New set'}${n.setCode ? ` (${n.setCode.toUpperCase()})` : ''}`;
  const was = n.oldPrice != null && n.oldPrice !== n.newPrice ? `${formatUSD(n.oldPrice)} → ` : '';
  return `${was}${formatUSD(n.newPrice)} · target ${formatUSD(n.target)}`;
}

/** Title and body of a system notification. */
export function systemText(n: Parameters<typeof notificationDetail>[0] & { cardName: string }) {
  const title = n.kind === 'below' ? `▼ ${n.cardName} hit your target` : n.kind === 'above' ? `▲ ${n.cardName} rose to your target` : n.kind === 'printing' ? `★ New printing of ${n.cardName}` : `⬆ ${n.cardName}`;
  return { title, body: notificationDetail(n) };
}

/** What to show for a batch of new alerts: one each, or a single summary for a big batch (no wall of notifications). */
export function systemMessages(notes: Parameters<typeof systemText>[0][]) {
  if (notes.length <= 3) return notes.map(systemText);
  return [{ title: `${notes.length} new watchlist alerts`, body: `${notes.slice(0, 3).map((n) => n.cardName).join(', ')} and ${notes.length - 3} more` }];
}

export type Permission = 'granted' | 'denied' | 'prompt' | 'unsupported';

async function native() {
  return (await import('@capacitor/local-notifications')).LocalNotifications;
}

const webSupported = () => typeof window !== 'undefined' && 'Notification' in window;

/** Whether the device lets the app show notifications, without asking. */
export async function notificationPermission(): Promise<Permission> {
  try {
    if (isNativeApp()) {
      const { display } = await (await native()).checkPermissions();
      return display === 'granted' ? 'granted' : display === 'denied' ? 'denied' : 'prompt';
    }
    if (!webSupported()) return 'unsupported';
    return Notification.permission === 'default' ? 'prompt' : Notification.permission;
  } catch {
    return 'unsupported';
  }
}

/** Ask for permission (Android 13+ and browsers show their own prompt; once denied, only the device settings can undo it). */
export async function requestNotificationPermission(): Promise<Permission> {
  try {
    if (isNativeApp()) {
      const { display } = await (await native()).requestPermissions();
      return display === 'granted' ? 'granted' : display === 'denied' ? 'denied' : 'prompt';
    }
    if (!webSupported()) return 'unsupported';
    const p = await Notification.requestPermission();
    return p === 'default' ? 'prompt' : p;
  } catch {
    return 'unsupported';
  }
}

/** Ask the header bell to open the inbox (a tapped system notification lands there). */
export const OPEN_INBOX_EVENT = 'grimoire:open-inbox';
const openInbox = () => window.dispatchEvent(new Event(OPEN_INBOX_EVENT));

// Android notification ids are 32-bit ints; seconds since 2026 plus an index stays unique and in range for decades.
let nextId = Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 1000);

/**
 * Show new alerts as system notifications, when turned on and allowed. Never throws: the inbox
 * already has them, so a failure here only loses the extra heads-up.
 */
export async function showSystemNotifications(notes: Parameters<typeof systemText>[0][]) {
  if (!notes.length || getSettings().systemNotifications !== true) return;
  try {
    if ((await notificationPermission()) !== 'granted') return;
    const shown = systemMessages(notes);
    if (isNativeApp()) {
      await (await native()).schedule({ notifications: shown.map((s) => ({ id: nextId++, title: s.title, body: s.body })) });
      return;
    }
    for (const s of shown) {
      const options = { body: s.body, icon: '/icons/icon-192.png', tag: `grimoire-${nextId++}` };
      try {
        const n = new Notification(s.title, options);
        n.onclick = () => { window.focus(); openInbox(); n.close(); };
      } catch {
        // Android browsers only allow notifications through the service worker (public/sw-notify.js handles the tap).
        const reg = await navigator.serviceWorker?.getRegistration();
        await reg?.showNotification(s.title, options);
      }
    }
  } catch { /* the inbox still has them */ }
}

/** Android app: a tapped notification opens the inbox (also when it started the app). */
export function listenForNotificationTaps() {
  if (!isNativeApp()) return;
  void native().then((ln) => ln.addListener('localNotificationActionPerformed', () => openInbox())).catch(() => undefined);
}
