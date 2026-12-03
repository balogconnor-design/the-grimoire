// Win-rate tracker: game results recorded against your decks, from the life tracker or entered by
// hand, and the stats the deck's Metrics and its tile show. Pure functions apart from the hooks at the end.

import { useMemo } from 'react';
import { currentTurn, lethalCommanderDamage, LETHAL_POISON, turnsTracked, type Game, type Player } from './game';
import { gameResultsT } from './store';
import type { GameMethod, GameOutcome, GameResult } from '../types';

export const OUTCOME_LABEL: Record<GameOutcome, string> = { win: 'Win', loss: 'Loss', draw: 'Draw' };
export const OUTCOME_SHORT: Record<GameOutcome, string> = { win: 'W', loss: 'L', draw: 'D' };

/** The methods offered for each outcome, in menu order, with their labels. */
export const METHODS: Record<GameOutcome, [GameMethod, string][]> = {
  win: [
    ['combat', 'Combat damage / life loss'],
    ['commander', 'Commander damage'],
    ['poison', 'Poison'],
    ['decked', 'Opponents decked out'],
    ['altwin', 'Alternate win card'],
    ['combo', 'Combo'],
    ['concede', 'Opponents conceded'],
    ['other', 'Other'],
  ],
  loss: [
    ['combat', 'Life loss'],
    ['commander', 'Commander damage'],
    ['poison', 'Poison'],
    ['decked', 'Decked (drew from an empty library)'],
    ['altwin', "An opponent's alternate win"],
    ['combo', 'Combo'],
    ['losecard', 'Lose-the-game card'],
    ['concede', 'I conceded'],
    ['other', 'Other'],
  ],
  draw: [
    ['simultaneous', 'Everyone lost at once'],
    ['drawcard', 'A card that makes the game a draw'],
    ['other', 'Other'],
  ],
};

/** Methods that take a card name (or a few words) as detail, and the prompt for it. */
export const DETAIL_PROMPT: Partial<Record<GameMethod, string>> = {
  commander: 'Which commander? (optional)',
  altwin: 'Which card? e.g. Thassa\'s Oracle',
  combo: 'Which cards? (optional)',
  losecard: 'Which card? e.g. Phage the Untouchable',
  drawcard: 'Which card? e.g. Divine Intervention',
  other: 'What happened?',
};

export const methodLabel = (outcome: GameOutcome, method: GameMethod | undefined) =>
  (method && METHODS[outcome].find(([m]) => m === method)?.[1]) ?? '';

export const isMethodFor = (outcome: GameOutcome, method: GameMethod | undefined) => !!method && METHODS[outcome].some(([m]) => m === method);

// ---------- Stats ----------

export interface Record3 { wins: number; losses: number; draws: number; games: number; /** Wins out of every game, draws included (0–1). */ rate: number }

export function record(results: GameResult[]): Record3 {
  const r = { wins: 0, losses: 0, draws: 0 };
  for (const x of results) {
    if (x.outcome === 'win') r.wins++;
    else if (x.outcome === 'loss') r.losses++;
    else r.draws++;
  }
  const games = r.wins + r.losses + r.draws;
  return { ...r, games, rate: games ? r.wins / games : 0 };
}

/** "7–3" or "7–3–1" (wins–losses–draws). */
export const recordText = (r: Record3) => `${r.wins}–${r.losses}${r.draws ? `–${r.draws}` : ''}`;
export const pctText = (r: Record3) => `${Math.round(r.rate * 100)}%`;
export const recordTitle = (r: Record3) =>
  `${r.wins} win${r.wins === 1 ? '' : 's'}, ${r.losses} loss${r.losses === 1 ? '' : 'es'}${r.draws ? `, ${r.draws} draw${r.draws === 1 ? '' : 's'}` : ''} (${pctText(r)} won)`;

/** Newest first. */
export const sortResults = (results: GameResult[]) => [...results].sort((a, b) => b.playedAt - a.playedAt || b.createdAt - a.createdAt);

export interface MethodCount { method: GameMethod; label: string; count: number; /** Most named cards / commanders, most first. */ details: { name: string; count: number }[] }

/** How games of one outcome ended, most common first. */
export function methodBreakdown(results: GameResult[], outcome: GameOutcome): MethodCount[] {
  const by = new Map<GameMethod, { count: number; details: Map<string, number> }>();
  for (const r of results) {
    if (r.outcome !== outcome || !r.method) continue;
    const m = by.get(r.method) ?? { count: 0, details: new Map<string, number>() };
    m.count++;
    const d = r.detail?.trim();
    if (d && r.method !== 'other') m.details.set(d, (m.details.get(d) ?? 0) + 1);
    by.set(r.method, m);
  }
  return [...by].map(([method, m]) => ({
    method, label: methodLabel(outcome, method), count: m.count,
    details: [...m.details].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  })).sort((a, b) => b.count - a.count);
}

export function winTurns(results: GameResult[]): { average?: number; fastest?: number; counted: number } {
  const turns = results.filter((r) => r.outcome === 'win' && r.turn && r.turn > 0).map((r) => r.turn!);
  if (!turns.length) return { counted: 0 };
  return { average: turns.reduce((a, b) => a + b, 0) / turns.length, fastest: Math.min(...turns), counted: turns.length };
}

/** Record by number of players (games without a pod size are left out). */
export function byPodSize(results: GameResult[]): { players: number; record: Record3 }[] {
  const by = new Map<number, GameResult[]>();
  for (const r of results) if (r.players && r.players > 0) by.set(r.players, [...(by.get(r.players) ?? []), r]);
  return [...by].sort((a, b) => a[0] - b[0]).map(([players, list]) => ({ players, record: record(list) }));
}

/** Record against each opposing commander (or player) faced, most played first. */
export function byOpponent(results: GameResult[]): { name: string; record: Record3 }[] {
  const by = new Map<string, { name: string; list: GameResult[] }>();
  for (const r of results) {
    for (const name of new Set((r.opponents ?? []).map((o) => o.trim()).filter(Boolean))) {
      const k = name.toLowerCase();
      const e = by.get(k) ?? { name, list: [] };
      e.list.push(r);
      by.set(k, e);
    }
  }
  return [...by.values()].map((e) => ({ name: e.name, record: record(e.list) }))
    .sort((a, b) => b.record.games - a.record.games || b.record.rate - a.record.rate || a.name.localeCompare(b.name));
}

// ---------- From a life tracker game ----------

/** The result row for a tracked game has a fixed id, so recording it again replaces it. */
export const gameResultId = (gameId: string) => `game:${gameId}`;

/** What the result form starts with. Everything is optional: the player confirms or changes it. */
export interface ResultDraft {
  deckId?: string;
  outcome?: GameOutcome;
  method?: GameMethod;
  detail?: string;
  turn?: number;
  players?: number;
  opponents: string[];
}

/** A player's commanders as one name ("Tymna + Thrasios"), or their name if they have none. */
const playerLabel = (p: Player) => (p.commanders.length ? p.commanders.map((c) => c.name).join(' + ') : p.name);

/** The name of whatever dealt this player lethal commander damage. */
function lethalSourceName(g: Game, p: Player): string | undefined {
  const key = lethalCommanderDamage(p)[0];
  if (!key) return undefined;
  if (key.startsWith('opp:')) return g.opponents?.find((o) => `opp:${o.uid}` === key)?.name;
  const [pid, i] = key.split(':');
  const src = g.players.find((x) => x.id === pid);
  return src ? src.commanders[Number(i)]?.name ?? `${src.name}'s commander` : undefined;
}

/** How a player died, from the game state, if it shows. */
function deathCause(g: Game, p: Player): { method: GameMethod; detail?: string } | undefined {
  if ((p.counters.poison ?? 0) >= LETHAL_POISON) return { method: 'poison' };
  const cmd = lethalSourceName(g, p);
  if (cmd) return { method: 'commander', detail: cmd };
  if (p.life <= 0) return { method: 'combat' };
  return undefined;
}

const dead = (p: Player) => p.eliminated || p.life <= 0 || (p.counters.poison ?? 0) >= LETHAL_POISON || lethalCommanderDamage(p).length > 0;

/**
 * Fill in the result form from the game: who "you" are and your deck, whether you won or lost (when the
 * table shows it), how (poison, 21 commander damage or 0 life), the turn, the pod and who you faced.
 */
export function suggestResult(g: Game, youId = g.you): ResultDraft {
  const you = g.players.find((p) => p.id === youId);
  const solo = g.players.length === 1;
  const others = g.players.filter((p) => p.id !== youId);
  const opponents = solo ? (g.opponents ?? []).map((o) => o.name) : others.map(playerLabel);
  const players = solo ? ((g.opponents ?? []).length ? (g.opponents ?? []).length + 1 : undefined) : g.players.length;
  const draft: ResultDraft = { deckId: you?.deckId, opponents, players, turn: turnsTracked(g) ? currentTurn(g)?.round : undefined };
  if (!you) return draft;

  if (dead(you)) {
    const alive = others.filter((p) => !dead(p));
    if (!solo && !alive.length) return { ...draft, outcome: 'draw', method: 'simultaneous' };
    return { ...draft, outcome: 'loss', ...deathCause(g, you) };
  }
  if (!solo && others.length && others.every(dead)) {
    // Won: the most common way the others went out.
    const causes = others.map((p) => deathCause(g, p)).filter((c) => c != null);
    const count = new Map<GameMethod, number>();
    for (const c of causes) count.set(c.method, (count.get(c.method) ?? 0) + 1);
    const method = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { ...draft, outcome: 'win', method };
  }
  return draft;
}

// ---------- Hooks ----------

/** Every deck's record, keyed by deck id (recomputed only when results change). */
let cache: { rows: GameResult[]; map: Map<string, Record3> } | null = null;
export function useDeckRecords(): Map<string, Record3> {
  const rows = gameResultsT.useAll();
  if (cache?.rows !== rows) {
    const by = new Map<string, GameResult[]>();
    for (const r of rows) by.set(r.deckId, [...(by.get(r.deckId) ?? []), r]);
    cache = { rows, map: new Map([...by].map(([id, list]) => [id, record(list)])) };
  }
  return cache.map;
}

/** One deck's results, newest first. */
export function useDeckResults(deckId: string): GameResult[] {
  const rows = gameResultsT.useAll();
  return useMemo(() => sortResults(rows.filter((r) => r.deckId === deckId)), [rows, deckId]);
}
