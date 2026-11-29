import { useState } from 'react';
import { CardModal } from './CardModal';
import { Modal } from './Modal';
import { alertOn, KEEP_NOTIFICATIONS_DAYS } from '../lib/alerts';
import { formatUSD } from '../lib/rules';
import { getCollection } from '../lib/scryfall';
import { notificationsT, setSettings, useSettings, watchT, type Settings } from '../lib/store';
import type { AlertKind, AppNotification, Card } from '../types';

const KIND_LABEL: Record<AlertKind, string> = { below: '▼ Price at or below your target', above: '▲ Price at or above your target', printing: '★ New printing', update: '⬆ Update available' };

/** The global alert switches. Settings → Notifications and the watchlist both show this, on the same settings. */
export function AlertToggles({ compact }: { compact?: boolean }) {
  const s = useSettings();
  const all = s.alertsAll !== false;
  const one = (key: keyof Settings, kind: AlertKind, label: string) => (
    <label className={compact ? 'radio small' : 'settings-row settings-toggle'}>
      <input type="checkbox" checked={alertOn(kind, { ...s, alertsAll: true })} disabled={!all} onChange={(e) => setSettings({ [key]: e.target.checked })} />
      <span>{compact ? label : <b>{label}</b>}</span>
    </label>
  );
  return (
    <div className={compact ? 'alert-toggles compact' : 'alert-toggles'} role="group" aria-label="Watchlist alerts">
      <label className={compact ? 'radio small' : 'settings-row settings-toggle'}>
        <input type="checkbox" checked={all} onChange={(e) => setSettings({ alertsAll: e.target.checked })} />
        <span>{compact ? <b>Alerts</b> : <><b>All watchlist alerts</b><span className="muted small settings-help">Off stops every new alert; existing ones stay in the inbox.</span></>}</span>
      </label>
      {one('alertBelow', 'below', 'Price drops to target')}
      {one('alertAbove', 'above', 'Price rises to target')}
      {one('alertPrinting', 'printing', 'New printings')}
    </div>
  );
}

function detail(n: AppNotification) {
  if (n.kind === 'update') return n.notes ? n.notes.split('\n').find((l) => l.trim())?.replace(/^[#*\-\s]+/, '') ?? 'See what\'s new' : 'Download it from the release page';
  if (n.kind === 'printing') return `${n.setName ?? 'New set'}${n.setCode ? ` (${n.setCode.toUpperCase()})` : ''}`;
  const was = n.oldPrice != null && n.oldPrice !== n.newPrice ? `${formatUSD(n.oldPrice)} → ` : '';
  return `${was}${formatUSD(n.newPrice)} · target ${formatUSD(n.target)}`;
}

const when = (t: number) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Bell in the header with the unread count; opens the inbox. */
export function InboxBell() {
  const list = notificationsT.useAll();
  const [open, setOpen] = useState(false);
  const unread = list.filter((n) => !n.read).length;
  return (
    <>
      <button className={`icon-btn bell-btn ${open ? 'on' : ''}`} onClick={() => setOpen(true)} title="Notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
        🔔{unread > 0 && <span className="bell-badge" aria-hidden>{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && <InboxModal onClose={() => setOpen(false)} />}
    </>
  );
}

function InboxModal({ onClose }: { onClose: () => void }) {
  const list = notificationsT.useAll();
  const [viewing, setViewing] = useState<Card | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const setRead = (n: AppNotification, read: boolean) => void notificationsT.put({ ...n, read }, false).catch(() => undefined);

  const openCard = async (n: AppNotification) => {
    if (!n.read) setRead(n, true);
    // An update opens its release page (in the browser, outside the app) to download the new APK.
    if (n.kind === 'update') { if (n.url) window.open(n.url, '_blank', 'noopener'); return; }
    const watched = watchT.all().find((w) => w.card.id === n.cardId)?.card;
    if (watched) { setViewing(watched); return; }
    try {
      const { found } = await getCollection([{ id: n.cardId }]);
      if (found[0]) setViewing(found[0]);
    } catch { /* offline: nothing to open */ }
  };

  return (
    <Modal onClose={onClose} title="Notifications">
      <div className="inbox">
        <div className="inbox-tools">
          <span className="muted small">{list.length ? `${list.filter((n) => !n.read).length} unread · kept ${KEEP_NOTIFICATIONS_DAYS} days` : ''}</span>
          <button className="link-btn small" onClick={() => void notificationsT.putMany(list.filter((n) => !n.read).map((n) => ({ ...n, read: true })), false)} disabled={!list.some((n) => !n.read)}>Mark all read</button>
          {confirmClear ? (
            <span className="row-actions">
              <button className="btn btn-sm btn-danger" onClick={() => { void notificationsT.replaceAll([]); setConfirmClear(false); }}>Clear all</button>
              <button className="btn btn-sm btn-ghost" onClick={() => setConfirmClear(false)}>Keep</button>
            </span>
          ) : <button className="link-btn small" onClick={() => setConfirmClear(true)} disabled={!list.length}>Clear all</button>}
        </div>
        {list.length === 0 ? (
          <p className="empty">No notifications. Set targets on watchlist cards (Collection → Watchlist) to hear when prices reach them, or when a new printing comes out.</p>
        ) : (
          <ul className="inbox-list">
            {list.map((n) => (
              <li key={n.id} className={`inbox-item ${n.read ? '' : 'unread'}`}>
                <button className="inbox-open" onClick={() => void openCard(n)}>
                  {n.image && <img src={n.image} alt="" className="inv-thumb" loading="lazy" />}
                  <span className="inbox-text">
                    <span className={`inbox-kind kind-${n.kind}`}>{KIND_LABEL[n.kind]}</span>
                    <b className="truncate">{n.cardName}</b>
                    <span className="small">{detail(n)}</span>
                    <span className="muted tiny-label">{when(n.createdAt)}</span>
                  </span>
                </button>
                <span className="inbox-actions">
                  <button className="icon-btn sm" title={n.read ? 'Mark unread' : 'Mark read'} aria-label={n.read ? 'Mark unread' : 'Mark read'} onClick={() => setRead(n, !n.read)}>{n.read ? '○' : '●'}</button>
                  <button className="icon-btn sm danger" title="Delete" aria-label="Delete notification" onClick={() => void notificationsT.remove(n.id)}>🗑</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {viewing && <CardModal card={viewing} onClose={() => setViewing(null)} />}
    </Modal>
  );
}
