import { describe, expect, it } from 'vitest';
import {
  addCounter, addToken, changeCasts, changeCommanderDamage, changeCounter, changeLife, changeToken, commanderTax, newGame,
  pickFirstPlayer, redo, rematch, renamePlayer, setEliminated, setPlayerCount, setStartingLife, startGame, toggleMarker, undo, warnings,
} from '../src/lib/game';

const start = (n = 4, life = 40) => startGame(newGame(n, life, 0), 0);

describe('life tracker game', () => {
  it('sets up 1-6 players at the starting life', () => {
    expect(newGame(0, 40).players).toHaveLength(1);
    expect(newGame(9, 40).players).toHaveLength(6);
    let g = newGame(4, 40);
    g = setStartingLife(g, 20);
    expect(g.players.every((p) => p.life === 20)).toBe(true);
    g = setPlayerCount(g, 6);
    expect(g.players).toHaveLength(6);
    expect(g.players[5].life).toBe(20);
    g = renamePlayer(g, g.players[0].id, 'Ana');
    expect(g.players[0].name).toBe('Ana');
  });

  it('picks an active player to go first', () => {
    let g = start();
    g = setEliminated(g, g.players[0].id, true, 0);
    expect(pickFirstPlayer(g, () => 0).firstPlayer).toBe(g.players[1].id);
    expect(pickFirstPlayer(g, () => 0.999).firstPlayer).toBe(g.players[3].id);
  });

  it('groups rapid taps on the same control into one undo step, and redoes', () => {
    let g = start();
    const p = g.players[0].id;
    g = changeLife(g, p, -1, 1000);
    g = changeLife(g, p, -1, 1500);
    g = changeLife(g, p, -1, 2900); // within 1.5 s of the last tap
    g = changeLife(g, p, -5, 5000); // a new step
    expect(g.players[0].life).toBe(32);
    g = undo(g);
    expect(g.players[0].life).toBe(37);
    g = undo(g);
    expect(g.players[0].life).toBe(40);
    expect(undo(g)).toBe(g); // nothing left
    g = redo(g);
    expect(g.players[0].life).toBe(37);
    // A new action clears redo.
    g = changeLife(g, g.players[1].id, -2, 9000);
    expect(g.future).toEqual([]);
  });

  it('a tap on another control starts a new undo step', () => {
    let g = start();
    g = changeLife(g, g.players[0].id, -1, 1000);
    g = changeLife(g, g.players[1].id, -1, 1100);
    g = undo(g);
    expect(g.players.map((p) => p.life)).toEqual([39, 40, 40, 40]);
  });

  it('commander damage counts per commander, takes life, and warns at 21', () => {
    let g = start();
    const [a, b] = g.players;
    g = changeCommanderDamage(g, a.id, b.id, 0, 15, 0);
    g = changeCommanderDamage(g, a.id, b.id, 1, 5, 10_000); // partner, tracked separately
    expect(g.players[0].life).toBe(20);
    expect(warnings(g.players[0])).toEqual([]);
    g = changeCommanderDamage(g, a.id, b.id, 0, 6, 20_000);
    expect(g.players[0].cmdDamage[`${b.id}:0`]).toBe(21);
    expect(warnings(g.players[0])).toContain('21 commander damage');
    // Healing commander damage gives the life back, never below 0 damage.
    g = changeCommanderDamage(g, a.id, b.id, 1, -9, 30_000);
    expect(g.players[0].cmdDamage[`${b.id}:1`]).toBe(0);
    expect(g.players[0].life).toBe(19);
  });

  it('commander tax is {2} per previous cast', () => {
    let g = start();
    const p = g.players[0].id;
    g = changeCasts(g, p, 1, 1, 0);
    g = changeCasts(g, p, 1, 1, 100);
    expect(g.players[0].casts).toEqual([0, 2]);
    expect(commanderTax(g.players[0].casts[1])).toBe(4);
    g = changeCasts(g, p, 1, -5, 10_000);
    expect(g.players[0].casts[1]).toBe(0);
  });

  it('counters, poison warning, custom counters and tokens', () => {
    let g = start();
    const p = g.players[0].id;
    g = changeCounter(g, p, 'poison', 10, 0);
    expect(warnings(g.players[0])).toContain('10 poison');
    g = addCounter(g, p, '  Lore  ', 10_000);
    expect(g.players[0].counters.Lore).toBe(0);
    g = addToken(g, p, 'Treasure', undefined, 20_000);
    g = addToken(g, p, 'treasure', undefined, 30_000);
    expect(g.players[0].tokens).toHaveLength(1);
    expect(g.players[0].tokens[0].count).toBe(2);
    g = changeToken(g, p, g.players[0].tokens[0].id, -5, 40_000);
    expect(g.players[0].tokens[0].count).toBe(0);
  });

  it('monarch and initiative have one holder; elimination takes them away', () => {
    let g = start();
    const [a, b] = g.players;
    g = toggleMarker(g, 'monarch', a.id, 0);
    g = toggleMarker(g, 'monarch', b.id, 10_000);
    expect(g.monarch).toBe(b.id);
    g = toggleMarker(g, 'initiative', b.id, 20_000);
    g = setEliminated(g, b.id, true, 30_000);
    expect(g.monarch).toBeUndefined();
    expect(g.initiative).toBeUndefined();
    g = undo(g);
    expect(g.players[1].eliminated).toBe(false);
    expect(g.monarch).toBe(b.id);
  });

  it('rematch keeps players and commanders with fresh totals', () => {
    let g = start(3, 30);
    g = changeLife(g, g.players[0].id, -10, 0);
    const r = rematch(g, 0);
    expect(r.players.map((p) => p.name)).toEqual(g.players.map((p) => p.name));
    expect(r.players.every((p) => p.life === 30)).toBe(true);
    expect(r.started).toBe(false);
    expect(r.past).toEqual([]);
  });
});

describe('solo games and opposing commanders', () => {
  it('a 1-player game, with any number of opposing commanders dealing commander damage', async () => {
    const { addOpponent, removeOpponent, opponentKey } = await import('../src/lib/game');
    let g = newGame(1, 40, 0);
    expect(g.players).toHaveLength(1);
    g = addOpponent(g, { name: 'Atraxa' }, 0);
    g = addOpponent(g, { name: 'Atraxa' }, 10_000); // the same commander twice: two separate sources
    g = startGame(g, 0);
    expect(g.opponents).toHaveLength(2);
    const [a1, a2] = g.opponents!;
    g = changeCommanderDamage(g, g.players[0].id, opponentKey(a1), 0, 21, 0);
    g = changeCommanderDamage(g, g.players[0].id, opponentKey(a2), 0, 3, 10_000);
    expect(g.players[0].life).toBe(16);
    expect(g.players[0].cmdDamage[opponentKey(a1)]).toBe(21);
    expect(warnings(g.players[0])).toContain('21 commander damage');
    g = removeOpponent(g, a2.uid, 20_000);
    expect(g.opponents).toHaveLength(1);
    expect(undo(g).opponents).toHaveLength(2);
    expect(rematch(g, 0).opponents).toHaveLength(1);
  });
});

describe('token counters and keywords', () => {
  it('apply to the whole stack, split one off, and new tokens start a plain stack', async () => {
    const { changeTokenCounter, toggleTokenKeyword, splitToken, isPlainToken } = await import('../src/lib/game');
    let g = start(2);
    const p = g.players[0].id;
    g = addToken(g, p, 'Soldier', undefined, 0);
    g = addToken(g, p, 'Soldier', undefined, 100);
    g = addToken(g, p, 'Soldier', undefined, 200);
    const id = g.players[0].tokens[0].id;
    g = changeTokenCounter(g, p, id, '+1/+1', 2, 10_000);
    g = toggleTokenKeyword(g, p, id, 'Flying', 20_000);
    expect(g.players[0].tokens[0]).toMatchObject({ count: 3, counters: { '+1/+1': 2 }, keywords: ['Flying'] });
    g = splitToken(g, p, id, 30_000);
    expect(g.players[0].tokens.map((t) => t.count)).toEqual([2, 1]);
    expect(g.players[0].tokens[1]).toMatchObject({ counters: { '+1/+1': 2 }, keywords: ['Flying'] });
    // Change only the split-off one.
    g = toggleTokenKeyword(g, p, g.players[0].tokens[1].id, 'flying', 40_000); // case-insensitive
    g = changeTokenCounter(g, p, g.players[0].tokens[1].id, '+1/+1', -2, 50_000);
    expect(isPlainToken(g.players[0].tokens[1])).toBe(true);
    // A new Soldier joins the plain stack, not the one with counters.
    g = addToken(g, p, 'Soldier', undefined, 60_000);
    expect(g.players[0].tokens.map((t) => t.count)).toEqual([2, 2]);
  });
});
