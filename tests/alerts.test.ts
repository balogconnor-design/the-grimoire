import { describe, expect, it } from 'vitest';
import { alertOn, cheapestPrint, evaluatePrice, evaluatePrintings, watchedPrice } from '../src/lib/alerts';
import { DEFAULT_SETTINGS } from '../src/lib/store';
import type { WatchItem } from '../src/types';
import { card } from './helpers';

const on = DEFAULT_SETTINGS;
const watch = (over: Partial<WatchItem> = {}): WatchItem => ({ id: 'w1', card: card('Sol Ring', { oracle_id: 'o-sol' }), finish: 'nonfoil', qty: 1, addedAt: 0, updatedAt: 0, ...over });

describe('watchlist alerts', () => {
  it('every type is on by default; the master switch and each type turn them off', () => {
    expect(alertOn('below', on)).toBe(true);
    expect(alertOn('printing', on)).toBe(true);
    expect(alertOn('below', { ...on, alertsAll: false })).toBe(false);
    expect(alertOn('above', { ...on, alertAbove: false })).toBe(false);
    expect(alertOn('below', { ...on, alertAbove: false })).toBe(true);
  });

  it('fires once when the price drops to the target, then again only after it goes back up and crosses again', () => {
    let w = watch({ targetPrice: 2, lastPrice: 3 });
    let e = evaluatePrice(w, 2, on);
    expect(e.notes).toHaveLength(1);
    expect(e.notes[0]).toMatchObject({ kind: 'below', oldPrice: 3, newPrice: 2, target: 2 });
    w = e.item;
    e = evaluatePrice(w, 1.5, on); // still below: no repeat
    expect(e.notes).toHaveLength(0);
    w = evaluatePrice(e.item, 2.5, on).item; // back above: re-armed
    expect(evaluatePrice(w, 1.9, on).notes).toHaveLength(1);
  });

  it('fires when the price rises to the above-target', () => {
    const e = evaluatePrice(watch({ targetAbove: 10 }), 10, on);
    expect(e.notes.map((n) => n.kind)).toEqual(['above']);
  });

  it('a card with no target gets no price alerts', () => {
    expect(evaluatePrice(watch(), 0.01, on).notes).toEqual([]);
  });

  it('a type that is off makes no notifications but still tracks the crossing (no flood when turned back on)', () => {
    const off = { ...on, alertBelow: false };
    const e = evaluatePrice(watch({ targetPrice: 2 }), 1, off);
    expect(e.notes).toEqual([]);
    expect(evaluatePrice(e.item, 1, on).notes).toEqual([]); // already crossed
  });

  it('new printings: the first check only records them, later checks alert on new ones', () => {
    const a = card('Sol Ring', { id: 'p1', oracle_id: 'o-sol' });
    const b = card('Sol Ring', { id: 'p2', oracle_id: 'o-sol', set: 'new', set_name: 'New Set' });
    let e = evaluatePrintings(watch(), [a], on);
    expect(e.notes).toEqual([]);
    expect(e.item.knownPrints).toEqual(['p1']);
    e = evaluatePrintings(e.item, [a, b], on);
    expect(e.notes).toEqual([expect.objectContaining({ kind: 'printing', cardId: 'p2', setName: 'New Set', setCode: 'new' })]);
    expect(evaluatePrintings(e.item, [a, b], on).notes).toEqual([]);
  });

  it('cheapest printing mode watches the lowest price in the finish', () => {
    const prints = [
      card('Sol Ring', { id: 'a', prices: { usd: '3.00', usd_foil: '9.00' } }),
      card('Sol Ring', { id: 'b', prices: { usd: '1.25' } }),
      card('Sol Ring', { id: 'c', prices: { usd_foil: '4.00' } }),
    ];
    expect(cheapestPrint(prints, 'nonfoil')).toMatchObject({ price: 1.25, cardId: 'b' });
    expect(cheapestPrint(prints, 'foil')).toMatchObject({ price: 4, cardId: 'c' });
    const w = watch({ priceMode: 'cheapest', cheapest: cheapestPrint(prints, 'nonfoil') });
    expect(watchedPrice(w)).toBe(1.25);
    expect(evaluatePrice({ ...w, targetPrice: 2 }, watchedPrice(w), on).notes[0].cardId).toBe('b');
  });
});
