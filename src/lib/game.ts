// Life tracker game state. Pure functions only: every change returns a new Game, and the undo/redo
// history is part of the state, so a game can be saved, resumed and (some day) synced as plain data.

export interface GameCommander {
  /** Scryfall card id. */
  id: string;
  name: string;
  /** art_crop image URL, shown on the player's panel. */
  art?: string;
}

export interface Token { id: string; name: string; count: number; art?: string }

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
}

/** The part of a game that undo/redo restores. */
export interface GameCore {
  players: Player[];
  monarch?: string;
  initiative?: string;
}

export interface Game extends GameCore {
  id: string;
  createdAt: number;
  updatedAt: number;
  startingLife: number;
  started: boolean;
  /** Picked by "Who goes first" (not an undoable action). */
  firstPlayer?: string;
  past: GameCore[];
  future: GameCore[];
  /** Last undoable action, for grouping rapid repeated taps into one undo step. */
  last?: { key: string; at: number };
}

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const LETHAL_COMMANDER_DAMAGE = 21;
export const LETHAL_POISON = 10;
/** Taps on the same control within this long are one undo step. */
export const GROUP_MS = 1500;
/** Undo steps kept: plenty for a long game, small enough to save on every tap. */
export const HISTORY_LIMIT = 500;

export const BUILT_IN_COUNTERS = ['poison', 'energy', 'experience', 'rad'] as const;
export const COUNTER_LABELS: Record<string, string> = { poison: 'Poison', energy: 'Energy', experience: 'Experience', rad: 'Rad' };
export const COMMON_TOKENS = ['Treasure', 'Clue', 'Food', 'Blood', 'Soldier', 'Zombie', 'Spirit', 'Goblin', 'Elf Warrior', 'Saproling', 'Thopter', 'Beast'];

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

const core = (g: Game): GameCore => ({ players: g.players, monarch: g.monarch, initiative: g.initiative });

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

/** Commander damage also changes life by the same amount (negative delta heals both). */
export function changeCommanderDamage(g: Game, targetId: string, sourceId: string, commanderIndex: number, delta: number, now?: number): Game {
  const key = cmdKey(sourceId, commanderIndex);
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
    const same = p.tokens.find((t) => t.name.toLowerCase() === n.toLowerCase() && (!art || t.art === art));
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

/** Pick a random active player to go first. `random` is injectable for tests. */
export function pickFirstPlayer(g: Game, random = Math.random): Game {
  const active = g.players.filter((p) => !p.eliminated);
  if (!active.length) return g;
  const p = active[Math.min(active.length - 1, Math.floor(random() * active.length))];
  return edit(g, (x) => ({ ...x, firstPlayer: p.id }));
}

/** Start play: everyone at starting life, with a clean history. */
export const startGame = (g: Game, now = Date.now()): Game => ({
  ...g, started: true, past: [], future: [], last: undefined, updatedAt: now,
  players: g.players.map((p) => ({ ...p, life: g.startingLife })),
});

/** Same players, names and commanders, fresh totals. */
export function rematch(g: Game, now = Date.now()): Game {
  return {
    ...newGame(g.players.length, g.startingLife, now),
    players: g.players.map((p) => ({ ...newPlayer(0, g.startingLife), id: p.id, name: p.name, commanders: p.commanders, background: p.background })),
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
