import { beforeEach, describe, expect, it } from 'vitest';
import { makeBackup, parseBackup, restoreBackup } from '../src/lib/backup';
import { newDeck } from '../src/lib/actions';
import {
  changeCommanderDamage, changeCounter, changeLife, currentTurn, newGame, passTurn, rematch, setCommanders, setDeck, setEliminated, setYou, startGame, turnsTracked, undo,
  addOpponent, type Game,
} from '../src/lib/game';
import { byOpponent, byPodSize, gameResultId, methodBreakdown, record, recordText, suggestResult, winTurns } from '../src/lib/results';
import { deleteDeck, gameResultsT, saveDeck } from '../src/lib/store';
import type { GameResult } from '../src/types';
import { freshDb } from './helpers';

const start = (n = 4) => startGame(newGame(n, 40, 0), 0);
const ids = (g: Game) => g.players.map((p) => p.id);

let n = 0;
const res = (over: Partial<GameResult>): GameResult => {
  n++;
  return { id: `r${n}`, deckId: 'd1', outcome: 'win', source: 'manual', playedAt: n, createdAt: n, updatedAt: n, ...over };
};

describe('turn counter', () => {
  it('starts on turn 1 with whoever goes first and counts rounds around the table', () => {
    let g = { ...newGame(3, 40, 0) };
    g = { ...g, firstPlayer: g.players[1].id };
    g = startGame(g, 0);
    const [a, b, c] = ids(g);
    expect(currentTurn(g)).toEqual({ player: b, round: 1, total: 1 });
    expect(turnsTracked(g)).toBe(false);
    g = passTurn(g, 1);
    expect(currentTurn(g)).toMatchObject({ player: c, round: 1 });
    g = passTurn(g, 2);
    expect(currentTurn(g)).toMatchObject({ player: a, round: 1 }); // a sits before b, but plays after c
    g = passTurn(g, 3);
    expect(currentTurn(g)).toEqual({ player: b, round: 2, total: 4 });
    expect(turnsTracked(g)).toBe(true);
  });

  it('skips eliminated players, and undo takes a pass back', () => {
    let g = start(3);
    const [a, b, c] = ids(g);
    g = setEliminated(g, b, true, 0);
    g = passTurn(g, 10);
    expect(currentTurn(g)?.player).toBe(c);
    g = passTurn(g, 20);
    expect(currentTurn(g)).toMatchObject({ player: a, round: 2 });
    g = undo(g);
    expect(currentTurn(g)).toMatchObject({ player: c, round: 1 });
  });

  it('counts your own turns in a 1-player game', () => {
    let g = start(1);
    g = passTurn(passTurn(g, 1), 2);
    expect(currentTurn(g)).toMatchObject({ player: g.players[0].id, round: 3 });
  });

  it('a rematch keeps who you are and the decks, with a fresh turn count', () => {
    let g = start(2);
    g = setDeck(setYou(g, g.players[0].id), g.players[0].id, 'deck-1');
    g = passTurn(g, 1);
    const r = rematch(g, 5);
    expect(r.you).toBe(g.players[0].id);
    expect(r.players[0].deckId).toBe('deck-1');
    expect(r.turn).toBeUndefined();
  });
});

describe('result suggested from the table', () => {
  const setup = () => {
    let g = start(3);
    const [me, b, c] = ids(g);
    g = setCommanders(g, b, [{ id: 'x', name: 'Atraxa' }]);
    g = setDeck(setYou(g, me), me, 'd1');
    return { g, me, b, c };
  };

  it('fills in your deck, the pod, who you faced and the turn', () => {
    let { g } = setup();
    expect(suggestResult(g)).toMatchObject({ deckId: 'd1', players: 3, opponents: ['Atraxa', 'Player 3'], turn: undefined });
    expect(suggestResult(g).outcome).toBeUndefined();
    g = passTurn(passTurn(passTurn(g, 1), 2), 3);
    expect(suggestResult(g).turn).toBe(2);
  });

  it('a loss to 21 commander damage names the commander', () => {
    let { g, me, b } = setup();
    g = changeCommanderDamage(g, me, b, 0, 21, 1);
    expect(suggestResult(g)).toMatchObject({ outcome: 'loss', method: 'commander', detail: 'Atraxa' });
  });

  it('a loss to poison', () => {
    let { g, me } = setup();
    g = changeCounter(g, me, 'poison', 10, 1);
    expect(suggestResult(g)).toMatchObject({ outcome: 'loss', method: 'poison' });
  });

  it('a win when everyone else is out, by the most common cause', () => {
    let { g, b, c } = setup();
    g = changeLife(g, b, -40, 1);
    g = changeLife(g, c, -40, 5000);
    expect(suggestResult(g)).toMatchObject({ outcome: 'win', method: 'combat' });
  });

  it('a draw when everyone is out at once', () => {
    let { g, me, b, c } = setup();
    for (const [i, p] of [me, b, c].entries()) g = changeLife(g, p, -40, i * 5000);
    expect(suggestResult(g)).toMatchObject({ outcome: 'draw', method: 'simultaneous' });
  });

  it('1-player games use the listed opposing commanders', () => {
    let g = start(1);
    g = addOpponent(g, { name: 'Edgar Markov' }, 1);
    g = addOpponent(g, { name: 'Krenko' }, 2);
    expect(suggestResult(g, g.players[0].id)).toMatchObject({ players: 3, opponents: ['Edgar Markov', 'Krenko'] });
  });
});

describe('win-rate stats', () => {
  const list = [
    res({ outcome: 'win', method: 'altwin', detail: "Thassa's Oracle", turn: 6, players: 4, opponents: ['Atraxa', 'Krenko'] }),
    res({ outcome: 'win', method: 'altwin', detail: "Thassa's Oracle", turn: 8, players: 4, opponents: ['Atraxa'] }),
    res({ outcome: 'win', method: 'combat', players: 3 }),
    res({ outcome: 'loss', method: 'poison', turn: 9, players: 4, opponents: ['atraxa'] }),
    res({ outcome: 'draw' }),
  ];

  it('counts draws as their own result in the win %', () => {
    const r = record(list);
    expect(r).toMatchObject({ wins: 3, losses: 1, draws: 1, games: 5 });
    expect(r.rate).toBeCloseTo(0.6);
    expect(recordText(r)).toBe('3–1–1');
    expect(recordText(record(list.slice(0, 4)))).toBe('3–1');
  });

  it('breaks down how the deck wins, with the cards named', () => {
    const wins = methodBreakdown(list, 'win');
    expect(wins[0]).toMatchObject({ method: 'altwin', count: 2, details: [{ name: "Thassa's Oracle", count: 2 }] });
    expect(methodBreakdown(list, 'loss')).toMatchObject([{ method: 'poison', count: 1 }]);
  });

  it('averages the winning turn, by pod size and by opponent (names matched ignoring case)', () => {
    expect(winTurns(list)).toEqual({ average: 7, fastest: 6, counted: 2 });
    expect(byPodSize(list).map((p) => [p.players, p.record.games])).toEqual([[3, 1], [4, 3]]);
    const atraxa = byOpponent(list)[0];
    expect(atraxa.name).toBe('Atraxa');
    expect(atraxa.record).toMatchObject({ wins: 2, losses: 1 });
  });
});

describe('stored results', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('round-trip through a backup, and old backups read with none', async () => {
    const d = newDeck('Oracle', 'commander');
    await saveDeck(d);
    await gameResultsT.put(res({ id: gameResultId('g1'), deckId: d.id, source: 'tracker', turn: 7 }), false);
    const text = JSON.stringify(await makeBackup());
    await freshDb();
    const { backup, summary } = parseBackup(text);
    expect(summary).toMatchObject({ gameResults: 1, droppedTotal: 0 });
    await restoreBackup(backup);
    expect(gameResultsT.all()).toMatchObject([{ id: 'game:g1', deckId: d.id, turn: 7, source: 'tracker' }]);

    const v2 = parseBackup(JSON.stringify({ app: 'deckforge', version: 2, decks: [], collection: [], settings: {} }));
    expect(v2.backup.gameResults).toEqual([]);
    const bad = parseBackup(JSON.stringify({ app: 'deckforge', version: 3, gameResults: [{ id: 'x', deckId: 'd', outcome: 'maybe', playedAt: 1 }] }));
    expect(bad.summary.dropped.gameResults).toBe(1);
  });

  it('are deleted with their deck', async () => {
    const keep = newDeck('Keep', 'commander');
    const gone = newDeck('Gone', 'commander');
    await saveDeck(keep);
    await saveDeck(gone);
    await gameResultsT.putMany([res({ deckId: keep.id }), res({ deckId: gone.id })], false);
    await deleteDeck(gone.id);
    expect(gameResultsT.all().map((r) => r.deckId)).toEqual([keep.id]);
  });
});
