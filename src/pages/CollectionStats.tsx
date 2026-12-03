import { useMemo, useState } from 'react';
import type { Card, CollectionItem } from '../types';
import { collectionT, useSettings } from '../lib/store';
import { FINISH_LABEL, itemUnitValue } from '../lib/collection';
import { formatUSD } from '../lib/rules';
import { Stat } from './CollectionLedger';

// Collection → Stats: what the collection is made of, counted in copies or in market value. Every row
// opens the inventory filtered to those cards (the queries use the inventory's own search terms).

type Measure = 'count' | 'value';

export interface StatRow {
  key: string;
  label: string;
  count: number;
  value: number;
  /** Inventory search that shows these cards; none when the search syntax can't express the row. */
  query?: string;
  /** Bar colour (CSS value); the accent when not set. */
  color?: string;
}

interface Lot { item: CollectionItem; unit: number | null }

export const PRICE_BANDS: { key: string; label: string; min: number; max: number | null }[] = [
  { key: 'b0', label: 'Under $1', min: 0, max: 1 },
  { key: 'b1', label: '$1 – $5', min: 1, max: 5 },
  { key: 'b5', label: '$5 – $10', min: 5, max: 10 },
  { key: 'b10', label: '$10 – $25', min: 10, max: 25 },
  { key: 'b25', label: '$25 – $50', min: 25, max: 50 },
  { key: 'b50', label: '$50 – $100', min: 50, max: 100 },
  { key: 'b100', label: '$100 and up', min: 100, max: null },
];

const RARITIES = ['common', 'uncommon', 'rare', 'mythic', 'special', 'bonus'];
const COLORS: { key: string; label: string; query: string; color: string }[] = [
  { key: 'W', label: 'White', query: 'c=w', color: 'var(--mtg-w)' },
  { key: 'U', label: 'Blue', query: 'c=u', color: 'var(--mtg-u)' },
  { key: 'B', label: 'Black', query: 'c=b', color: 'var(--mtg-b)' },
  { key: 'R', label: 'Red', query: 'c=r', color: 'var(--mtg-r)' },
  { key: 'G', label: 'Green', query: 'c=g', color: 'var(--mtg-g)' },
  { key: 'M', label: 'Multicolor', query: 'c:m', color: 'var(--gold)' },
  { key: 'C', label: 'Colorless', query: 'c:c', color: 'var(--mtg-c)' },
];
/** Each card counts once, under the first of these types it has (so an artifact creature is a creature). */
const TYPES: { key: string; label: string; query: string }[] = [
  { key: 'Land', label: 'Land', query: 't:land' },
  { key: 'Creature', label: 'Creature', query: 't:creature -t:land' },
  { key: 'Planeswalker', label: 'Planeswalker', query: 't:planeswalker -t:creature -t:land' },
  { key: 'Battle', label: 'Battle', query: 't:battle -t:planeswalker -t:creature -t:land' },
  { key: 'Instant', label: 'Instant', query: 't:instant -t:battle -t:planeswalker -t:creature -t:land' },
  { key: 'Sorcery', label: 'Sorcery', query: 't:sorcery -t:instant -t:battle -t:planeswalker -t:creature -t:land' },
  { key: 'Artifact', label: 'Artifact', query: 't:artifact -t:sorcery -t:instant -t:battle -t:planeswalker -t:creature -t:land' },
  { key: 'Enchantment', label: 'Enchantment', query: 't:enchantment -t:artifact -t:sorcery -t:instant -t:battle -t:planeswalker -t:creature -t:land' },
];

/** Type line of every face, as the inventory's t: search sees it. */
const typeText = (c: Card) => [c.type_line, ...(c.card_faces?.map((f) => f.type_line ?? '') ?? [])].join(' ');
export const mainType = (c: Card) => TYPES.find((t) => new RegExp(`\\b${t.key}\\b`).test(typeText(c)))?.key ?? 'Other';
const cardColors = (c: Card) => c.colors ?? c.card_faces?.[0]?.colors ?? [];
export const colorKey = (c: Card) => { const cs = cardColors(c); return cs.length > 1 ? 'M' : cs.length === 1 ? cs[0] : 'C'; };
export const bandOf = (unit: number) => PRICE_BANDS.find((b) => unit >= b.min && (b.max == null || unit < b.max))!.key;

/** Add a lot's copies and value to a row. */
function tally(map: Map<string, StatRow>, key: string, l: Lot, make: () => Omit<StatRow, 'count' | 'value'>) {
  const row = map.get(key) ?? { ...make(), count: 0, value: 0 };
  row.count += l.item.qty;
  row.value += (l.unit ?? 0) * l.item.qty;
  map.set(key, row);
}

/** Every breakdown on the Stats tab, from the collection's lots. Exported for the tests. */
export function collectionStats(items: CollectionItem[], adjust?: boolean) {
  const lots: Lot[] = items.map((item) => ({ item, unit: itemUnitValue(item, adjust) }));
  const bands = new Map<string, StatRow>();
  const rarity = new Map<string, StatRow>();
  const colors = new Map<string, StatRow>();
  const types = new Map<string, StatRow>();
  const finish = new Map<string, StatRow>();
  const sets = new Map<string, StatRow>();
  const curve = Array.from({ length: 8 }, (_, mv) => ({ mv, count: 0, value: 0 }));
  let qty = 0, value = 0, priced = 0;
  const unitPrices: number[] = [];
  let top: Lot | null = null;

  for (const l of lots) {
    const c = l.item.card;
    qty += l.item.qty;
    if (l.unit != null) {
      priced += l.item.qty;
      value += l.unit * l.item.qty;
      for (let k = 0; k < l.item.qty; k++) unitPrices.push(l.unit);
      if (!top || l.unit > (top.unit ?? 0)) top = l;
      const b = PRICE_BANDS.find((x) => x.key === bandOf(l.unit!))!;
      tally(bands, b.key, l, () => ({ key: b.key, label: b.label, query: b.max == null ? `usd>=${b.min}` : b.min ? `usd>=${b.min} usd<${b.max}` : `usd<${b.max}` }));
    } else {
      tally(bands, 'none', l, () => ({ key: 'none', label: 'No price', color: 'var(--muted)' }));
    }
    const r = RARITIES.includes(c.rarity) ? c.rarity : 'special';
    tally(rarity, r, l, () => ({ key: r, label: r.charAt(0).toUpperCase() + r.slice(1), query: `r=${r}` }));
    const ck = colorKey(c);
    const cm = COLORS.find((x) => x.key === ck)!;
    tally(colors, ck, l, () => ({ key: ck, label: cm.label, query: cm.query, color: cm.color }));
    const t = mainType(c);
    const tm = TYPES.find((x) => x.key === t);
    tally(types, t, l, () => ({ key: t, label: tm?.label ?? 'Other', query: tm?.query }));
    tally(finish, l.item.finish, l, () => ({ key: l.item.finish, label: FINISH_LABEL[l.item.finish], query: `is:${l.item.finish}` }));
    tally(sets, c.set, l, () => ({ key: c.set, label: `${c.set_name} (${c.set.toUpperCase()})`, query: `s:${c.set}` }));
    if (!/\bLand\b/.test(typeText(c))) {
      const bucket = curve[Math.min(7, Math.max(0, Math.floor(c.cmc ?? 0)))];
      bucket.count += l.item.qty;
      bucket.value += (l.unit ?? 0) * l.item.qty;
    }
  }

  unitPrices.sort((a, b) => a - b);
  const mid = unitPrices.length >> 1;
  const median = !unitPrices.length ? null : unitPrices.length % 2 ? unitPrices[mid] : (unitPrices[mid - 1] + unitPrices[mid]) / 2;
  const ordered = (m: Map<string, StatRow>, keys: string[]) => keys.filter((k) => m.has(k)).map((k) => m.get(k)!).concat([...m.values()].filter((r) => !keys.includes(r.key)));

  return {
    qty, value, priced, median, top: top ? { item: top.item, unit: top.unit! } : null,
    unique: new Set(items.map((i) => i.card.oracle_id ?? i.card.name)).size,
    bands: ordered(bands, [...PRICE_BANDS.map((b) => b.key), 'none']),
    rarity: ordered(rarity, RARITIES),
    colors: ordered(colors, COLORS.map((c) => c.key)),
    types: ordered(types, [...TYPES.map((t) => t.key), 'Other']),
    finish: ordered(finish, ['nonfoil', 'foil', 'etched']),
    sets: [...sets.values()].sort((a, b) => b.count - a.count || b.value - a.value),
    curve,
  };
}

const pct = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : '');

/** Horizontal bars, one clickable row per category, with copies, share and value written out. */
function Breakdown({ rows, measure, onPick, label }: { rows: StatRow[]; measure: Measure; onPick: (q: string) => void; label: string }) {
  const of = (r: StatRow) => (measure === 'count' ? r.count : r.value);
  const max = Math.max(...rows.map(of), 0) || 1;
  const total = rows.reduce((s, r) => s + of(r), 0);
  if (!rows.length) return <div className="muted small">Nothing yet.</div>;
  return (
    <div className="sb-list" role="list" aria-label={label}>
      {rows.map((r) => {
        const body = (
          <>
            <span className="sb-label truncate">{r.label}</span>
            <span className="sb-track" aria-hidden><span className="sb-bar" style={{ width: `${(of(r) / max) * 100}%`, ...(r.color ? { background: r.color } : {}) }} /></span>
            <span className="sb-num">{measure === 'count' ? r.count.toLocaleString() : formatUSD(r.value)}</span>
            <span className="sb-sub muted">{pct(of(r), total)} · {measure === 'count' ? formatUSD(r.value) : `${r.count.toLocaleString()} card${r.count === 1 ? '' : 's'}`}</span>
          </>
        );
        return r.query ? (
          <button key={r.key} role="listitem" className="sb-row" onClick={() => onPick(r.query!)} title={`Show these cards in the inventory (${r.query})`}>{body}</button>
        ) : <div key={r.key} role="listitem" className="sb-row static">{body}</div>;
      })}
    </div>
  );
}

export function CollectionStats({ onAdd, showInInventory }: { onAdd: () => void; showInInventory: (q: string) => void }) {
  const items = collectionT.useAll();
  const settings = useSettings();
  const [measure, setMeasure] = useState<Measure>('count');
  const [allSets, setAllSets] = useState(false);
  const s = useMemo(() => collectionStats(items, settings.conditionAdjust), [items, settings.conditionAdjust]);

  if (!items.length) {
    return (
      <div className="empty-hero">
        <h2>No cards yet</h2>
        <p className="muted">Stats break your collection down by price, rarity, colour, type, mana value and set once you've added cards.</p>
        <button className="btn btn-primary btn-lg" onClick={onAdd}>+ Add cards</button>
      </div>
    );
  }

  const curveOf = (b: { count: number; value: number }) => (measure === 'count' ? b.count : b.value);
  const curveMax = Math.max(...s.curve.map(curveOf), 0) || 1;
  const bySet = measure === 'value' ? [...s.sets].sort((a, b) => b.value - a.value || b.count - a.count) : s.sets;
  const sets = allSets ? bySet : bySet.slice(0, 10);

  return (
    <div className="coll-stats">
      <div className="stat-grid">
        <Stat label="Cards" sub={`${s.unique.toLocaleString()} unique`}>{s.qty.toLocaleString()}</Stat>
        <Stat label="Market value" sub={s.priced < s.qty ? `${s.qty - s.priced} cards have no price` : settings.conditionAdjust ? 'condition-adjusted estimate' : 'near-mint market'}>{formatUSD(s.value)}</Stat>
        <Stat label="Average card" sub={s.median != null ? `median ${formatUSD(s.median)}` : 'no prices yet'}>{formatUSD(s.priced ? s.value / s.priced : null)}</Stat>
        <Stat label="Most valuable" sub={s.top ? `${s.top.item.card.set.toUpperCase()} · ${FINISH_LABEL[s.top.item.finish]}` : undefined}>
          {s.top ? <button className="link-btn stat-link truncate" onClick={() => showInInventory(`!"${s.top!.item.card.name}"`)}>{formatUSD(s.top.unit)}</button> : '—'}
        </Stat>
      </div>

      <div className="stats-toolbar">
        <div className="status-toggle" role="radiogroup" aria-label="Measure">
          <button className={`seg ${measure === 'count' ? 'on' : ''}`} role="radio" aria-checked={measure === 'count'} onClick={() => setMeasure('count')}>Cards</button>
          <button className={`seg ${measure === 'value' ? 'on' : ''}`} role="radio" aria-checked={measure === 'value'} onClick={() => setMeasure('value')}>Value</button>
        </div>
        <span className="muted small">Bars show {measure === 'count' ? 'number of cards (copies)' : 'market value'}. Click a row to see those cards in the inventory.</span>
      </div>

      <div className="overview-grid">
        <section className="panel">
          <h3>Price bands</h3>
          <Breakdown label="Price bands" rows={s.bands} measure={measure} onPick={showInInventory} />
          <div className="muted tiny">Price per copy{settings.conditionAdjust ? ', adjusted for condition' : ''}.</div>
        </section>
        <section className="panel">
          <h3>Rarity</h3>
          <Breakdown label="Rarity" rows={s.rarity} measure={measure} onPick={showInInventory} />
        </section>
        <section className="panel">
          <h3>Color</h3>
          <Breakdown label="Color" rows={s.colors} measure={measure} onPick={showInInventory} />
          <div className="muted tiny">The card's colors (front face), not its color identity. Lands are mostly colorless.</div>
        </section>
        <section className="panel">
          <h3>Card type</h3>
          <Breakdown label="Card type" rows={s.types} measure={measure} onPick={showInInventory} />
          <div className="muted tiny">Each card counts once, under its first type in this list (an artifact creature is a creature).</div>
        </section>
        <section className="panel">
          <h3>Mana value</h3>
          <div className="curve" role="group" aria-label="Mana value of nonland cards — click a bar to see those cards">
            {s.curve.map((b) => (
              <button key={b.mv} className="curve-col" onClick={() => showInInventory(b.mv === 7 ? 'mv>=7 -t:land' : `mv=${b.mv} -t:land`)}
                title={`Mana value ${b.mv === 7 ? '7+' : b.mv}: ${b.count} card${b.count === 1 ? '' : 's'}, ${formatUSD(b.value)}`}
                aria-label={`Mana value ${b.mv === 7 ? '7 or more' : b.mv}: ${b.count} cards, ${formatUSD(b.value)}`}>
                <div className="curve-track"><div className="curve-bar" style={{ height: `${(curveOf(b) / curveMax) * 100}%` }} /></div>
                <span className="curve-count">{curveOf(b) ? (measure === 'count' ? b.count : `$${Math.round(b.value)}`) : ''}</span>
                <span className="curve-label">{b.mv === 7 ? '7+' : b.mv}</span>
              </button>
            ))}
          </div>
          <div className="muted tiny">Nonland cards, copies counted.</div>
        </section>
        <section className="panel">
          <h3>Finish</h3>
          <Breakdown label="Finish" rows={s.finish} measure={measure} onPick={showInInventory} />
        </section>
        <section className="panel stats-sets">
          <div className="section-head">
            <h3>Sets</h3>
            {s.sets.length > 10 && <button className="link-btn small" onClick={() => setAllSets((a) => !a)}>{allSets ? 'Top 10' : `All ${s.sets.length} sets`}</button>}
          </div>
          <Breakdown label="Sets" rows={sets} measure={measure} onPick={showInInventory} />
        </section>
      </div>
    </div>
  );
}
