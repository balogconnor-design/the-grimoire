import { useEffect, useState } from 'react';
import { CardModal } from './CardModal';
import { Modal } from './Modal';
import { alertOn, KEEP_NOTIFICATIONS_DAYS } from '../lib/alerts';
import { getCollection } from '../lib/scryfall';
import { KIND_LABEL, notificationDetail, OPEN_INBOX_EVENT } from '../lib/systemNotify';
import { updatesInApp } from '../lib/device';
import { compareVersions } from '../lib/updates';
import { UpdateInstall } from './UpdateInstall';
import { collectionT, notificationsT, setSettings, useSettings, watchT, type Settings } from '../lib/store';
import type { AlertKind, AppNotification, Card } from '../types';
import { BellIcon, CircleIcon, TrashIcon, DotIcon } from './icons';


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
    <div className={compact ? 'alert-toggles compact' : 'alert-toggles'} role="group" aria-label="Price alerts">
      <label className={compact ? 'radio small' : 'settings-row settings-toggle'}>
        <input type="checkbox" checked={all} onChange={(e) => setSettings({ alertsAll: e.target.checked })} />
        <span>{compact ? <b>Alerts</b> : <><b>All price alerts</b><span className="muted small settings-help">Watchlist cards and collection lots. Off stops every new alert; existing ones stay in the inbox.</span></>}</span>
      </label>
      {one('alertBelow', 'below', 'Price drops to target')}
      {one('alertAbove', 'above', 'Price rises to target')}
      {one('alertPrinting', 'printing', 'New printings')}
    </div>
  );
}

const when = (t: number) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Bell in the header with the unread count; opens the inbox. */
export function InboxBell() {
  const list = notificationsT.useAll();
  const [open, setOpen] = useState(false);
  const unread = list.filter((n) => !n.read).length;
  // A tapped phone / browser notification opens the inbox.
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_INBOX_EVENT, show);
    return () => window.removeEventListener(OPEN_INBOX_EVENT, show);
  }, []);
  return (
    <>
      <button className={`icon-btn bell-btn ${open ? 'on' : ''}`} onClick={() => setOpen(true)} title="Notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
        <BellIcon />{unread > 0 && <span className="bell-badge" aria-hidden>{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && <InboxModal onClose={() => setOpen(false)} />}
    </>
  );
}

function InboxModal({ onClose }: { onClose: () => void }) {
  const list = notificationsT.useAll();
  const [viewing, setViewing] = useState<Card | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [updating, setUpdating] = useState<AppNotification | null>(null);
  const setRead = (n: AppNotification, read: boolean) => void notificationsT.put({ ...n, read }, false).catch(() => undefined);

  const openCard = async (n: AppNotification) => {
    if (!n.read) setRead(n, true);
    // An update not yet installed offers to download and install it; otherwise the release page (in the browser).
    if (n.kind === 'update') {
      if (updatesInApp() && n.version && compareVersions(n.version, __APP_VERSION__) > 0) setUpdating(n);
      else if (n.url) window.open(n.url, '_blank', 'noopener');
      return;
    }
    const known = (n.lotId ? collectionT.get(n.lotId)?.card : undefined)
      ?? watchT.all().find((w) => w.card.id === n.cardId)?.card
      ?? collectionT.all().find((i) => i.card.id === n.cardId)?.card;
    if (known) { setViewing(known); return; }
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
          <p className="empty">No notifications. Set targets on watchlist cards (Collection → Watchlist) or price alerts on cards you own (open a lot in Collection → Inventory) to hear when prices reach them, or when a new printing comes out.</p>
        ) : (
          <ul className="inbox-list">
            {list.map((n) => (
              <li key={n.id} className={`inbox-item ${n.read ? '' : 'unread'}`}>
                <button className="inbox-open" onClick={() => void openCard(n)}>
                  {n.image && <img src={n.image} alt="" className="inv-thumb" loading="lazy" />}
                  <span className="inbox-text">
                    <span className={`inbox-kind kind-${n.kind}`}>{KIND_LABEL[n.kind]}</span>
                    <b className="truncate">{n.cardName}</b>
                    <span className="small">{notificationDetail(n)}</span>
                    <span className="muted tiny-label">{when(n.createdAt)}</span>
                  </span>
                </button>
                <span className="inbox-actions">
                  <button className="icon-btn sm" title={n.read ? 'Mark unread' : 'Mark read'} aria-label={n.read ? 'Mark unread' : 'Mark read'} onClick={() => setRead(n, !n.read)}>{n.read ? <CircleIcon /> : <DotIcon />}</button>
                  <button className="icon-btn sm danger" title="Delete" aria-label="Delete notification" onClick={() => void notificationsT.remove(n.id)}><TrashIcon /></button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {viewing && <CardModal card={viewing} onClose={() => setViewing(null)} />}
      {updating?.version && (
        <Modal onClose={() => setUpdating(null)} title={`Update to ${updating.version}`}>
          {updating.notes && <pre className="update-notes small">{updating.notes}</pre>}
          <UpdateInstall version={updating.version} />
        </Modal>
      )}
    </Modal>
  );
}
