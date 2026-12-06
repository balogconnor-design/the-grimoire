import { beforeEach, describe, expect, it } from 'vitest';
import { addCard, armCommanderPick, disarmCommanderPick, isCommanderPickArmed, newDeck, setCommander } from '../src/lib/actions';
import { commanderEntry } from '../src/lib/rules';
import { getDeck, saveDeck } from '../src/lib/store';
import { card, freshDb } from './helpers';

const legend = (name: string) => card(name, { type_line: 'Legendary Creature — Goblin Warrior' });

describe('commander pick ("Find a commander")', () => {
  beforeEach(freshDb);

  it('the first card added becomes the commander, and only the first', async () => {
    const d = newDeck('Pick', 'commander');
    await saveDeck(d);
    armCommanderPick(d.id);
    expect(addCard(d.id, legend('Krenko, Mob Boss'))).toMatch(/now your commander/);
    expect(commanderEntry(getDeck(d.id)!)?.card.name).toBe('Krenko, Mob Boss');
    expect(isCommanderPickArmed(d.id)).toBe(false);
    addCard(d.id, legend('Krenko, Tin Street Kingpin'));
    expect(commanderEntry(getDeck(d.id)!)?.card.name).toBe('Krenko, Mob Boss');
    expect(getDeck(d.id)!.entries).toHaveLength(2);
  });

  it('works from another board too: the commander goes to the main deck', async () => {
    const d = newDeck('Side', 'commander');
    await saveDeck(d);
    armCommanderPick(d.id);
    addCard(d.id, legend('Krenko, Mob Boss'), 1, 'side');
    const cmd = commanderEntry(getDeck(d.id)!);
    expect(cmd?.board).toBe('main');
  });

  it('a card that can\'t lead is added normally and ends the pick', async () => {
    const d = newDeck('Plain', 'commander');
    await saveDeck(d);
    armCommanderPick(d.id);
    addCard(d.id, card('Sol Ring'));
    expect(commanderEntry(getDeck(d.id)!)).toBeUndefined();
    expect(isCommanderPickArmed(d.id)).toBe(false);
  });

  it('does nothing once a commander is set another way, or when disarmed', async () => {
    const d = newDeck('Set', 'commander');
    await saveDeck(d);
    armCommanderPick(d.id);
    setCommander(d.id, legend('Krenko, Mob Boss'));
    addCard(d.id, legend('Krenko, Tin Street Kingpin'));
    expect(commanderEntry(getDeck(d.id)!)?.card.name).toBe('Krenko, Mob Boss');

    const e = newDeck('Off', 'commander');
    await saveDeck(e);
    armCommanderPick(e.id);
    disarmCommanderPick(e.id);
    addCard(e.id, legend('Krenko, Mob Boss'));
    expect(commanderEntry(getDeck(e.id)!)).toBeUndefined();
  });
});
