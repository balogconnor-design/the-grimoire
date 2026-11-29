import { describe, expect, it } from 'vitest';
import { systemMessages, systemText } from '../src/lib/systemNotify';

describe('system notifications', () => {
  it('names the card and shows the price move', () => {
    expect(systemText({ kind: 'below', cardName: 'Sol Ring', oldPrice: 3, newPrice: 1.5, target: 2 })).toEqual({ title: '▼ Sol Ring hit your target', body: '$3.00 → $1.50 · target $2.00' });
    expect(systemText({ kind: 'above', cardName: 'Sol Ring', oldPrice: 9, newPrice: 10, target: 10 }).title).toBe('▲ Sol Ring rose to your target');
    expect(systemText({ kind: 'printing', cardName: 'Sol Ring', setName: 'Foundations', setCode: 'fdn' })).toEqual({ title: '★ New printing of Sol Ring', body: 'Foundations (FDN)' });
  });

  it('shows up to three alerts one by one, and a bigger batch as one summary', () => {
    const n = (cardName: string) => ({ kind: 'below' as const, cardName, newPrice: 1, target: 1 });
    expect(systemMessages([n('A'), n('B'), n('C')])).toHaveLength(3);
    expect(systemMessages([n('A'), n('B'), n('C'), n('D'), n('E')])).toEqual([{ title: '5 new watchlist alerts', body: 'A, B, C and 2 more' }]);
  });
});
