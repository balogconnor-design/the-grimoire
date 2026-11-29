import { beforeEach, describe, expect, it } from 'vitest';
import { addItems } from '../src/lib/collection';
import { recordTrade } from '../src/lib/ledger';
import { collectionT, salesT } from '../src/lib/store';
import { card, freshDb } from './helpers';

beforeEach(async () => {
  await freshDb();
});

describe('recordTrade', () => {
  it('values the cards given at what came back: cards received plus cash', async () => {
    await addItems([{ card: card('Sol Ring'), qty: 1, purchasePrice: 1 }]);
    const lot = collectionT.all()[0];
    await recordTrade({ give: [{ itemId: lot.id, qty: 1, value: 10 }], get: [{ card: card('Mind Stone'), finish: 'nonfoil', qty: 1, value: 6 }], cash: 4, date: '2026-11-29' });
    expect(salesT.all().find((s) => s.kind === 'traded')?.price).toBe(10);
  });

  it('paying more cash than the cards you get are worth leaves the cards given at $0, not below', async () => {
    await addItems([{ card: card('Sol Ring'), qty: 1, purchasePrice: 1 }]);
    const lot = collectionT.all()[0];
    // Give a $2 card plus $10 cash for a $5 card.
    await recordTrade({ give: [{ itemId: lot.id, qty: 1, value: 2 }], get: [{ card: card('Mind Stone'), finish: 'nonfoil', qty: 1, value: 5 }], cash: -10, date: '2026-11-29' });
    expect(salesT.all().find((s) => s.kind === 'traded')?.price).toBe(0);
    expect(salesT.all().find((s) => s.kind === 'received')?.price).toBe(5);
  });
});
