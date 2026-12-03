// Life tracker game state. Pure functions only: every change returns a new Game, and the undo/redo
// history is part of the state, so a game can be saved, resumed and (some day) synced as plain data.

export interface GameCommander {
  /** Scryfall card id. */
  id: string;
  name: string;
  /** art_crop image URL, shown on the player's panel. */
  art?: string;
}

/** A stack of identical tokens. Counters and keywords apply to every token in the stack. */
export interface Token {
  id: string;
  name: string;
  count: number;
  art?: string;
  /** e.g. { '+1/+1': 2, Shield: 1 } on each token of the stack. */
  counters?: Record<string, number>;
  /** e.g. ['Flying', 'Haste']. */
  keywords?: string[];
}

/** An opposing commander in a 1-player game (there are no other players to take it from). */
export interface Opponent {
  /** Unique within the game (the same commander can be faced twice). */
  uid: string;
  name: string;
  /** Scryfall card id, when picked from a deck or search. */
  id?: string;
  art?: string;
}

export type Background =
  | { kind: 'theme' }
  | { kind: 'color'; color: string }
  | { kind: 'gradient'; from: string; to: string }
  | { kind: 'art' }
  | { kind: 'image'; imageId: string };

export interface Player {
  id: string;
  name: string;
  life: number;
  commanders: GameCommander[];
  eliminated: boolean;
  /** Damage taken, keyed by `${sourcePlayerId}:${commanderIndex}` (partners count separately). */
  cmdDamage: Record<string, number>;
  /** Times each of this player's commanders has been cast (same order as `commanders`). */
  casts: number[];
  counters: Record<string, number>;
  tokens: Token[];
  background?: Background;
  /** The saved deck this player is playing (picked at setup), for the win-rate tracker. */
  deckId?: string;
}

/** Whose turn it is. `round` goes up each time play passes back around the table (turn 1 = everyone's first turn). */
export interface TurnState {
  player: string;
  round: number;
  /** Individual turns taken so far, counting the one in progress. */
  total: number;
}

/** The part of a game that undo/redo restores. */
export interface GameCore {
  players: Player[];
  monarch?: string;
  initiative?: string;
  /** Opposing commanders that deal commander damage without being players (1-player games). */
  opponents?: Opponent[];
  /** Set once "Pass turn" is used; before that it's turn 1 of the first player (see currentTurn). */
  turn?: TurnState;
}

export interface Game extends GameCore {
  id: string;
  createdAt: number;
  updatedAt: number;
  startingLife: number;
  started: boolean;
  /** Picked by "Who goes first" (not an undoable action). */
  firstPlayer?: string;
  /** The player who is "you": their result is recorded against their deck (lib/results.ts). */
  you?: string;
  past: GameCore[];
  future: GameCore[];
  /** Last undoable action, for grouping rapid repeated taps into one undo step. */
  last?: { key: string; at: number };
}

/** 1 = solo: track your own life, counters and tokens (opponents' commanders can still deal damage). */
export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 6;
export const LETHAL_COMMANDER_DAMAGE = 21;
export const LETHAL_POISON = 10;
/** Taps on the same control within this long are one undo step. */
export const GROUP_MS = 1500;
/** Undo steps kept: plenty for a long game, small enough to save on every tap. */
export const HISTORY_LIMIT = 500;

export const BUILT_IN_COUNTERS = ['poison', 'energy', 'experience', 'rad'] as const;
/** Shown as symbols next to the life total (LifeTable.tsx) rather than in the bottom bar. */
export const BADGE_COUNTERS = ['poison', 'energy', 'rad'] as const;
export const COUNTER_LABELS: Record<string, string> = { poison: 'Poison', energy: 'Energy', experience: 'Experience', rad: 'Rad' };
export const COMMON_TOKENS = ['Treasure', 'Clue', 'Food', 'Blood', 'Soldier', 'Zombie', 'Spirit', 'Goblin', 'Elf Warrior', 'Saproling', 'Thopter', 'Beast'];
export const TOKEN_COUNTERS = ['+1/+1', '-1/-1'];
export const TOKEN_KEYWORDS = ['Flying', 'Haste', 'Vigilance', 'Trample', 'Lifelink', 'Deathtouch', 'First strike', 'Double strike', 'Menace', 'Reach', 'Hexproof', 'Indestructible', 'Ward'];

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function newPlayer(index: number, life: number): Player {
  return { id: uid(), name: `Player ${index + 1}`, life, commanders: [], eliminated: false, cmdDamage: {}, casts: [], counters: {}, tokens: [] };
}

export function newGame(players: number, startingLife: number, now = Date.now()): Game {
  const n = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(players)));
  return {
    id: uid(), createdAt: now, updatedAt: now, startingLife, started: false,
    players: Array.from({ length: n }, (_, i) => newPlayer(i, startingLife)), past: [], future: [],
  };
}

const core = (g: Game): GameCore => ({ players: g.players, monarch: g.monarch, initiative: g.initiative, opponents: g.opponents, turn: g.turn });

/**
 * Apply an undoable change. `key` names the control (e.g. "life:<player>"): repeated changes with the
 * same key within GROUP_MS share one undo step, so ten quick taps undo together.
 */
export function act(g: Game, key: string, change: (c: GameCore) => GameCore, now = Date.now()): Game {
  const next = change(core(g));
  const grouped = g.last && g.last.key === key && now - g.last.at <= GROUP_MS && g.past.length > 0;
  const past = grouped ? g.past : [...g.past, core(g)].slice(-HISTORY_LIMIT);
  return { ...g, ...next, past, future: [], last: { key, at: now }, updatedAt: now };
}

export function undo(g: Game, now = Date.now()): Game {
  const prev = g.past[g.past.length - 1];
  if (!prev) return g;
  return { ...g, ...prev, past: g.past.slice(0, -1), future: [core(g), ...g.future], last: undefined, updatedAt: now };
}

export function redo(g: Game, now = Date.now()): Game {
  const next = g.future[0];
  if (!next) return g;
  return { ...g, ...next, past: [...g.past, core(g)], future: g.future.slice(1), last: undefined, updatedAt: now };
}

/** Setup edits (names, commanders, player count) change the game without being undo steps. */
export function edit(g: Game, change: (g: Game) => Game, now = Date.now()): Game {
  return { ...change(g), updatedAt: now };
}

const mapPlayer = (c: GameCore, id: string, fn: (p: Player) => Player): GameCore => ({ ...c, players: c.players.map((p) => (p.id === id ? fn(p) : p)) });

// ---------- Actions ----------

export const changeLife = (g: Game, playerId: string, delta: number, now?: number) =>
  act(g, `life:${playerId}`, (c) => mapPlayer(c, playerId, (p) => ({ ...p, life: p.life + delta })), now);

export const cmdKey = (sourcePlayerId: string, commanderIndex: number) => `${sourcePlayerId}:${commanderIndex}`;

/**
 * Commander damage also changes life by the same amount (negative delta heals both). The source is
 * another player's commander (`sourceId` + index), or an opposing commander (`opp:<uid>`, index 0).
 */
export function changeCommanderDamage(g: Game, targetId: string, sourceId: string, commanderIndex: number, delta: number, now?: number): Game {
  const key = sourceId.startsWith('opp:') ? sourceId : cmdKey(sourceId, commanderIndex);
  return act(g, `cmd:${targetId}:${key}`, (c) => mapPlayer(c, targetId, (p) => {
    const before = p.cmdDamage[key] ?? 0;
    const after = Math.max(0, before + delta);
    return { ...p, cmdDamage: { ...p.cmdDamage, [key]: after }, life: p.life - (after - before) };
  }), now);
}

export function changeCasts(g: Game, playerId: string, commanderIndex: number, delta: number, now?: number): Game {
  return act(g, `tax:${playerId}:${commanderIndex}`, (c) => mapPlayer(c, playerId, (p) => {
    const casts = [...p.casts];
    while (casts.length <= commanderIndex) casts.push(0);
    casts[commanderIndex] = Math.max(0, casts[commanderIndex] + delta);
    return { ...p, casts };
  }), now);
}

/** Commander tax for the next cast: {2} for each previous cast. */
export const commanderTax = (casts: number) => 2 * Math.max(0, casts);

export function changeCounter(g: Game, playerId: string, counter: string, delta: number, now?: number): Game {
  return act(g, `counter:${playerId}:${counter}`, (c) => mapPlayer(c, playerId, (p) => ({
    ...p, counters: { ...p.counters, [counter]: Math.max(0, (p.counters[counter] ?? 0) + delta) },
  })), now);
}

/** Add a counter type at 0 (e.g. a custom one), so it shows on the panel. */
export function addCounter(g: Game, playerId: string, counter: string, now?: number): Game {
  const name = counter.trim();
  if (!name) return g;
  return act(g, `addcounter:${playerId}`, (c) => mapPlayer(c, playerId, (p) => (name in p.counters ? p : { ...p, counters: { ...p.counters, [name]: 0 } })), now);
}

export function removeCounter(g: Game, playerId: string, counter: string, now?: number): Game {
  return act(g, `rmcounter:${playerId}:${counter}`, (c) => mapPlayer(c, playerId, (p) => {
    const counters = { ...p.counters };
    delete counters[counter];
    return { ...p, counters };
  }), now);
}

export function addToken(g: Game, playerId: string, name: string, art?: string, now?: number): Game {
  const n = name.trim();
  if (!n) return g;
  return act(g, `addtoken:${playerId}`, (c) => mapPlayer(c, playerId, (p) => {
    // Join a plain stack of the same token; a stack with counters or keywords stays as it is.
    const same = p.tokens.find((t) => t.name.toLowerCase() === n.toLowerCase() && (!art || t.art === art) && isPlainToken(t));
    return same ? { ...p, tokens: p.tokens.map((t) => (t === same ? { ...t, count: t.count + 1 } : t)) } : { ...p, tokens: [...p.tokens, { id: uid(), name: n, count: 1, art }] };
  }), now);
}

export function changeToken(g: Game, playerId: string, tokenId: string, delta: number, now?: number): Game {
  return act(g, `token:${playerId}:${tokenId}`, (c) => mapPlayer(c, playerId, (p) => ({
    ...p, tokens: p.tokens.map((t) => (t.id === tokenId ? { ...t, count: Math.max(0, t.count + delta) } : t)),
  })), now);
}

export function removeToken(g: Game, playerId: string, tokenId: string, now?: number): Game {
  return act(g, `rmtoken:${playerId}:${tokenId}`, (c) => mapPlayer(c, playerId, (p) => ({ ...p, tokens: p.tokens.filter((t) => t.id !== tokenId) })), now);
}

export const isPlainToken = (t: Token) => !Object.values(t.counters ?? {}).some((n) => n > 0) && !(t.keywords ?? []).length;

const mapToken = (c: GameCore, playerId: string, tokenId: string, fn: (t: Token) => Token) =>
  mapPlayer(c, playerId, (p) => ({ ...p, tokens: p.tokens.map((t) => (t.id === tokenId ? fn(t) : t)) }));

/** A counter on every token of a stack (0 removes it). */
export function changeTokenCounter(g: Game, playerId: string, tokenId: string, counter: string, delta: number, now?: number): Game {
  const name = counter.trim();
  if (!name) return g;
  return act(g, `tokcounter:${playerId}:${tokenId}:${name}`, (c) => mapToken(c, playerId, tokenId, (t) => {
    const counters = { ...(t.counters ?? {}) };
    const n = Math.max(0, (counters[name] ?? 0) + delta);
    if (n) counters[name] = n; else delete counters[name];
    return { ...t, counters };
  }), now);
}

/** Give or take away a keyword on every token of a stack. */
export function toggleTokenKeyword(g: Game, playerId: string, tokenId: string, keyword: string, now?: number): Game {
  const kw = keyword.trim();
  if (!kw) return g;
  return act(g, `tokkw:${playerId}:${tokenId}:${kw}`, (c) => mapToken(c, playerId, tokenId, (t) => {
    const has = (t.keywords ?? []).some((k) => k.toLowerCase() === kw.toLowerCase());
    return { ...t, keywords: has ? (t.keywords ?? []).filter((k) => k.toLowerCase() !== kw.toLowerCase()) : [...(t.keywords ?? []), kw] };
  }), now);
}

/** Take one token out of a stack into its own stack (same counters and keywords), to change it alone. */
export function splitToken(g: Game, playerId: string, tokenId: string, now?: number): Game {
  return act(g, `split:${playerId}:${tokenId}`, (c) => mapPlayer(c, playerId, (p) => {
    const i = p.tokens.findIndex((t) => t.id === tokenId);
    const t = p.tokens[i];
    if (!t || t.count < 2) return p;
    const tokens = [...p.tokens];
    tokens.splice(i, 1, { ...t, count: t.count - 1 }, { ...t, id: uid(), count: 1 });
    return { ...p, tokens };
  }), now);
}

// ---------- Opposing commanders (1-player games) ----------

export const opponentKey = (o: Opponent) => `opp:${o.uid}`;

export function addOpponent(g: Game, o: Omit<Opponent, 'uid'>, now?: number): Game {
  const name = o.name.trim();
  if (!name) return g;
  return act(g, 'addopp', (c) => ({ ...c, opponents: [...(c.opponents ?? []), { ...o, name, uid: uid() }] }), now);
}

export function removeOpponent(g: Game, opponentUid: string, now?: number): Game {
  return act(g, `rmopp:${opponentUid}`, (c) => ({ ...c, opponents: (c.opponents ?? []).filter((o) => o.uid !== opponentUid) }), now);
}

/** Monarch / initiative: one holder at a time; giving it to the holder takes it away. */
export function toggleMarker(g: Game, marker: 'monarch' | 'initiative', playerId: string, now?: number): Game {
  return act(g, `marker:${marker}`, (c) => ({ ...c, [marker]: c[marker] === playerId ? undefined : playerId }), now);
}

export function setEliminated(g: Game, playerId: string, eliminated: boolean, now?: number): Game {
  return act(g, `elim:${playerId}`, (c) => ({
    ...mapPlayer(c, playerId, (p) => ({ ...p, eliminated })),
    // An eliminated player can't stay monarch or keep the initiative.
    ...(eliminated && c.monarch === playerId ? { monarch: undefined } : {}),
    ...(eliminated && c.initiative === playerId ? { initiative: undefined } : {}),
  }), now);
}

export function setBackground(g: Game, playerId: string, background: Background | undefined, now?: number): Game {
  return edit(g, (x) => ({ ...x, players: x.players.map((p) => (p.id === playerId ? { ...p, background } : p)) }), now);
}

// ---------- Turns ----------

/** Seats in turn order, starting with whoever went first. */
const turnOrder = (g: GameCore & { firstPlayer?: string }) => {
  const start = Math.max(0, g.players.findIndex((p) => p.id === g.firstPlayer));
  return [...g.players.slice(start), ...g.players.slice(0, start)];
};

/** Whose turn it is (turn 1 of the first player until "Pass turn" is first used). */
export function currentTurn(g: Game): TurnState | undefined {
  if (g.turn && g.players.some((p) => p.id === g.turn!.player)) return g.turn;
  const first = turnOrder(g).find((p) => !p.eliminated);
  return first ? { player: first.id, round: 1, total: 1 } : undefined;
}

/** True once turns have actually been passed, so the turn number means something. */
export const turnsTracked = (g: Game) => (g.turn?.total ?? 1) > 1;

/** The next player still in the game takes their turn; going back around the table starts a new round. */
export function passTurn(g: Game, now?: number): Game {
  const cur = currentTurn(g);
  if (!cur) return g;
  const order = turnOrder(g);
  const at = order.findIndex((p) => p.id === cur.player);
  for (let step = 1; step <= order.length; step++) {
    const i = (at + step) % order.length;
    if (order[i].eliminated) continue;
    const turn: TurnState = { player: order[i].id, round: cur.round + (i <= at ? 1 : 0), total: cur.total + 1 };
    // Its own key each time: every pass is a separate undo step.
    return act(g, `turn:${turn.total}`, (c) => ({ ...c, turn }), now);
  }
  return g;
}

// ---------- Setup ----------

export function setPlayerCount(g: Game, n: number): Game {
  const count = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, n));
  return edit(g, (x) => {
    const players = x.players.slice(0, count);
    while (players.length < count) players.push(newPlayer(players.length, x.startingLife));
    return { ...x, players, firstPlayer: players.some((p) => p.id === x.firstPlayer) ? x.firstPlayer : undefined };
  });
}

export function setStartingLife(g: Game, life: number): Game {
  const l = Math.max(1, Math.round(life));
  return edit(g, (x) => ({ ...x, startingLife: l, players: x.players.map((p) => ({ ...p, life: l })) }));
}

export const renamePlayer = (g: Game, playerId: string, name: string) =>
  edit(g, (x) => ({ ...x, players: x.players.map((p) => (p.id === playerId ? { ...p, name } : p)) }));

export const setCommanders = (g: Game, playerId: string, commanders: GameCommander[]) =>
  edit(g, (x) => ({ ...x, players: x.players.map((p) => (p.id === playerId ? { ...p, commanders: commanders.slice(0, 2), casts: [] } : p)) }));

/** Link a saved deck to a player (undefined unlinks it). */
export const setDeck = (g: Game, playerId: string, deckId: string | undefined) =>
  edit(g, (x) => ({ ...x, players: x.players.map((p) => (p.id === playerId ? { ...p, deckId } : p)) }));

/** Mark a player as "you" (only one at a time; undefined clears it). */
export const setYou = (g: Game, playerId: string | undefined) => edit(g, (x) => ({ ...x, you: playerId }));

/** Pick a random active player to go first. `random` is injectable for tests. */
export function pickFirstPlayer(g: Game, random = Math.random): Game {
  const active = g.players.filter((p) => !p.eliminated);
  if (!active.length) return g;
  const p = active[Math.min(active.length - 1, Math.floor(random() * active.length))];
  return edit(g, (x) => ({ ...x, firstPlayer: p.id }));
}

/** Start play: everyone at starting life, with a clean history. */
export const startGame = (g: Game, now = Date.now()): Game => ({
  ...g, started: true, past: [], future: [], last: undefined, turn: undefined, updatedAt: now,
  players: g.players.map((p) => ({ ...p, life: g.startingLife })),
});

/** Same players, names and commanders, fresh totals. */
export function rematch(g: Game, now = Date.now()): Game {
  return {
    ...newGame(g.players.length, g.startingLife, now),
    players: g.players.map((p) => ({ ...newPlayer(0, g.startingLife), id: p.id, name: p.name, commanders: p.commanders, background: p.background, deckId: p.deckId })),
    opponents: g.opponents,
    you: g.you,
  };
}

// ---------- Warnings ----------

/** Commander damage keys at or over 21 for a player. */
export const lethalCommanderDamage = (p: Player) => Object.entries(p.cmdDamage).filter(([, n]) => n >= LETHAL_COMMANDER_DAMAGE).map(([k]) => k);

export function warnings(p: Player): string[] {
  const out: string[] = [];
  if (p.life <= 0) out.push('0 life');
  if (lethalCommanderDamage(p).length) out.push('21 commander damage');
  if ((p.counters.poison ?? 0) >= LETHAL_POISON) out.push('10 poison');
  return out;
}
