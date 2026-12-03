import { beforeEach, describe, expect, it } from 'vitest';
import { checkLotAlerts, evaluateLot, hasLotAlert, simulateCrossing } from '../src/lib/alerts';
import { addItems, makeItem } from '../src/lib/collection';
import { parseQuery } from '../src/lib/query';
import { collectionT, DEFAULT_SETTINGS, notificationsT } from '../src/lib/store';
import { bandOf, collectionStats, colorKey, mainType, PRICE_BANDS } from '../src/pages/CollectionStats';
import { DEFAULT_INV_COLUMNS, loadInvColumns } from '../src/pages/CollectionPage';
import type { CollectionItem } from '../src/types';
import { card, freshDb } from './helpers';

const on = DEFAULT_SETTINGS;
const lot = (over: Partial<CollectionItem> = {}): CollectionItem => ({ ...makeItem({ card: card('Sol Ring', { prices: { usd: '3.00' } }) }), id: 'lot1', ...over });

describe('collection lot price alerts', () => {
  it('fires once when the price drops to the alert, and again only after crossing back', () => {
    let i = lot({ alertBelow: 2, lastPrice: 3 });
    let e = evaluateLot(i, 2, on);
    expect(e.notes).toEqual([expect.objectContaining({ kind: 'below', lotId: 'lot1', watchId: '', oldPrice: 3, newPrice: 2, target: 2 })]);
    i = e.item;
    e = evaluateLot(i, 1.5, on);
    expect(e.notes).toEqual([]);
    i = evaluateLot(e.item, 2.5, on).item;
    expect(evaluateLot(i, 1, on).notes).toHaveLength(1);
  });

  it('fires when the price rises to the above alert; nothing without alerts', () => {
    expect(evaluateLot(lot({ alertAbove: 10 }), 12, on).notes.map((n) => n.kind)).toEqual(['above']);
    expect(evaluateLot(lot(), 0.01, on).notes).toEqual([]);
    expect(hasLotAlert(lot())).toBe(false);
    expect(hasLotAlert(lot({ alertAbove: 1 }))).toBe(true);
  });

  it('obeys the alert switches but keeps tracking crossings', () => {
    const e = evaluateLot(lot({ alertBelow: 5 }), 3, { ...on, alertsAll: false });
    expect(e.notes).toEqual([]);
    expect(evaluateLot(e.item, 3, on).notes).toEqual([]);
  });
});

describe('collection lot alerts in storage', () => {
  beforeEach(freshDb);

  it('checkLotAlerts checks lots against fresh prices and adds inbox notifications', async () => {
    const c = card('Mana Crypt', { prices: { usd: '150.00' } });
    await addItems([{ card: c, alertBelow: 120, alertAbove: 200 }, { card: card('Opt') }]);
    expect(collectionT.all().find((i) => i.card.id === c.id)?.alertBelow).toBe(120);

    expect(await checkLotAlerts()).toBe(0); // $150 is between the two
    const fresh = new Map([[c.id, { ...c, prices: { usd: '110.00' } }]]);
    expect(await checkLotAlerts(fresh)).toBe(1);
    expect(notificationsT.all()).toEqual([expect.objectContaining({ kind: 'below', cardName: 'Mana Crypt', newPrice: 110, target: 120 })]);
    expect(await checkLotAlerts(fresh)).toBe(0); // still below: no repeat
    expect(collectionT.all().find((i) => i.card.id === c.id)?.crossed).toEqual({ below: true, above: false });
  });

  it('alerts given while adding copies to an existing lot apply to that lot', async () => {
    const c = card('Sol Ring');
    await addItems([{ card: c }]);
    await addItems([{ card: c, alertAbove: 5 }]);
    expect(collectionT.all()).toEqual([expect.objectContaining({ qty: 2, alertAbove: 5 })]);
  });

  it('the Settings test button falls back to a collection lot when no watched card has a target', async () => {
    await addItems([{ card: card('Sol Ring', { prices: { usd: '3.00' } }), alertAbove: 5 }]);
    expect(await simulateCrossing('above')).toMatch(/Test alert added for Sol Ring/);
    expect(notificationsT.all()[0]).toMatchObject({ kind: 'above', target: 5 });
  });
});

describe('collection stats', () => {
  const items = [
    makeItem({ card: card('Sol Ring', { prices: { usd: '0.50' }, rarity: 'uncommon', cmc: 1, set: 'c21', set_name: 'Commander 2021' }), qty: 4 }),
    makeItem({ card: card('Lightning Bolt', { prices: { usd: '2.00' }, colors: ['R'], type_line: 'Instant', cmc: 1, set: 'c21', set_name: 'Commander 2021' }), qty: 2 }),
    makeItem({ card: card('Hydroid Krasis', { prices: { usd: '12.00' }, colors: ['G', 'U'], type_line: 'Creature — Jellyfish Hydra Beast', cmc: 0, rarity: 'mythic' }), qty: 1 }),
    makeItem({ card: card('Steel Overseer', { prices: { usd: '30.00', usd_foil: '120.00' }, type_line: 'Artifact Creature — Construct', cmc: 3, rarity: 'rare' }), finish: 'foil' }),
    makeItem({ card: card('Command Tower', { prices: {}, type_line: 'Land', cmc: 0 }), qty: 3 }),
    makeItem({ card: card('Big Spell', { prices: { usd: '1.00' }, colors: ['B'], type_line: 'Sorcery', cmc: 9 }) }),
  ];
  const s = collectionStats(items, false);
  const row = (rows: { key: string; count: number; value: number }[], key: string) => rows.find((r) => r.key === key);

  it('totals, unique cards, median and the most valuable card', () => {
    expect(s.qty).toBe(12);
    expect(s.priced).toBe(9);
    expect(s.value).toBeCloseTo(4 * 0.5 + 2 * 2 + 12 + 120 + 1);
    expect(s.unique).toBe(6);
    expect(s.median).toBe(1); // 0.5 ×4, 1, 2 ×2, 12, 120 → the 5th of 9
    expect(s.top?.item.card.name).toBe('Steel Overseer');
  });

  it('price bands, including cards with no price', () => {
    expect(bandOf(0.99)).toBe('b0');
    expect(bandOf(1)).toBe('b1');
    expect(bandOf(100)).toBe('b100');
    expect(PRICE_BANDS.every((b) => bandOf(b.min) === b.key)).toBe(true);
    expect(row(s.bands, 'b0')?.count).toBe(4);
    expect(row(s.bands, 'b100')).toMatchObject({ count: 1, value: 120 });
    expect(row(s.bands, 'none')).toMatchObject({ count: 3, value: 0 });
    expect(s.bands.map((b) => b.key)).toEqual(['b0', 'b1', 'b10', 'b100', 'none']);
  });

  it('rarity, colour, type, finish, sets and the nonland curve', () => {
    expect(row(s.rarity, 'common')?.count).toBe(6);
    expect(row(s.rarity, 'mythic')?.count).toBe(1);
    expect(colorKey(items[2].card)).toBe('M');
    expect(row(s.colors, 'C')?.count).toBe(8); // Sol Ring, Steel Overseer, Command Tower
    expect(mainType(items[3].card)).toBe('Creature'); // artifact creature
    expect(row(s.types, 'Land')?.count).toBe(3);
    expect(row(s.types, 'Artifact')?.count).toBe(4);
    expect(row(s.finish, 'foil')?.count).toBe(1);
    expect(row(s.sets, 'c21')).toMatchObject({ count: 6, value: 6 });
    expect(s.sets.map((x) => x.key)).toEqual(['tst', 'c21']); // 6 cards each: the more valuable first
    expect(s.curve[1].count).toBe(6);
    expect(s.curve[0].count).toBe(1); // lands are left out
    expect(s.curve[7].count).toBe(1); // 9 → 7+
  });

  it("every row's inventory search finds exactly the cards it counts", () => {
    const count = (q: string) => {
      const p = parseQuery(q);
      expect(p.warnings).toEqual([]);
      return items.filter((i) => p.test({ card: i.card, item: i })).reduce((n, i) => n + i.qty, 0);
    };
    for (const r of [...s.bands, ...s.rarity, ...s.colors, ...s.types, ...s.finish, ...s.sets]) {
      if (r.query) expect([r.label, count(r.query)]).toEqual([r.label, r.count]);
    }
    expect(count('mv=1 -t:land')).toBe(s.curve[1].count);
    expect(count('mv>=7 -t:land')).toBe(s.curve[7].count);
  });
});

describe('inventory columns', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: () => null, length: 0,
    } as Storage;
  });

  it('defaults, then keeps the saved choice in column order, ignoring unknown ids', () => {
    expect(loadInvColumns()).toEqual(DEFAULT_INV_COLUMNS);
    localStorage.setItem('grimoire.inventoryColumns', JSON.stringify(['notes', 'qty', 'bogus']));
    expect(loadInvColumns()).toEqual(['qty', 'notes']);
    localStorage.setItem('grimoire.inventoryColumns', '{broken');
    expect(loadInvColumns()).toEqual(DEFAULT_INV_COLUMNS);
  });
});
