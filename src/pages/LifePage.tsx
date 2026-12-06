import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LifeTable } from '../components/LifeTable';
import { OpponentAdder } from '../components/LifeTools';
import {
  addOpponent, removeOpponent, MAX_PLAYERS, MIN_PLAYERS, newGame, pickFirstPlayer, renamePlayer, setCommanders, setDeck, setPlayerCount, setStartingLife, setYou, startGame,
  type Game, type GameCommander, type Player,
} from '../lib/game';
import { navigate } from '../lib/router';
import { cardImage, commanderEntry } from '../lib/rules';
import { searchCards } from '../lib/scryfall';
import { getSettings, loadSavedGame, pruneImages, saveGame, useDecks } from '../lib/store';
import type { Card, Deck } from '../types';
import { DiceIcon } from '../components/icons';

/**
 * Life tracker: one shared device in the middle of the table. Offers to resume a saved game, sets up
 * a new one (players, starting life, commanders, who goes first), then hands over to LifeTable.
 * Every change is saved straight away, so a refresh or a sleeping phone never loses the game.
 */
export function LifePage() {
  const [game, setGame] = useState<Game | null | undefined>(undefined); // undefined = loading
  const [saved, setSaved] = useState<Game | null>(null);

  useEffect(() => {
    let live = true;
    loadSavedGame().then((g) => { if (live) { setSaved(g ?? null); setGame(g ? null : fresh()); } }, () => live && setGame(fresh()));
    return () => { live = false; };
  }, []);

  // Uploaded backgrounds no game uses any more are deleted once the game that dropped them is saved.
  const imageKey = useRef<string | null>(null);
  const update = (g: Game | null) => {
    setGame(g);
    const ids = imageIds(g);
    const key = ids.join(',');
    const changed = imageKey.current !== null && imageKey.current !== key;
    imageKey.current = key;
    void saveGame(g).then(() => { if (changed) return pruneImages(new Set(ids)); }).catch(() => undefined);
  };

  if (game === undefined) return <div className="life-page muted">Loading…</div>;
  if (game === null && saved) {
    return (
      <div className="life-page life-choose">
        <h1>Life tracker</h1>
        <p className="muted">
          You have a game {saved.started ? 'in progress' : 'being set up'} with {saved.players.map((p) => p.name).join(', ')}.
        </p>
        <div className="life-choose-actions">
          <button className="btn btn-primary" onClick={() => { imageKey.current = imageIds(saved).join(','); setGame(saved); setSaved(null); }}>Resume game</button>
          <button className="btn" onClick={() => { setSaved(null); update(fresh()); }}>New game</button>
        </div>
      </div>
    );
  }
  if (!game) return null;
  if (game.started) return <LifeTable game={game} onChange={update} onNewGame={() => update(fresh())} onExit={() => navigate('/')} />;
  return <Setup game={game} onChange={update} />;
}

/** Uploaded pictures in use: the players' and the table background (a setting, kept across games). */
const imageIds = (g: Game | null) => {
  const table = getSettings().lifeTableBackground;
  return [...(g?.players ?? []).flatMap((p) => (p.background?.kind === 'image' ? [p.background.imageId] : [])), ...(table?.kind === 'image' ? [table.imageId] : [])].sort();
};

function fresh(): Game {
  const s = getSettings();
  return newGame(s.lifePlayers ?? 4, s.lifeStartingLife ?? 40);
}

const LIFE_CHOICES = [20, 30, 40];

function Setup({ game, onChange }: { game: Game; onChange: (g: Game) => void }) {
  const [custom, setCustom] = useState(LIFE_CHOICES.includes(game.startingLife) ? '' : String(game.startingLife));
  const [rolling, setRolling] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearInterval(timer.current), []);

  // "Who goes first": a quick spin through the players, then the random pick.
  const roll = () => {
    window.clearInterval(timer.current);
    const picked = pickFirstPlayer(game);
    const ids = game.players.filter((p) => !p.eliminated).map((p) => p.id);
    let i = 0;
    timer.current = window.setInterval(() => {
      setRolling(ids[i++ % ids.length]);
      if (i >= ids.length * 2 + ids.indexOf(picked.firstPlayer!) + 1) {
        window.clearInterval(timer.current);
        setRolling(null);
        onChange(picked);
      }
    }, 90);
  };
  const solo = game.players.length === 1;
  const highlighted = solo ? undefined : rolling ?? game.firstPlayer;

  return (
    <div className="life-page life-setup">
      <div className="life-setup-head">
        <h1>Life tracker</h1>
        <button className="link-btn small" onClick={() => navigate('/')}>Back to The Grimoire</button>
      </div>

      <section className="panel life-setup-section">
        <h2>Players</h2>
        <div className="status-toggle" role="radiogroup" aria-label="Number of players">
          {Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => i + MIN_PLAYERS).map((n) => (
            <button key={n} className={`seg ${game.players.length === n ? 'on' : ''}`} role="radio" aria-checked={game.players.length === n} onClick={() => onChange(setPlayerCount(game, n))}>{n}</button>
          ))}
        </div>
        <h2>Starting life</h2>
        <div className="life-start-row">
          <div className="status-toggle" role="radiogroup" aria-label="Starting life">
            {LIFE_CHOICES.map((n) => (
              <button key={n} className={`seg ${game.startingLife === n && !custom ? 'on' : ''}`} role="radio" aria-checked={game.startingLife === n && !custom} onClick={() => { setCustom(''); onChange(setStartingLife(game, n)); }}>{n}</button>
            ))}
          </div>
          <input
            className="input input-sm life-custom" type="number" min={1} max={999} inputMode="numeric" placeholder="Other" aria-label="Custom starting life" value={custom}
            onChange={(e) => { setCustom(e.target.value); const n = Number(e.target.value); if (n >= 1) onChange(setStartingLife(game, n)); }}
          />
        </div>
      </section>

      <ol className="life-setup-players">
        {game.players.map((p) => (
          <li key={p.id} className={`panel life-setup-player ${highlighted === p.id ? 'first' : ''}`}>
            <PlayerSetup game={game} player={p} onChange={onChange} />
            {highlighted === p.id && !rolling && <span className="life-first-badge">Goes first</span>}
          </li>
        ))}
      </ol>

      {solo && (
        <section className="panel life-setup-section">
          <p className="muted small">Playing on your own device? List the commanders you're up against to track the commander damage each one deals you. You can add more during the game.</p>
          {(game.opponents ?? []).length > 0 && (
            <ul className="life-opponents">
              {(game.opponents ?? []).map((o) => (
                <li key={o.uid} className="life-cmd-chip">
                  {o.art && <img src={o.art} alt="" />}
                  <span className="truncate">{o.name}</span>
                  <button className="icon-btn sm" aria-label={`Remove ${o.name}`} onClick={() => onChange(removeOpponent(game, o.uid))}>×</button>
                </li>
              ))}
            </ul>
          )}
          <OpponentAdder onAdd={(o) => onChange(addOpponent(game, o))} />
        </section>
      )}

      <div className="life-setup-actions">
        {!solo && <button className="btn" onClick={roll} disabled={!!rolling}><DiceIcon /> Who goes first?</button>}
        <button className="btn btn-primary" onClick={() => onChange(startGame(game))}>Start game</button>
      </div>
    </div>
  );
}

/**
 * Link a deck to a player for the win-rate tracker. The first player given a deck becomes "you" (only
 * your decks are in the app); a deck's commander fills an empty commander slot.
 */
function linkDeck(g: Game, playerId: string, deck: Deck | undefined): Game {
  let x = setDeck(g, playerId, deck?.id);
  if (deck && !x.you) x = setYou(x, playerId);
  const cmd = deck && commanderEntry(deck);
  if (cmd && !x.players.find((p) => p.id === playerId)?.commanders.length) x = setCommanders(x, playerId, [toCommander(cmd.card)]);
  return x;
}

function PlayerSetup({ game, player, onChange }: { game: Game; player: Player; onChange: (g: Game) => void }) {
  const [picking, setPicking] = useState<number | null>(null);
  const { decks } = useDecks();
  const setCmd = (i: number, c: GameCommander | null, deck?: Deck) => {
    const list = [...player.commanders];
    if (c) list[i] = c; else list.splice(i, 1);
    const g = setCommanders(game, player.id, list.filter(Boolean));
    onChange(deck ? linkDeck(g, player.id, deck) : g);
    setPicking(null);
  };
  const isYou = game.you === player.id;
  return (
    <div className="life-player-setup">
      <input className="input" value={player.name} onChange={(e) => onChange(renamePlayer(game, player.id, e.target.value))} aria-label="Player name" maxLength={24} />
      <div className="life-cmd-list">
        {player.commanders.map((c, i) => (
          <span key={c.id + i} className="life-cmd-chip">
            {c.art && <img src={c.art} alt="" />}
            <span className="truncate">{c.name}</span>
            <button className="icon-btn sm" aria-label={`Remove ${c.name}`} onClick={() => setCmd(i, null)}>×</button>
          </span>
        ))}
        {player.commanders.length < 2 && (
          <button className="btn btn-sm" onClick={() => setPicking(player.commanders.length)}>
            {player.commanders.length ? '+ Partner or background' : '+ Commander'}
          </button>
        )}
      </div>
      {picking !== null && <CommanderPicker onPick={(c, deck) => setCmd(picking, c, deck)} onCancel={() => setPicking(null)} />}
      {decks.length > 0 && (
        <div className="life-deck-row">
          <select className="input input-sm" value={player.deckId ?? ''} aria-label={`Deck ${player.name} is playing`}
            onChange={(e) => onChange(linkDeck(game, player.id, decks.find((d) => d.id === e.target.value)))}>
            <option value="">No deck (not tracked)</option>
            {decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <label className="radio small" title="Your games are recorded against your deck's win rate">
            <input type="checkbox" checked={isYou} onChange={(e) => onChange(setYou(game, e.target.checked ? player.id : undefined))} /> This is me
          </label>
        </div>
      )}
    </div>
  );
}

const toCommander = (card: Card): GameCommander => ({ id: card.id, name: card.name, art: cardImage(card, 'art_crop') });

/** Pick a commander from a saved deck, or search Scryfall for any commander. */
function CommanderPicker({ onPick, onCancel }: { onPick: (c: GameCommander, deck?: Deck) => void; onCancel: () => void }) {
  const { decks } = useDecks();
  const withCommander = decks.map((d) => ({ d, e: commanderEntry(d) })).filter((x) => x.e);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Card[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const search = async (e: FormEvent) => {
    e.preventDefault();
    if (!q.trim()) return;
    setBusy(true);
    setError('');
    try {
      const list = await searchCards(`${q.trim()} is:commander`);
      setResults(list.data.slice(0, 12));
      if (!list.data.length) setError('No commanders match.');
    } catch {
      setResults([]);
      setError('No commanders match, or Scryfall could not be reached.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="life-picker">
      {withCommander.length > 0 && (
        <label className="life-picker-row">
          <span className="label">From my decks</span>
          <select className="input input-sm" defaultValue="" onChange={(e) => { const x = withCommander.find((w) => w.d.id === e.target.value); if (x?.e) onPick(toCommander(x.e.card), x.d); }}>
            <option value="" disabled>Choose a deck…</option>
            {withCommander.map(({ d, e }) => <option key={d.id} value={d.id}>{d.name} ({e!.card.name})</option>)}
          </select>
        </label>
      )}
      <form className="life-picker-row" onSubmit={search}>
        <span className="label">Search Scryfall</span>
        <span className="life-picker-search">
          <input className="input input-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Commander name" aria-label="Search for a commander" />
          <button className="btn btn-sm" disabled={busy}>{busy ? '…' : 'Find'}</button>
        </span>
      </form>
      {error && <p className="muted small">{error}</p>}
      {results.length > 0 && (
        <ul className="life-picker-results">
          {results.map((c) => (
            <li key={c.id}><button className="life-picker-result" onClick={() => onPick(toCommander(c))}>
              {cardImage(c, 'art_crop') && <img src={cardImage(c, 'art_crop')} alt="" loading="lazy" />}
              <span>{c.name}</span>
            </button></li>
          ))}
        </ul>
      )}
      <button className="link-btn small" onClick={onCancel}>Cancel</button>
    </div>
  );
}
