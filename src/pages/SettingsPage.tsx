import { useEffect, useState, type ReactNode } from 'react';
import { BackupModal } from '../components/BackupModal';
import { ScryfallTagsModal } from '../components/ScryfallTagSettings';
import { FORMATS } from '../lib/formats';
import { AlertToggles } from '../components/Inbox';
import { CHECK_EVERY, KEEP_NOTIFICATIONS_DAYS, runAlertCheck, simulateCrossing } from '../lib/alerts';
import { isNativeApp, isPortable, updatesInApp } from '../lib/device';
import { useScreen, type LayoutTier } from '../lib/screen';
import { notificationPermission, requestNotificationPermission, type Permission } from '../lib/systemNotify';
import { checkForUpdate, newestUpdate, RELEASES_PAGE } from '../lib/updates';
import { notificationsT, setSettings, useSettings, type Settings } from '../lib/store';
import { UpdateInstall } from '../components/UpdateInstall';
import { LifeNumberStyle } from '../components/LifeNumberStyle';
import { COLOR_LABELS, contrastChecks, resolveTheme, THEME_PRESETS, type ThemeColors } from '../lib/themes';
import { BellIcon, CheckIcon, MenuIcon, WarnIcon } from '../components/icons';

/**
 * Settings, Grimoire-wide. Everything here reads and writes the one settings record in the store
 * (useSettings / setSettings), so a change shows everywhere at once, in every open tab.
 * To add a section, add an entry to SECTIONS.
 */
const SECTIONS: { id: string; title: string; Body: () => ReactNode }[] = [
  { id: 'appearance', title: 'Appearance', Body: Appearance },
  { id: 'decks', title: 'Decks', Body: Decks },
  { id: 'collection', title: 'Collection', Body: Collection },
  { id: 'life', title: 'Life tracker', Body: LifeTracker },
  { id: 'notifications', title: 'Notifications', Body: Notifications },
  { id: 'updates', title: 'Updates', Body: Updates },
  { id: 'data-sources', title: 'Card data', Body: DataSources },
  { id: 'backup', title: 'Backup', Body: Backup },
  { id: 'screen', title: 'Screen', Body: Screen },
];

export function SettingsPage() {
  const jump = (id: string) => document.getElementById(`settings-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <div className="settings-page">
      <h1>Settings</h1>
      <nav className="settings-nav" aria-label="Settings sections">
        {SECTIONS.map((s) => <button key={s.id} className="chip" onClick={() => jump(s.id)}>{s.title}</button>)}
      </nav>
      {SECTIONS.map(({ id, title, Body }) => (
        <section key={id} id={`settings-${id}`} className="panel settings-section" aria-labelledby={`settings-${id}-title`}>
          <h2 id={`settings-${id}-title`}>{title}</h2>
          <Body />
        </section>
      ))}
    </div>
  );
}

function Toggle({ checked, onChange, label, help }: { checked: boolean; onChange: (on: boolean) => void; label: string; help?: ReactNode }) {
  return (
    <label className="settings-row settings-toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span><b>{label}</b>{help && <span className="muted small settings-help">{help}</span>}</span>
    </label>
  );
}

// ---------- Appearance ----------

function Appearance() {
  const settings = useSettings();
  const { preset, colors, custom } = resolveTheme(settings.theme);
  const checks = contrastChecks(colors, preset.base);
  const failing = checks.filter((c) => !c.ok);
  const pick = (id: string) => setSettings({ theme: { preset: id } });
  const setColor = (k: keyof ThemeColors, v: string) =>
    setSettings({ theme: { preset: preset.id, custom: { ...(settings.theme?.custom ?? {}), [k]: v } } });

  return (
    <>
      <div className="theme-presets" role="radiogroup" aria-label="Theme">
        {THEME_PRESETS.map((p) => (
          <button
            key={p.id} role="radio" aria-checked={p.id === preset.id}
            className={`theme-preset ${p.id === preset.id ? 'on' : ''}`} onClick={() => pick(p.id)}
            style={{ background: p.colors.bg, color: p.colors.text, borderColor: p.id === preset.id ? p.colors.accent : undefined }}
          >
            <span className="theme-preset-swatch" style={{ background: p.colors.panel }}>
              <span style={{ background: p.colors.accent }} />
            </span>
            {p.name}
          </button>
        ))}
      </div>

      <h3 className="settings-sub">Custom colors</h3>
      <p className="muted small">Change any of the four key colors of the theme above. Text and badges over card art always stay as they are.</p>
      <div className="theme-colors">
        {(Object.keys(COLOR_LABELS) as (keyof ThemeColors)[]).map((k) => (
          <label key={k} className="theme-color">
            <input type="color" value={colors[k]} onChange={(e) => setColor(k, e.target.value)} aria-label={`${COLOR_LABELS[k]} color`} />
            <span>{COLOR_LABELS[k]}<span className="muted tiny-label">{colors[k]}</span></span>
          </label>
        ))}
      </div>
      {custom && <button className="btn btn-sm" onClick={() => pick(preset.id)}>Reset to {preset.name}</button>}

      <div className={`contrast-report ${failing.length ? 'warn' : ''}`} role="status">
        {failing.length ? (
          <p><b><WarnIcon /> Some text may be hard to read.</b> These fall below the WCAG AA contrast of 4.5:1:</p>
        ) : (
          <p className="muted small"><CheckIcon /> Every text color meets WCAG AA contrast (4.5:1).</p>
        )}
        {failing.length > 0 && (
          <ul className="small">
            {failing.map((c) => <li key={c.label}>{c.label}: {c.ratio.toFixed(1)}:1</li>)}
          </ul>
        )}
      </div>
    </>
  );
}

// ---------- Decks ----------

function Decks() {
  const settings = useSettings();
  const groups = [...new Set(FORMATS.map((f) => f.group))];
  return (
    <>
      <label className="settings-row">
        <span><b>Default format</b><span className="muted small settings-help">Picked first when you create or import a deck.</span></span>
        <select className="input input-sm" value={settings.defaultFormat ?? 'commander'} onChange={(e) => setSettings({ defaultFormat: e.target.value })} aria-label="Default format">
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {FORMATS.filter((f) => f.group === g).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <Toggle checked={settings.deckColumns !== false} onChange={(on) => setSettings({ deckColumns: on })}
        label="Columns in wide deck lists"
        help="In List view, a wide deck list lays its groups out in 2 to 4 columns (more on wider screens). The columns button on the deck page switches it for that visit." />
    </>
  );
}

// ---------- Collection ----------

function Collection() {
  const settings = useSettings();
  const set = (patch: Partial<Settings>) => setSettings(patch);
  return (
    <>
      <Toggle
        checked={settings.conditionAdjust} onChange={(on) => set({ conditionAdjust: on })} label="Adjust values for condition"
        help="Collection values are an estimate that takes off for played cards, instead of the near-mint market price."
      />
      <div className="settings-row">
        <span><b>Buy list: cards shared by several decks</b><span className="muted small settings-help">Buy enough to build every deck at once, or just enough for the deck that needs the most.</span></span>
        <div className="status-toggle" role="radiogroup" aria-label="Buy list: cards shared by several decks">
          <button className={`seg ${settings.buyListMode === 'sum' ? 'on' : ''}`} role="radio" aria-checked={settings.buyListMode === 'sum'} onClick={() => set({ buyListMode: 'sum' })}>All decks at once</button>
          <button className={`seg ${settings.buyListMode === 'max' ? 'on' : ''}`} role="radio" aria-checked={settings.buyListMode === 'max'} onClick={() => set({ buyListMode: 'max' })}>One deck at a time</button>
        </div>
      </div>
      <Toggle checked={settings.ignoreBasics} onChange={(on) => set({ ignoreBasics: on })} label="Leave basic lands off the buy list" />
    </>
  );
}

// ---------- Life tracker ----------

function LifeTracker() {
  const settings = useSettings();
  const life = settings.lifeStartingLife ?? 40;
  const players = settings.lifePlayers ?? 4;
  return (
    <>
      <label className="settings-row">
        <span><b>Starting life</b><span className="muted small settings-help">For a new game. 20, 30 and 40 are also one tap away when setting up a game.</span></span>
        <input
          className="input input-sm life-custom" type="number" min={1} max={999} defaultValue={life} aria-label="Starting life"
          onChange={(e) => { const n = Math.round(Number(e.target.value)); if (n >= 1 && n <= 999) setSettings({ lifeStartingLife: n }); }}
        />
      </label>
      <label className="settings-row">
        <span><b>Players</b><span className="muted small settings-help">How many players a new game starts with.</span></span>
        <select className="input input-sm" value={players} onChange={(e) => setSettings({ lifePlayers: Number(e.target.value) })} aria-label="Players">
          {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n === 1 ? '1 (just me)' : n}</option>)}
        </select>
      </label>
      <div className="settings-row settings-block">
        <span><b>Life numbers</b><span className="muted small settings-help">Typeface and color of the life totals. Also in a game: <MenuIcon /> → Life numbers…</span></span>
        <LifeNumberStyle />
      </div>
    </>
  );
}

// ---------- Notifications ----------

/** Opt-in: alerts also go to the phone's notification shade / the browser's notifications. */
function SystemNotificationsToggle() {
  const settings = useSettings();
  const [perm, setPerm] = useState<Permission | null>(null);
  useEffect(() => { void notificationPermission().then(setPerm); }, []);
  const on = settings.systemNotifications === true;
  const where = isNativeApp() ? 'phone' : 'browser';
  const toggle = async (want: boolean) => {
    if (!want) { setSettings({ systemNotifications: false }); return; }
    const p = perm === 'granted' ? perm : await requestNotificationPermission();
    setPerm(p);
    if (p === 'granted') setSettings({ systemNotifications: true });
  };
  const help =
    perm === 'unsupported' ? `This ${where} can't show notifications.`
    : perm === 'denied' ? `Notifications are blocked for The Grimoire. Allow them in your ${isNativeApp() ? "phone's app settings" : "browser's site settings"}, then turn this on.`
    : `New alerts also appear in your ${where}'s notifications. Checks only run while the app is open, so nothing arrives once it's closed (there's no server).`;
  return (
    <label className="settings-row settings-toggle">
      <input type="checkbox" checked={on && perm === 'granted'} disabled={perm === 'unsupported' || perm === null} onChange={(e) => void toggle(e.target.checked)} />
      <span><b>Show on this {where}</b><span className="muted small settings-help">{help}</span></span>
    </label>
  );
}

function Notifications() {
  const settings = useSettings();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    setMsg('Checking your watchlist and collection alerts…');
    try {
      const n = await runAlertCheck({ force: true });
      setMsg(n ? `${n} new notification${n === 1 ? '' : 's'}. Open notifications to see them.` : 'Checked. Nothing new.');
    } catch {
      setMsg("Couldn't reach Scryfall. Try again when you're online.");
    } finally {
      setBusy(false);
    }
  };
  const simulate = async (d: 'below' | 'above') => setMsg(await simulateCrossing(d));
  return (
    <>
      <AlertToggles />
      <SystemNotificationsToggle />
      <p className="muted small">
        Alerts are checked while The Grimoire is open: when it starts and then every hour, at most every {CHECK_EVERY / 3_600_000} hours
        (Scryfall updates prices about once a day). Each alert fires once when a price crosses its target, and again only after it
        crosses back. Notifications are kept {KEEP_NOTIFICATIONS_DAYS} days. {settings.lastAlertCheck ? `Last check: ${new Date(settings.lastAlertCheck).toLocaleString()}.` : 'Not checked yet.'}
      </p>
      <div className="settings-row">
        <span><b>Check now</b><span className="muted small settings-help">Runs a check straight away, even if one ran recently.</span></span>
        <button className="btn btn-sm" onClick={() => void check()} disabled={busy}>Check now</button>
      </div>
      <details className="settings-testing">
        <summary className="small">Testing</summary>
        <p className="muted small">Pretend a watched card's price crossed its target, using the same rules as a real check.</p>
        <div className="row-actions">
          <button className="btn btn-sm" onClick={() => void simulate('below')}>Simulate a drop to target</button>
          <button className="btn btn-sm" onClick={() => void simulate('above')}>Simulate a rise to target</button>
        </div>
      </details>
      {msg && <p className="small" role="status">{msg}</p>}
    </>
  );
}

// ---------- Updates ----------

function Updates() {
  const settings = useSettings();
  const [msg, setMsg] = useState('');
  const native = updatesInApp();
  const newer = newestUpdate(notificationsT.useAll());
  const check = async () => {
    setMsg('Checking…');
    try {
      const v = await checkForUpdate({ force: true });
      setMsg(v ? `Version ${v} is available.` : `You have the latest version (${__APP_VERSION__}).`);
    } catch {
      setMsg("Couldn't reach GitHub. Try again when you're online.");
    }
  };
  if (!native) {
    return (
      <p className="muted small">
        You're on the website, version {__APP_VERSION__}. It updates itself: when a new version is out, a bar offers <b>Reload</b>.
        The Android app and the portable Windows app are on the <a href={RELEASES_PAGE} target="_blank" rel="noopener">releases page</a>.
      </p>
    );
  }
  return (
    <>
      <label className="settings-row settings-toggle">
        <input type="checkbox" checked={settings.checkUpdates !== false} onChange={(e) => setSettings({ checkUpdates: e.target.checked })} />
        <span><b>Check for new versions</b><span className="muted small settings-help">Once a day, the app asks GitHub for the latest release and tells you in <BellIcon /> when there's a newer one.</span></span>
      </label>
      <div className="settings-row">
        <span><b>Version {__APP_VERSION__}</b><span className="muted small settings-help">Updates install over this app from here or from <BellIcon />. Your data stays{isPortable() ? ' in the data folder' : ''}.</span></span>
        <button className="btn btn-sm" onClick={() => void check()}>Check now</button>
      </div>
      {msg && <p className="small" role="status">{msg}</p>}
      {newer && <UpdateInstall version={newer} />}
    </>
  );
}

// ---------- Card data ----------

function DataSources() {
  const settings = useSettings();
  const [tags, setTags] = useState(false);
  return (
    <>
      <Toggle
        checked={!!settings.edhrec} onChange={(on) => setSettings({ edhrec: on })} label="EDHREC"
        help="Salt scores and commander suggestions. Downloads public data from json.edhrec.com: the salt list (about 2 MB, once a week) and your commander's page (once a day)."
      />
      <div className="settings-row">
        <span><b>Scryfall oracle tags</b><span className="muted small settings-help">Automatic tags such as ◆ ramp and ◆ removal. {settings.scryfallTags ? 'On.' : 'Off.'}</span></span>
        <button className="btn btn-sm" onClick={() => setTags(true)}>Choose tags…</button>
      </div>
      {tags && <ScryfallTagsModal onClose={() => setTags(false)} />}
    </>
  );
}

// ---------- Backup ----------

function Backup() {
  const settings = useSettings();
  const [open, setOpen] = useState(false);
  return (
    <div className="settings-row">
      <span>
        <b>Backup and restore</b>
        <span className="muted small settings-help">
          Everything is saved only in this browser. {settings.lastBackupAt ? `Last backup: ${new Date(settings.lastBackupAt).toLocaleDateString()}.` : 'No backup yet.'}
        </span>
      </span>
      <button className="btn btn-sm btn-primary" onClick={() => setOpen(true)}>Back up or restore…</button>
      {open && <BackupModal initialTab="backup" onClose={() => setOpen(false)} />}
    </div>
  );
}

// ---------- Screen ----------

const TIER_NAMES: Record<LayoutTier, string> = {
  phone: 'Phone',
  'fold-portrait': 'Fold, upright',
  'fold-landscape': 'Fold, sideways',
  tablet: 'Tablet / small window',
  desktop: 'Desktop',
};

/** Live screen numbers as this app sees them (browsers zoom differently, so the app's own view is the one that counts). */
function Screen() {
  const s = useScreen();
  const rows: [string, string][] = [
    ['Layout size', `${s.width} × ${s.height} px`],
    ['Pixel density', `${Math.round(s.dpr * 1000) / 1000}×`],
    ['Screen pixels', `${s.physicalWidth} × ${s.physicalHeight}`],
    ['Orientation', s.orientation === 'portrait' ? 'Upright' : 'Sideways'],
    ['Layout', TIER_NAMES[s.tier]],
  ];
  return (
    <>
      <p className="muted small">What this app sees right now. It updates as you turn, fold or unfold the phone. Near-square screens, like a Galaxy Z Fold's inner screen, get the Fold layout.</p>
      <dl className="screen-info" aria-label="Screen information">
        {rows.map(([k, v]) => <div key={k}><dt className="muted small">{k}</dt><dd>{v}</dd></div>)}
      </dl>
    </>
  );
}
