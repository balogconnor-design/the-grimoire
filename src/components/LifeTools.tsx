import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  addCounter, addToken, BADGE_COUNTERS, BUILT_IN_COUNTERS, changeCasts, changeCommanderDamage, changeCounter, changeToken, cmdKey, commanderTax,
  addOpponent, changeTokenCounter, isPlainToken, opponentKey, removeOpponent, splitToken, toggleTokenKeyword, TOKEN_COUNTERS, TOKEN_KEYWORDS,
  COMMON_TOKENS, COUNTER_LABELS, LETHAL_COMMANDER_DAMAGE, LETHAL_POISON, removeCounter, removeToken, setBackground, setEliminated,
  toggleMarker, type Background, type Game, type Player,
} from '../lib/game';
import { cardImage } from '../lib/rules';
import { loadPhoto, scaled } from '../lib/scan/ocr';
import { searchCards } from '../lib/scryfall';
import { putImage } from '../lib/store';
import type { Card } from '../types';
import { ChevronDownIcon, ChevronUpIcon, CrownIcon, MapIcon, SwordsIcon } from './icons';

type Apply = (fn: (g: Game) => Game) => void;
export type ToolTab = 'damage' | 'counters' | 'tokens' | 'look';
const TAB_LABELS: Record<ToolTab, string> = { damage: 'Commander', counters: 'Counters', tokens: 'Tokens', look: 'Background' };

/** The background a panel shows: the saved choice, else the commander's art, else the theme. */
export const panelBackground = (p: Player): Background => p.background ?? (p.commanders[0]?.art ? { kind: 'art' } : { kind: 'theme' });

/** Uploaded backgrounds are shrunk to this longest side and saved as JPEG, so a phone photo stays small. */
const IMAGE_MAX_SIDE = 1280;
const IMAGE_QUALITY = 0.8;

async function compressImage(file: Blob): Promise<Blob> {
  const { canvas } = scaled(await loadPhoto(file), IMAGE_MAX_SIDE);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', IMAGE_QUALITY));
  if (!blob) throw new Error('Could not read that image.');
  return blob;
}
const counterLabel = (k: string) => COUNTER_LABELS[k] ?? k;

/** Small −/value/+ control used throughout the panel tools. */
export function Stepper({ label, value, onStep, suffix, danger }: { label: string; value: number; onStep: (d: number) => void; suffix?: ReactNode; danger?: boolean }) {
  return (
    <div className={`life-stepper ${danger ? 'danger' : ''}`}>
      <span className="life-stepper-label truncate">{label}</span>
      <button className="life-step-btn" aria-label={`${label} minus 1`} onClick={() => onStep(-1)}>−</button>
      <span className="life-step-value">{value}{suffix}</span>
      <button className="life-step-btn" aria-label={`${label} plus 1`} onClick={() => onStep(1)}>+</button>
    </div>
  );
}

interface DamageSource { key: string; sourceId: string; index: number; name: string; opponentUid?: string }

/**
 * Who can deal this player commander damage: the other players' commanders (a player with none
 * still deals it as "<name>'s commander"), and any opposing commanders listed for a 1-player game.
 */
const sourcesFor = (game: Game, target: Player): DamageSource[] => [
  ...game.players.filter((p) => p.id !== target.id).flatMap((p) =>
    (p.commanders.length ? p.commanders : [{ id: '', name: `${p.name}'s commander` }]).map((c, i) => ({ key: cmdKey(p.id, i), sourceId: p.id, index: i, name: c.name }))),
  ...(game.opponents ?? []).map((o) => ({ key: opponentKey(o), sourceId: opponentKey(o), index: 0, name: o.name, opponentUid: o.uid })),
];

/** The bar along the bottom of a panel, and the tools window it opens (turned with the panel). */
/**
 * The tools window covers the whole screen (not just the panel, which is tiny on a phone), turned to
 * face the player's seat. It's rendered into <body>: inside the turned panel, `position: fixed` would
 * be relative to the panel.
 */
export function toolsWindowStyle(rotate: number): CSSProperties {
  const sideways = rotate === 90 || rotate === 270;
  // Only the safe area (clear of the status bar, notch and navigation bar), whichever way it's turned.
  const w = 'calc(100dvw - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px))';
  const h = 'calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))';
  return {
    width: sideways ? h : w,
    height: sideways ? w : h,
    top: 'calc(50% + (env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)) / 2)',
    left: 'calc(50% + (env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)) / 2)',
    transform: `translate(-50%, -50%) rotate(${rotate}deg)`,
  };
}

export function PlayerTools({ game, player: p, apply, rotate = 0 }: { game: Game; player: Player; apply: Apply; rotate?: number }) {
  const [open, setOpen] = useState<ToolTab | null>(null);
  const lethal = sourcesFor(game, p).filter((s) => (p.cmdDamage[s.key] ?? 0) >= LETHAL_COMMANDER_DAMAGE);
  const maxCmd = Math.max(0, ...Object.values(p.cmdDamage));
  const casts = p.casts.reduce((a, b) => a + b, 0);
  // Poison, energy and rad have badges by the life total; the bar lists the rest.
  const shownCounters = Object.entries(p.counters).filter(([k, n]) => n > 0 && !(BADGE_COUNTERS as readonly string[]).includes(k));
  const tokenCount = p.tokens.reduce((n, t) => n + t.count, 0);

  return (
    <>
      <div className="life-bar">
        <button className="life-chip" onClick={() => setOpen('damage')} aria-label={`${p.name}: commander damage and tax`}>
          <SwordsIcon /> {maxCmd > 0 ? maxCmd : ''}{casts > 0 ? ` · Tax ${p.casts.map(commanderTax).join('/')}` : ''}
        </button>
        <button className="life-chip" onClick={() => setOpen('counters')} aria-label={`${p.name}: counters`}>
          {shownCounters.length ? shownCounters.map(([k, n]) => `${counterLabel(k)} ${n}`).join(' · ') : 'Counters'}
        </button>
        <button className="life-chip" onClick={() => setOpen('tokens')} aria-label={`${p.name}: tokens`}>
          {tokenCount ? `${tokenCount} token${tokenCount === 1 ? '' : 's'}` : 'Tokens'}
        </button>
        {game.monarch === p.id && <span className="life-chip on" role="note"><CrownIcon /> Monarch</span>}
        {game.initiative === p.id && <span className="life-chip on" role="note"><MapIcon /> Initiative</span>}
      </div>
      {lethal.length > 0 && !p.eliminated && (
        <div className="life-lethal" role="alert">
          <span>21 commander damage from {lethal.map((s) => s.name).join(', ')}</span>
          <button className="btn btn-sm btn-danger" onClick={() => apply((g) => setEliminated(g, p.id, true))}>Eliminate</button>
        </div>
      )}
      {open && createPortal(
        <div className="life-tools" role="dialog" aria-label={`${p.name}: tools`} style={toolsWindowStyle(rotate)}>
          <div className="life-tools-head">
            <b className="truncate">{p.name}</b>
            <div className="life-tools-tabs" role="tablist">
              {(Object.keys(TAB_LABELS) as ToolTab[]).map((t) => (
                <button key={t} role="tab" aria-selected={open === t} className={`seg ${open === t ? 'on' : ''}`} onClick={() => setOpen(t)}>{TAB_LABELS[t]}</button>
              ))}
            </div>
            <button className="life-tools-close" onClick={() => setOpen(null)} aria-label="Close">×</button>
          </div>
          <div className="life-tools-body">
            {open === 'damage' && <DamageTab game={game} player={p} apply={apply} />}
            {open === 'counters' && <CountersTab game={game} player={p} apply={apply} />}
            {open === 'tokens' && <TokensTab player={p} apply={apply} />}
            {open === 'look' && <BackgroundTab player={p} apply={apply} />}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

function DamageTab({ game, player: p, apply }: { game: Game; player: Player; apply: Apply }) {
  const sources = sourcesFor(game, p);
  return (
    <>
      <h4>Commander damage taken</h4>
      <p className="life-tools-note">Also changes life. 21 from one commander is lethal.</p>
      {sources.length === 0 && <p className="life-tools-note">No opposing commanders yet. Add the ones you're playing against below.</p>}
      {sources.map((s) => {
        const n = p.cmdDamage[s.key] ?? 0;
        const stepper = <Stepper label={s.name} value={n} danger={n >= LETHAL_COMMANDER_DAMAGE} onStep={(d) => apply((g) => changeCommanderDamage(g, p.id, s.sourceId, s.index, d))} />;
        return s.opponentUid ? (
          <div key={s.key} className="life-row-remove">
            {stepper}
            <button className="icon-btn sm" aria-label={`Remove ${s.name}`} onClick={() => apply((g) => removeOpponent(g, s.opponentUid!))}>×</button>
          </div>
        ) : <div key={s.key}>{stepper}</div>;
      })}
      {game.players.length === 1 && <OpponentAdder onAdd={(o) => apply((g) => addOpponent(g, o))} />}
      {p.commanders.length > 0 && (
        <>
          <h4>Commander tax</h4>
          <p className="life-tools-note">Casts from the command zone. Tax is {'{2}'} for each earlier cast.</p>
          {p.commanders.map((c, i) => {
            const n = p.casts[i] ?? 0;
            return <Stepper key={c.id + i} label={c.name} value={n} suffix={<span className="life-tax"> · tax {commanderTax(n)}</span>} onStep={(d) => apply((g) => changeCasts(g, p.id, i, d))} />;
          })}
        </>
      )}
      <div className="life-tools-actions">
        {p.eliminated
          ? <button className="btn btn-sm" onClick={() => apply((g) => setEliminated(g, p.id, false))}>Bring back into the game</button>
          : <button className="btn btn-sm btn-danger-outline" onClick={() => apply((g) => setEliminated(g, p.id, true))}>Eliminate {p.name}</button>}
      </div>
    </>
  );
}

function CountersTab({ game, player: p, apply }: { game: Game; player: Player; apply: Apply }) {
  const [name, setName] = useState('');
  const custom = Object.keys(p.counters).filter((k) => !(BUILT_IN_COUNTERS as readonly string[]).includes(k));
  const add = (e: FormEvent) => {
    e.preventDefault();
    apply((g) => addCounter(g, p.id, name));
    setName('');
  };
  // Tapping it again while holding it gives it up.
  const marker = (m: 'monarch' | 'initiative', icon: ReactNode) => (
    <button className={`btn btn-sm ${game[m] === p.id ? 'btn-gold' : ''}`} aria-pressed={game[m] === p.id} onClick={() => apply((g) => toggleMarker(g, m, p.id))}>
      {icon} {game[m] === p.id ? `Give up ${m}` : `Take ${m}`}
    </button>
  );
  return (
    <>
      <div className="life-tools-actions">{marker('monarch', <CrownIcon />)}{marker('initiative', <MapIcon />)}</div>
      <p className="life-tools-note">One player holds each marker at a time. Taking it moves it from whoever has it.</p>
      <h4>Counters</h4>
      {BUILT_IN_COUNTERS.map((k) => {
        const n = p.counters[k] ?? 0;
        return <Stepper key={k} label={COUNTER_LABELS[k]} value={n} danger={k === 'poison' && n >= LETHAL_POISON} onStep={(d) => apply((g) => changeCounter(g, p.id, k, d))} />;
      })}
      {custom.map((k) => (
        <div key={k} className="life-row-remove">
          <Stepper label={k} value={p.counters[k] ?? 0} onStep={(d) => apply((g) => changeCounter(g, p.id, k, d))} />
          <button className="icon-btn sm" aria-label={`Remove ${k} counter`} onClick={() => apply((g) => removeCounter(g, p.id, k))}>×</button>
        </div>
      ))}
      <form className="life-add-row" onSubmit={add}>
        <input className="input input-sm" value={name} onChange={(e) => setName(e.target.value)} placeholder="Custom counter, e.g. Lore" aria-label="Custom counter name" maxLength={24} />
        <button className="btn btn-sm" disabled={!name.trim()}>Add</button>
      </form>
    </>
  );
}

function TokensTab({ player: p, apply }: { player: Player; apply: Apply }) {
  const [name, setName] = useState('');
  const [found, setFound] = useState<Card[]>([]);
  const [status, setStatus] = useState('');
  const add = (n: string, art?: string) => apply((g) => addToken(g, p.id, n, art));
  const custom = (e: FormEvent) => {
    e.preventDefault();
    add(name);
    setName('');
    setFound([]);
  };
  // Optional: art for a custom token from Scryfall's token cards.
  const findArt = async () => {
    if (!name.trim()) return;
    setStatus('Searching…');
    try {
      const list = await searchCards(`t:token ${name.trim()}`, { unique: 'art' });
      setFound(list.data.slice(0, 8));
      setStatus(list.data.length ? '' : 'No token art found.');
    } catch {
      setFound([]);
      setStatus('No token art found, or Scryfall could not be reached.');
    }
  };
  return (
    <>
      <h4>Tokens</h4>
      {p.tokens.length === 0 && <p className="life-tools-note">No tokens yet.</p>}
      {p.tokens.map((t) => <TokenRow key={t.id} player={p} token={t} apply={apply} />)}
      <h4>Add</h4>
      <div className="life-quick-tokens">
        {COMMON_TOKENS.map((n) => <button key={n} className="chip" onClick={() => add(n)}>+ {n}</button>)}
      </div>
      <form className="life-add-row" onSubmit={custom}>
        <input className="input input-sm" value={name} onChange={(e) => setName(e.target.value)} placeholder="Custom token, e.g. Dragon" aria-label="Custom token name" maxLength={32} />
        <button className="btn btn-sm" disabled={!name.trim()}>Add</button>
        <button type="button" className="btn btn-sm" disabled={!name.trim()} onClick={() => void findArt()}>Find art</button>
      </form>
      {status && <p className="life-tools-note">{status}</p>}
      {found.length > 0 && (
        <div className="life-token-results">
          {found.map((c) => {
            const art = cardImage(c, 'art_crop');
            return (
              <button key={c.id} className="life-token-result" onClick={() => { add(name.trim() || c.name, art); setName(''); setFound([]); }} title={c.name}>
                {art && <img src={art} alt="" loading="lazy" />}
                <span className="truncate">{c.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

function BackgroundTab({ player: p, apply }: { player: Player; apply: Apply }) {
  return (
    <>
      <h4>Panel background</h4>
      <BackgroundPicker
        name={`bg-${p.id}`} value={panelBackground(p)} art={p.commanders[0]?.art}
        themeLabel="Theme colors (or the table background, if one is set)"
        onChange={(b) => apply((g) => setBackground(g, p.id, b))}
      />
    </>
  );
}

/**
 * Pick a background: theme / solid color / gradient / commander art (when `art` is given, or
 * offered disabled when undefined but `allowArt`) / an uploaded picture. Used for each player's
 * panel and for the whole table.
 */
export function BackgroundPicker({ name, value, onChange, art, allowArt = true, themeLabel = 'Theme colors' }: {
  name: string; value: Background; onChange: (b: Background) => void; art?: string; allowArt?: boolean; themeLabel?: string;
}) {
  const [status, setStatus] = useState('');
  const color = value.kind === 'color' ? value.color : '#3a2a6a';
  const from = value.kind === 'gradient' ? value.from : '#3a2a6a';
  const to = value.kind === 'gradient' ? value.to : '#0e6b6b';

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setStatus('Preparing the image…');
    try {
      const imageId = await putImage(await compressImage(file));
      onChange({ kind: 'image', imageId });
      setStatus('');
    } catch {
      setStatus("That image couldn't be used. Try a JPEG or PNG photo.");
    }
  };

  const option = (kind: Background['kind'], label: string, onPick: () => void, disabled = false, extra?: ReactNode) => (
    <div className="life-bg-option">
      <label className="radio">
        <input type="radio" name={name} checked={value.kind === kind} disabled={disabled} onChange={onPick} />
        {label}
      </label>
      {extra}
    </div>
  );

  return (
    <>
      <p className="life-tools-note">Pictures are dimmed so the life totals stay easy to read.</p>
      {option('theme', themeLabel, () => onChange({ kind: 'theme' }))}
      {option('color', 'Solid color', () => onChange({ kind: 'color', color }), false,
        <input type="color" value={color} aria-label="Background color" onChange={(e) => onChange({ kind: 'color', color: e.target.value })} />)}
      {option('gradient', 'Gradient', () => onChange({ kind: 'gradient', from, to }), false, (
        <span className="life-bg-pair">
          <input type="color" value={from} aria-label="Gradient start color" onChange={(e) => onChange({ kind: 'gradient', from: e.target.value, to })} />
          <input type="color" value={to} aria-label="Gradient end color" onChange={(e) => onChange({ kind: 'gradient', from, to: e.target.value })} />
        </span>
      ))}
      {allowArt && option('art', art ? "Commander's art" : "Commander's art (pick a commander first)", () => onChange({ kind: 'art' }), !art)}
      {option('image', 'Your own picture', () => undefined, value.kind !== 'image', (
        <label className="btn life-upload">
          {value.kind === 'image' ? 'Choose another…' : 'Upload a picture…'}
          <input type="file" accept="image/*" hidden onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} aria-label="Upload a background picture" />
        </label>
      ))}
      {status && <p className="life-tools-note" role="status">{status}</p>}
      <p className="life-tools-note">Your picture is shrunk and saved only on this device.</p>
    </>
  );
}


/** Add an opposing commander by name, or pick one from a deck or Scryfall (1-player games). */
export function OpponentAdder({ onAdd }: { onAdd: (o: { name: string; id?: string; art?: string }) => void }) {
  const [name, setName] = useState('');
  const [found, setFound] = useState<Card[]>([]);
  const [status, setStatus] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onAdd({ name: name.trim() });
    setName('');
    setFound([]);
  };
  const search = async () => {
    if (!name.trim()) return;
    setStatus('Searching…');
    try {
      const list = await searchCards(`${name.trim()} is:commander`);
      setFound(list.data.slice(0, 8));
      setStatus(list.data.length ? '' : 'No commanders match. Add will still add the name as typed.');
    } catch {
      setFound([]);
      setStatus("No commanders match, or Scryfall can't be reached. Add will still add the name as typed.");
    }
  };
  return (
    <div className="life-opponent-adder">
      <h4>Opponents' commanders</h4>
      <form className="life-add-row" onSubmit={submit}>
        <input className="input input-sm" value={name} onChange={(e) => setName(e.target.value)} placeholder="Commander name, e.g. Atraxa" aria-label="Opponent's commander" maxLength={60} />
        <button className="btn btn-sm" disabled={!name.trim()}>Add</button>
        <button type="button" className="btn btn-sm" disabled={!name.trim()} onClick={() => void search()}>Find card</button>
      </form>
      {status && <p className="life-tools-note">{status}</p>}
      {found.length > 0 && (
        <div className="life-token-results">
          {found.map((c) => {
            const art = cardImage(c, 'art_crop');
            return (
              <button key={c.id} className="life-token-result" onClick={() => { onAdd({ name: c.name, id: c.id, art }); setName(''); setFound([]); setStatus(''); }} title={c.name}>
                {art && <img src={art} alt="" loading="lazy" />}
                <span className="truncate">{c.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** One token stack: count, and (opened) its counters and keywords, which apply to every token in it. */
function TokenRow({ player: p, token: t, apply }: { player: Player; token: Player['tokens'][number]; apply: Apply }) {
  const [open, setOpen] = useState(false);
  const [counter, setCounter] = useState('');
  const [keyword, setKeyword] = useState('');
  const counters = Object.entries(t.counters ?? {}).filter(([, n]) => n > 0);
  const keywords = t.keywords ?? [];
  const summary = [...counters.map(([k, n]) => (n === 1 ? k : `${k} ×${n}`)), ...keywords].join(' · ');
  const counterNames = [...new Set([...TOKEN_COUNTERS, ...counters.map(([k]) => k)])];
  const hasKw = (k: string) => keywords.some((x) => x.toLowerCase() === k.toLowerCase());
  return (
    <div className={`life-token ${open ? 'open' : ''}`}>
      <div className="life-row-remove">
        {t.art && <img className="life-token-art" src={t.art} alt="" />}
        <Stepper label={t.name} value={t.count} onStep={(d) => apply((g) => changeToken(g, p.id, t.id, d))} />
        <button className="icon-btn sm" aria-label={`Remove ${t.name} tokens`} onClick={() => apply((g) => removeToken(g, p.id, t.id))}>×</button>
      </div>
      <button className="life-token-more" aria-expanded={open} onClick={() => setOpen(!open)}>
        {summary || 'Counters & keywords'} <span aria-hidden>{open ? <ChevronUpIcon /> : <ChevronDownIcon />}</span>
      </button>
      {open && (
        <div className="life-token-extras">
          <p className="life-tools-note">On {t.count === 1 ? 'this token' : `each of these ${t.count} tokens`}.{t.count > 1 ? ' To change just one, split it off first.' : ''}</p>
          {counterNames.map((k) => (
            <Stepper key={k} label={`${k} counters`} value={t.counters?.[k] ?? 0} onStep={(d) => apply((g) => changeTokenCounter(g, p.id, t.id, k, d))} />
          ))}
          <form className="life-add-row" onSubmit={(e) => { e.preventDefault(); apply((g) => changeTokenCounter(g, p.id, t.id, counter, 1)); setCounter(''); setOpen(false); }}>
            <input className="input input-sm" value={counter} onChange={(e) => setCounter(e.target.value)} placeholder="Other counter, e.g. Shield" aria-label="Other token counter" maxLength={24} />
            <button className="btn btn-sm" disabled={!counter.trim()}>Add counter</button>
          </form>
          <div className="life-keywords" role="group" aria-label={`${t.name} keywords`}>
            {[...new Set([...TOKEN_KEYWORDS, ...keywords])].map((k) => (
              <button key={k} className={`chip ${hasKw(k) ? 'chip-on' : ''}`} aria-pressed={hasKw(k)} onClick={() => apply((g) => toggleTokenKeyword(g, p.id, t.id, k))}>{k}</button>
            ))}
          </div>
          <form className="life-add-row" onSubmit={(e) => { e.preventDefault(); if (!hasKw(keyword)) apply((g) => toggleTokenKeyword(g, p.id, t.id, keyword)); setKeyword(''); setOpen(false); }}>
            <input className="input input-sm" value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="Other keyword, e.g. Prowess" aria-label="Other token keyword" maxLength={30} />
            <button className="btn btn-sm" disabled={!keyword.trim()}>Add keyword</button>
          </form>
          {!isPlainToken(t) && <p className="life-tools-note">New tokens of this kind start a separate, plain stack.</p>}
          <div className="life-tools-actions">
            {t.count > 1 && <button className="btn btn-sm" onClick={() => { apply((g) => splitToken(g, p.id, t.id)); setOpen(false); }}>Split one off</button>}
            <button className="btn btn-sm btn-primary" onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
