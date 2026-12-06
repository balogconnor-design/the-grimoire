import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  BADGE_COUNTERS, changeLife, currentTurn, LETHAL_POISON, passTurn, redo, rematch, setDeck, setYou, turnsTracked, undo, warnings, type Background, type Game, type Player,
} from '../lib/game';
import { gameResultId, suggestResult } from '../lib/results';
import { gameResultsT, getImage, pruneImages, setSettings, useSettings } from '../lib/store';
import { ResultForm, saveResult } from './WinRate';
import { contrast, mix } from '../lib/themes';
import { BackgroundPicker, panelBackground, PlayerTools } from './LifeTools';
import { LifeNumberStyle } from './LifeNumberStyle';
import { lifeNumberVars } from '../lib/lifeStyle';
import { CheckIcon, MenuIcon, RadiationIcon, RedoIcon, WarnIcon, UndoIcon } from './icons';

/** An object URL for an uploaded image (revoked when it's no longer shown). */
function useImageUrl(id: string | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!id) { setUrl(undefined); return; }
    let live = true;
    let made: string | undefined;
    getImage(id).then((blob) => {
      if (!live || !blob) return;
      made = URL.createObjectURL(blob);
      setUrl(made);
    }, () => undefined);
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [id]);
  return url;
}

/** One seat: its grid area and how far its panel turns to face that side of the table. */
interface Seat { area: string; rotate: 0 | 90 | 180 | 270 }

/**
 * Seat layouts for each player count. Portrait screens seat players down the long sides (left
 * column turned 90°, right column 270°), with the odd player at the bottom end; landscape screens
 * seat them along the top (180°) and bottom (0°).
 */
export function seatLayout(count: number, portrait: boolean): { areas: string; seats: Seat[] } {
  const s = (area: string, rotate: Seat['rotate']): Seat => ({ area, rotate });
  if (count <= 1) return { areas: '"a"', seats: [s('a', 0)] }; // solo: one panel facing you
  if (count === 2) return { areas: '"a" "b"', seats: [s('a', 180), s('b', 0)] };
  if (portrait) {
    switch (count) {
      case 3: return { areas: '"a b" "c c"', seats: [s('a', 90), s('b', 270), s('c', 0)] };
      case 4: return { areas: '"a b" "c d"', seats: [s('a', 90), s('b', 270), s('c', 90), s('d', 270)] };
      case 5: return { areas: '"a b" "c d" "e e"', seats: [s('a', 90), s('b', 270), s('c', 90), s('d', 270), s('e', 0)] };
      default: return { areas: '"a b" "c d" "e f"', seats: [s('a', 90), s('b', 270), s('c', 90), s('d', 270), s('e', 90), s('f', 270)] };
    }
  }
  switch (count) {
    case 3: return { areas: '"a a" "b c"', seats: [s('a', 180), s('b', 0), s('c', 0)] };
    case 4: return { areas: '"a b" "c d"', seats: [s('a', 180), s('b', 180), s('c', 0), s('d', 0)] };
    case 5: return { areas: '"a a b b c c" "d d d e e e"', seats: [s('a', 180), s('b', 180), s('c', 180), s('d', 0), s('e', 0)] };
    default: return { areas: '"a b c" "d e f"', seats: [s('a', 180), s('b', 180), s('c', 180), s('d', 0), s('e', 0), s('f', 0)] };
  }
}

function usePortrait() {
  const get = () => window.innerHeight >= window.innerWidth;
  const [portrait, setPortrait] = useState(get);
  useEffect(() => {
    const on = () => setPortrait(get());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return portrait;
}

/** Keep the screen on during a game. Browsers without the Wake Lock API just use their normal timeout. */
function useWakeLock() {
  useEffect(() => {
    type Sentinel = { release: () => Promise<void> };
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } }).wakeLock;
    if (!wl) return;
    let lock: Sentinel | null = null;
    let live = true;
    const request = () => { if (document.visibilityState === 'visible') wl.request('screen').then((l) => { if (live) lock = l; else void l.release(); }, () => undefined); };
    request();
    // The lock is dropped whenever the page is hidden; take it again on return.
    document.addEventListener('visibilitychange', request);
    return () => { live = false; document.removeEventListener('visibilitychange', request); void lock?.release().catch(() => undefined); };
  }, []);
}

export function LifeTable({ game, onChange, onNewGame, onExit }: {
  game: Game;
  onChange: (g: Game) => void;
  onNewGame: () => void;
  onExit: () => void;
}) {
  const portrait = usePortrait();
  useWakeLock();
  const [menu, setMenu] = useState<false | 'main' | 'table' | 'numbers' | 'result'>(false);
  // What to do once the result is recorded (or skipped): a rematch or a new game.
  const [after, setAfter] = useState<(() => void) | null>(null);
  const recorded = !!gameResultsT.useOne(gameResultId(game.id));
  const tracked = !!game.you || game.players.some((p) => p.deckId);
  const turn = currentTurn(game);
  const showTurn = turnsTracked(game);
  const settings = useSettings();
  const table = settings.lifeTableBackground ?? { kind: 'theme' as const };
  const tablePicture = useImageUrl(table.kind === 'image' ? table.imageId : undefined);
  const hasTable = table.kind !== 'theme';
  const setTable = (b: Background) => {
    setSettings({ lifeTableBackground: b });
    // A replaced table picture is deleted (keeping the players' pictures).
    const keep = new Set([...game.players.flatMap((p) => (p.background?.kind === 'image' ? [p.background.imageId] : [])), ...(b.kind === 'image' ? [b.imageId] : [])]);
    void pruneImages(keep).catch(() => undefined);
  };
  const { areas, seats } = seatLayout(game.players.length, portrait);
  // Latest game for handlers that fire later (hold-to-repeat timers).
  const ref = useRef(game);
  ref.current = game;
  const apply = (fn: (g: Game) => Game) => {
    ref.current = fn(ref.current); // two changes before the next render still both count
    onChange(ref.current);
  };
  /** Before a rematch or new game, offer to record a tracked game that isn't recorded yet. */
  const thenRecord = (next: () => void) => {
    if (tracked && !recorded) { setAfter(() => next); setMenu('result'); }
    else { setMenu(false); next(); }
  };
  const closeResult = (proceed: boolean) => {
    setMenu(false);
    const next = after;
    setAfter(null);
    if (proceed) next?.();
  };

  return (
    <div className="life-table" style={{ ...lifeNumberVars(settings.lifeFont, settings.lifeColor), gridTemplateAreas: areas, background: table.kind === 'color' ? table.color : table.kind === 'gradient' ? `linear-gradient(135deg, ${table.from}, ${table.to})` : undefined }}>
      {tablePicture && <div className="life-table-art" style={{ backgroundImage: `url("${tablePicture}")` }} />}
      {game.players.map((p, i) => (
        <div key={p.id} className="life-seat" style={{ gridArea: seats[i].area }}>
          <PlayerPanel
            player={p} rotate={seats[i].rotate} first={game.firstPlayer === p.id && game.past.length === 0} active={showTurn && game.players.length > 1 && turn?.player === p.id}
            onLife={(d) => apply((g) => changeLife(g, p.id, d))} seeThrough={hasTable}
            extras={<PlayerTools game={game} player={p} apply={apply} rotate={seats[i].rotate} />}
          />
        </div>
      ))}
      {/* Solo: at the top of the one panel, clear of the life total in the middle. */}
      <div className={`life-center${game.players.length === 1 ? ' solo' : ''}`}>
        <button className="life-center-btn" onClick={() => apply(undo)} disabled={!game.past.length} aria-label="Undo"><UndoIcon /></button>
        <button className="life-center-btn main" onClick={() => setMenu('main')} aria-label="Game menu"><MenuIcon /></button>
        <button className="life-center-btn" onClick={() => apply(redo)} disabled={!game.future.length} aria-label="Redo"><RedoIcon /></button>
        <button className="life-center-btn turn" onClick={() => apply(passTurn)} aria-label={`Pass turn (turn ${turn?.round ?? 1} now)`} title="Pass turn">
          <span className="life-turn-label" aria-hidden>Turn</span>
          <span aria-hidden>{turn?.round ?? 1}</span>
        </button>
      </div>
      {menu === 'table' && (
        <div className="life-menu-backdrop" onClick={() => setMenu(false)}>
          <div className="life-menu life-tools-body panel" role="dialog" aria-label="Table background" onClick={(e) => e.stopPropagation()}>
            <h4>Table background</h4>
            <p className="life-tools-note">Shows behind every panel that doesn't have its own background, in every game.</p>
            <BackgroundPicker name="table-bg" value={table} onChange={setTable} allowArt={false} themeLabel="None (theme colors)" />
            <button className="btn btn-ghost" onClick={() => setMenu(false)}>Done</button>
          </div>
        </div>
      )}
      {menu === 'numbers' && (
        <div className="life-menu-backdrop" onClick={() => setMenu(false)}>
          <div className="life-menu life-tools-body panel" role="dialog" aria-label="Life numbers" onClick={(e) => e.stopPropagation()}>
            <h4>Life numbers</h4>
            <p className="life-tools-note">Typeface and color of every player's life total, in every game.</p>
            <LifeNumberStyle sample={game.players[0]?.life ?? 40} />
            <button className="btn btn-ghost" onClick={() => setMenu(false)}>Done</button>
          </div>
        </div>
      )}
      {menu === 'result' && (
        <div className="life-menu-backdrop" onClick={() => closeResult(false)}>
          <div className="life-menu life-menu-wide panel" role="dialog" aria-label="Record result" onClick={(e) => e.stopPropagation()}>
            <h4>{after ? 'Record this game first?' : 'Record result'}</h4>
            <p className="muted small">Saved to your deck's win rate (deck page → Metrics), and shown on its tile.</p>
            <RecordGame game={game} apply={apply} onDone={() => closeResult(true)} onCancel={() => closeResult(false)} onSkip={after ? () => closeResult(true) : undefined} />
          </div>
        </div>
      )}
      {menu === 'main' && (
        <div className="life-menu-backdrop" onClick={() => setMenu(false)}>
          <div className="life-menu panel" role="dialog" aria-label="Game menu" onClick={(e) => e.stopPropagation()}>
            {tracked && !recorded && <button className="btn btn-primary" onClick={() => setMenu('result')}>Record result…</button>}
            {recorded && <button className="btn" onClick={() => setMenu('result')}><CheckIcon /> Result recorded · Edit…</button>}
            {!tracked && <button className="btn" onClick={() => setMenu('result')}>Record result…</button>}
            <button className="btn" onClick={() => setMenu('table')}>Table background…</button>
            <button className="btn" onClick={() => setMenu('numbers')}>Life numbers…</button>
            <button className="btn" onClick={() => thenRecord(() => apply(rematch))}>Rematch (same players)</button>
            <button className="btn" onClick={() => thenRecord(onNewGame)}>New game</button>
            <button className="btn" onClick={() => { setMenu(false); onExit(); }}>Back to The Grimoire</button>
            <p className="muted small">The game is saved as you play. Come back to the Life tracker to resume it.</p>
            <button className="btn btn-ghost" onClick={() => setMenu(false)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The result form for this game: who "you" are, then the result (pre-filled from the table). */
function RecordGame({ game, apply, onDone, onCancel, onSkip }: {
  game: Game; apply: (fn: (g: Game) => Game) => void; onDone: () => void; onCancel: () => void; onSkip?: () => void;
}) {
  const existing = gameResultsT.useOne(gameResultId(game.id));
  const solo = game.players.length === 1;
  const [you, setYouId] = useState(game.you ?? (solo ? game.players[0].id : game.players.find((p) => p.deckId)?.id) ?? '');
  const draft = existing && you === game.you ? { ...existing, opponents: existing.opponents ?? [] } : suggestResult(game, you || undefined);
  const top = !solo && (
    <label className="gr-field">
      <span className="label">Who are you?</span>
      <select className="input input-sm" value={you} onChange={(e) => setYouId(e.target.value)} aria-label="Who are you?">
        <option value="">Choose your player…</option>
        {game.players.map((p) => <option key={p.id} value={p.id}>{p.name}{p.commanders.length ? ` (${p.commanders.map((c) => c.name).join(' + ')})` : ''}</option>)}
      </select>
    </label>
  );
  const save = (v: Parameters<typeof saveResult>[0]) => {
    void saveResult(v, existing, gameResultId(game.id), 'tracker');
    // Remember who you are and your deck, so a rematch records the same way.
    apply((g) => {
      let x = g;
      if (you && x.you !== you) x = setYou(x, you);
      if (you && x.players.find((p) => p.id === you)?.deckId !== v.deckId) x = setDeck(x, you, v.deckId);
      return x;
    });
    onDone();
  };
  return (
    <ResultForm
      key={you} initial={draft} playedAt={existing?.playedAt} notes={existing?.notes} chooseDeck top={top}
      saveLabel={existing ? 'Update result' : 'Save result'} onSave={save} onCancel={onCancel} onSkip={onSkip}
      onDelete={existing ? () => { void gameResultsT.remove(existing.id).catch(() => undefined); onCancel(); } : undefined}
    />
  );
}

const HOLD_MS = 450;
const REPEAT_MS = 450;
const HOLD_STEP = 10;

/** Tap for ±1; hold for ±10 now and every REPEAT_MS after. */
function useHold(onStep: (n: number) => void) {
  const t = useRef<number | undefined>(undefined);
  const stop = () => { window.clearTimeout(t.current); window.clearInterval(t.current); t.current = undefined; };
  useEffect(() => stop, []);
  return (dir: 1 | -1) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      stop();
      onStep(dir);
      t.current = window.setTimeout(() => {
        onStep(dir * (HOLD_STEP - 1)); // the tap already counted 1
        t.current = window.setInterval(() => onStep(dir * HOLD_STEP), REPEAT_MS);
      }, HOLD_MS);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
}

/** The change since the player's last pause (e.g. "-7"), shown for a moment after taps. */
function useRunningChange(life: number) {
  const prev = useRef(life);
  const [delta, setDelta] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    const d = life - prev.current;
    prev.current = life;
    if (!d) return;
    setDelta((x) => x + d);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setDelta(0), 1800);
  }, [life]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return delta;
}

/** Poison (Phyrexian symbol, green), energy and rad next to the life total, when a player has any. */
function CounterBadges({ player: p }: { player: Player }) {
  const n = (k: string) => p.counters[k] ?? 0;
  const shown = BADGE_COUNTERS.filter((k) => n(k) > 0);
  if (!shown.length) return null;
  return (
    <span className="life-badges">
      {shown.map((k) => (
        <span key={k} className={`life-badge ${k} ${k === 'poison' && n(k) >= LETHAL_POISON ? 'lethal' : ''}`} aria-label={`${n(k)} ${k}`}>
          {k === 'rad' ? <span className="life-badge-icon" aria-hidden><RadiationIcon /></span> : <span className={`life-badge-icon sym-${k}`} aria-hidden />}
          {n(k)}
        </span>
      ))}
    </span>
  );
}

function PlayerPanel({ player: p, rotate, first, active, onLife, extras, seeThrough }: {
  player: Player; rotate: Seat['rotate']; first: boolean; onLife: (d: number) => void; extras?: ReactNode;
  /** It's this player's turn (shown once "Pass turn" has been used). */
  active?: boolean;
  /** A table background is set: a panel without its own background lets it show through, darkened. */
  seeThrough?: boolean;
}) {
  const hold = useHold(onLife);
  const delta = useRunningChange(p.life);
  const warn = warnings(p);
  const bg = panelBackground(p);
  const uploaded = useImageUrl(bg.kind === 'image' ? bg.imageId : undefined);
  const picture = bg.kind === 'art' ? p.commanders[0]?.art : bg.kind === 'image' ? uploaded : undefined;
  const sideways = rotate === 90 || rotate === 270;
  // Solid colors and gradients get white or near-black text, whichever reads better.
  const base = bg.kind === 'color' ? bg.color : bg.kind === 'gradient' ? mix(bg.from, bg.to, 0.5) : null;
  const clear = seeThrough && bg.kind === 'theme';
  const tone = picture || clear ? 'on-picture' : base ? (contrast('#ffffff', base) >= contrast('#111111', base) ? 'on-dark' : 'on-light') : '';
  const style: CSSProperties = {
    width: sideways ? '100cqh' : '100cqw',
    height: sideways ? '100cqw' : '100cqh',
    transform: `translate(-50%, -50%) rotate(${rotate}deg)`,
    background: bg.kind === 'color' ? bg.color : bg.kind === 'gradient' ? `linear-gradient(135deg, ${bg.from}, ${bg.to})` : clear ? 'rgba(0, 0, 0, 0.45)' : undefined,
  };
  return (
    <section className={`life-panel ${tone} ${p.eliminated ? 'out' : ''} ${first ? 'first' : ''} ${active ? 'turn' : ''} ${warn.length ? 'warn' : ''}`} style={style} aria-label={`${p.name}: ${p.life} life`}>
      {picture && <div className="life-panel-art" style={{ backgroundImage: `url("${picture}")` }} />}
      <button className="life-tap minus" aria-label={`${p.name} minus 1 life (hold for 10)`} {...hold(-1)}><span aria-hidden>−</span></button>
      <button className="life-tap plus" aria-label={`${p.name} plus 1 life (hold for 10)`} {...hold(1)}><span aria-hidden>+</span></button>
      <div className="life-panel-info">
        <span className="life-name truncate">{p.name}{first && <span className="life-first-badge">Goes first</span>}{active && !first && <span className="life-first-badge">Their turn</span>}</span>
        <span className="life-total">{p.life}</span>
        <CounterBadges player={p} />
        <span className={`life-delta ${delta ? 'on' : ''} ${delta < 0 ? 'down' : 'up'}`} aria-live="polite">{delta > 0 ? `+${delta}` : delta < 0 ? `${delta}` : ''}</span>
        {warn.length > 0 && <span className="life-warn"><WarnIcon /> {warn.join(' · ')}</span>}
        {p.eliminated && <span className="life-warn">Eliminated</span>}
      </div>
      {extras}
    </section>
  );
}
