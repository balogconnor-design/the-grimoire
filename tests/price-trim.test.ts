import { describe, expect, it } from 'vitest';
import { planPriceTrim } from '../src/lib/collection';
import type { PriceSnapshot } from '../src/types';

const snap = (id: string, prices: PriceSnapshot['prices'], createdAt = 1): PriceSnapshot => ({ id, prices, createdAt, updatedAt: 1 });
const p = (usd: number): [number, null, null] => [usd, null, null];

/** Every day from `from` to `to` (inclusive), YYYY-MM-DD. */
function days(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z'); t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

describe('planPriceTrim', () => {
  it('keeps the last 90 days daily and merges older ones into one per Monday-Sunday week', () => {
    const snaps = days('2026-06-01', '2026-11-29').map((id, i) => snap(id, { sol: p(i) }));
    const { put, remove } = planPriceTrim(snaps, '2026-11-29');
    const kept = new Set(snaps.map((s) => s.id).filter((id) => !remove.includes(id)));
    // 90 days back from Nov 29 is Aug 31: Aug 31 onward stays daily.
    for (const id of days('2026-08-31', '2026-11-29')) expect(kept.has(id)).toBe(true);
    // Older days: one per week, on its Sunday (Jun 7 is a Sunday), plus the partial last week ending Aug 30 (a Sunday).
    const older = [...kept].filter((id) => id < '2026-08-31').sort();
    expect(older[0]).toBe('2026-06-07');
    expect(older.at(-1)).toBe('2026-08-30');
    expect(older).toHaveLength(13);
    // The merged week carries the newest day's price.
    expect(put.find((s) => s.id === '2026-06-07')?.prices.sol).toEqual(p(6));
    // Running it again on the result changes nothing.
    const after = [...put, ...snaps.filter((s) => kept.has(s.id) && !put.some((m) => m.id === s.id))];
    expect(planPriceTrim(after, '2026-11-29')).toEqual({ put: [], remove: [] });
  });

  it('keeps every card seen in a week, a later day winning, and the earliest createdAt', () => {
    const snaps = [
      snap('2026-01-05', { a: p(1), b: p(2) }, 100), // Monday
      snap('2026-01-07', { a: p(3) }, 200),
      snap('2026-01-09', { c: p(4) }, 300), // Friday
    ];
    const { put, remove } = planPriceTrim(snaps, '2026-11-29');
    expect(remove.sort()).toEqual(['2026-01-05', '2026-01-07']);
    expect(put).toEqual([snap('2026-01-09', { a: p(3), b: p(2), c: p(4) }, 100)]);
  });

  it('leaves weeks with a single snapshot, recent days and odd ids alone', () => {
    const snaps = [snap('2026-01-05', { a: p(1) }), snap('2026-01-12', { a: p(2) }), snap('2026-11-28', { a: p(3) }), snap('2026-11-29', { a: p(4) }), snap('junk', {})];
    expect(planPriceTrim(snaps, '2026-11-29')).toEqual({ put: [], remove: [] });
  });
});
