import { useState, type FormEvent, type ReactNode } from 'react';
import {
  addCounter, addToken, BUILT_IN_COUNTERS, changeCasts, changeCommanderDamage, changeCounter, changeToken, cmdKey, commanderTax,
  COMMON_TOKENS, COUNTER_LABELS, LETHAL_COMMANDER_DAMAGE, LETHAL_POISON, removeCounter, removeToken, setEliminated, toggleMarker,
  type Game, type Player,
} from '../lib/game';
import { cardImage } from '../lib/rules';
import { searchCards } from '../lib/scryfall';
import type { Card } from '../types';

type Apply = (fn: (g: Game) => Game) => void;
export type ToolTab = 'damage' | 'counters' | 'tokens';
const TAB_LABELS: Record<ToolTab, string> = { damage: 'Commander', counters: 'Counters', tokens: 'Tokens' };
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

/** Opposing commanders: a player with none still deals commander damage as "<name>'s commander". */
const sourcesFor = (game: Game, target: Player) =>
  game.players.filter((p) => p.id !== target.id).flatMap((p) =>
    (p.commanders.length ? p.commanders : [{ id: '', name: `${p.name}'s commander` }]).map((c, i) => ({ player: p, index: i, name: c.name })));

/** The bar along the bottom of a panel, and the tools window it opens (turned with the panel). */
export function PlayerTools({ game, player: p, apply }: { game: Game; player: Player; apply: Apply }) {
  const [open, setOpen] = useState<ToolTab | null>(null);
  const lethal = sourcesFor(game, p).filter((s) => (p.cmdDamage[cmdKey(s.player.id, s.index)] ?? 0) >= LETHAL_COMMANDER_DAMAGE);
  const maxCmd = Math.max(0, ...Object.values(p.cmdDamage));
  const casts = p.casts.reduce((a, b) => a + b, 0);
  const shownCounters = Object.entries(p.counters).filter(([, n]) => n > 0);
  const tokenCount = p.tokens.reduce((n, t) => n + t.count, 0);

  return (
    <>
      <div className="life-bar">
        <button className="life-chip" onClick={() => setOpen('damage')} aria-label={`${p.name}: commander damage and tax`}>
          ⚔ {maxCmd > 0 ? maxCmd : ''}{casts > 0 ? ` · Tax ${p.casts.map(commanderTax).join('/')}` : ''}
        </button>
        <button className="life-chip" onClick={() => setOpen('counters')} aria-label={`${p.name}: counters`}>
          {shownCounters.length ? shownCounters.map(([k, n]) => `${counterLabel(k)} ${n}`).join(' · ') : '＋ Counters'}
        </button>
        <button className="life-chip" onClick={() => setOpen('tokens')} aria-label={`${p.name}: tokens`}>
          {tokenCount ? `${tokenCount} token${tokenCount === 1 ? '' : 's'}` : '＋ Tokens'}
        </button>
        {game.monarch === p.id && <span className="life-chip on" role="note">👑 Monarch</span>}
        {game.initiative === p.id && <span className="life-chip on" role="note">🗺 Initiative</span>}
      </div>
      {lethal.length > 0 && !p.eliminated && (
        <div className="life-lethal" role="alert">
          <span>21 commander damage from {lethal.map((s) => s.name).join(', ')}</span>
          <button className="btn btn-sm btn-danger" onClick={() => apply((g) => setEliminated(g, p.id, true))}>Eliminate</button>
        </div>
      )}
      {open && (
        <div className="life-tools" role="dialog" aria-label={`${p.name}: tools`}>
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
          </div>
        </div>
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
      {sources.map((s) => {
        const n = p.cmdDamage[cmdKey(s.player.id, s.index)] ?? 0;
        return (
          <Stepper key={`${s.player.id}:${s.index}`} label={s.name} value={n} danger={n >= LETHAL_COMMANDER_DAMAGE}
            onStep={(d) => apply((g) => changeCommanderDamage(g, p.id, s.player.id, s.index, d))} />
        );
      })}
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
  const marker = (m: 'monarch' | 'initiative', icon: string) => (
    <button className={`btn btn-sm ${game[m] === p.id ? 'btn-gold' : ''}`} aria-pressed={game[m] === p.id} onClick={() => apply((g) => toggleMarker(g, m, p.id))}>
      {icon} {game[m] === p.id ? `Give up ${m}` : `Take ${m}`}
    </button>
  );
  return (
    <>
      <div className="life-tools-actions">{marker('monarch', '👑')}{marker('initiative', '🗺')}</div>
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
      {p.tokens.map((t) => (
        <div key={t.id} className="life-row-remove">
          {t.art && <img className="life-token-art" src={t.art} alt="" />}
          <Stepper label={t.name} value={t.count} onStep={(d) => apply((g) => changeToken(g, p.id, t.id, d))} />
          <button className="icon-btn sm" aria-label={`Remove ${t.name} tokens`} onClick={() => apply((g) => removeToken(g, p.id, t.id))}>×</button>
        </div>
      ))}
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
