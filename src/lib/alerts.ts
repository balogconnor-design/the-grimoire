// Price alerts: watchlist cards (price below / above a target, new printings) and collection lots (price
// below / above the lot's alert prices). There's no server, so checks run
// only while the app is open: on launch and then hourly, but at most every CHECK_EVERY (Scryfall
// updates prices about once a day). Results go into the notification inbox (notificationsT), and,
// when turned on, the phone / browser notifications too (systemNotify.ts).

import type { AlertKind, AppNotification, Card, CollectionItem, Finish, WatchItem } from '../types';
import { finishPrice } from './collection';
import { cardImage } from './rules';
import { getCollection, searchCards, fetchPage } from './scryfall';
import { collectionT, getSettings, notificationsT, setSettings, watchT, type Settings } from './store';
import { showSystemNotifications } from './systemNotify';

export const CHECK_EVERY = 12 * 60 * 60 * 1000;
export const KEEP_NOTIFICATIONS_DAYS = 90;
const DAY = 24 * 60 * 60 * 1000;

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** Whether new notifications of a type are made (existing ones always stay). */
export function alertOn(kind: AlertKind, s: Settings = getSettings()): boolean {
  if (s.alertsAll === false) return false;
  return (kind === 'below' ? s.alertBelow : kind === 'above' ? s.alertAbove : s.alertPrinting) !== false;
}

/** The price an alert compares: this printing, or the cheapest printing found by the last check. */
export function watchedPrice(w: WatchItem): number | null {
  if (w.priceMode === 'cheapest' && w.cheapest) return w.cheapest.price;
  return finishPrice(w.card, w.finish);
}

type Note = Omit<AppNotification, 'id' | 'read' | 'createdAt' | 'updatedAt'>;
export interface Evaluation { item: WatchItem; notes: Note[] }
type Crossed = { below?: boolean; above?: boolean };

/**
 * Compare a price with a below / above target. An alert fires when a threshold is first crossed,
 * then not again until the price goes back across it (`crossed` remembers which side it's on).
 * Crossings are tracked even while a type is turned off, so turning it on later doesn't flood the inbox.
 */
function crossings(below: number | undefined, above: number | undefined, was: Crossed | undefined, price: number | null, s: Settings) {
  const crossed = { ...(was ?? {}) };
  const hits: { kind: 'below' | 'above'; target: number }[] = [];
  if (price != null) {
    if (below != null) {
      const now = price <= below;
      if (now && !crossed.below && alertOn('below', s)) hits.push({ kind: 'below', target: below });
      crossed.below = now;
    } else delete crossed.below;
    if (above != null) {
      const now = price >= above;
      if (now && !crossed.above && alertOn('above', s)) hits.push({ kind: 'above', target: above });
      crossed.above = now;
    } else delete crossed.above;
  }
  return { crossed, hits };
}

/** A watched card's price against its buy-at and rise-to targets. */
export function evaluatePrice(w: WatchItem, price: number | null, s: Settings = getSettings()): Evaluation {
  const { crossed, hits } = crossings(w.targetPrice, w.targetAbove, w.crossed, price, s);
  const base = { watchId: w.id, cardId: w.priceMode === 'cheapest' && w.cheapest ? w.cheapest.cardId : w.card.id, cardName: w.card.name, image: cardImage(w.card, 'small'), finish: w.finish };
  const notes: Note[] = hits.map((h) => ({ ...base, ...h, oldPrice: w.lastPrice ?? null, newPrice: price }));
  return { item: { ...w, crossed, lastPrice: price }, notes };
}

/** Whether a collection lot has a price alert set. */
export const hasLotAlert = (i: Pick<CollectionItem, 'alertBelow' | 'alertAbove'>) => i.alertBelow != null || i.alertAbove != null;

/** A collection lot's market price (this printing and finish, near-mint) against its alert prices. */
export function evaluateLot(i: CollectionItem, price: number | null, s: Settings = getSettings()): { item: CollectionItem; notes: Note[] } {
  const { crossed, hits } = crossings(i.alertBelow, i.alertAbove, i.crossed, price, s);
  const base = { watchId: '', lotId: i.id, cardId: i.card.id, cardName: i.card.name, image: cardImage(i.card, 'small'), finish: i.finish };
  const notes: Note[] = hits.map((h) => ({ ...base, ...h, oldPrice: i.lastPrice ?? null, newPrice: price }));
  return { item: { ...i, crossed, lastPrice: price }, notes };
}

/**
 * Check every collection lot that has an alert, against the card prices in `fresh` (from a check or a
 * price refresh) or, without it, the prices already saved on the lot. Returns the number of new notifications.
 */
export async function checkLotAlerts(fresh?: Map<string, Card>, s: Settings = getSettings()): Promise<number> {
  const items: CollectionItem[] = [];
  const notes: Note[] = [];
  for (const current of collectionT.all()) {
    if (!hasLotAlert(current)) continue;
    const card = fresh?.get(current.card.id) ?? current.card;
    const e = evaluateLot({ ...current, card }, finishPrice(card, current.finish), s);
    items.push(e.item);
    notes.push(...e.notes);
  }
  if (items.length) await collectionT.putMany(items, false);
  await addNotifications(notes);
  return notes.length;
}

/** New printings: ids not seen before. The first check only records what exists. */
export function evaluatePrintings(w: WatchItem, prints: Card[], s: Settings = getSettings()): Evaluation {
  const ids = prints.map((c) => c.id);
  if (!w.knownPrints) return { item: { ...w, knownPrints: ids }, notes: [] };
  const known = new Set(w.knownPrints);
  const fresh = prints.filter((c) => !known.has(c.id));
  const notes: Evaluation['notes'] = alertOn('printing', s)
    ? fresh.map((c) => ({ watchId: w.id, kind: 'printing' as const, cardId: c.id, cardName: c.name, image: cardImage(c, 'small'), setName: c.set_name, setCode: c.set }))
    : [];
  return { item: { ...w, knownPrints: [...new Set([...w.knownPrints, ...ids])] }, notes };
}

/** Cheapest printing of a card in a finish. */
export function cheapestPrint(prints: Card[], finish: Finish): WatchItem['cheapest'] {
  let best: WatchItem['cheapest'];
  for (const c of prints) {
    const p = finishPrice(c, finish);
    if (p != null && (!best || p < best.price)) best = { price: p, cardId: c.id, set: c.set };
  }
  return best;
}

/** Every printing of the given cards (by oracle id), in batched searches. */
async function printsByOracle(oracleIds: string[]): Promise<Map<string, Card[]>> {
  const out = new Map<string, Card[]>();
  for (let i = 0; i < oracleIds.length; i += 20) {
    const q = oracleIds.slice(i, i + 20).map((id) => `oracleid:${id}`).join(' or ');
    try {
      let page = await searchCards(`(${q}) game:paper`, { unique: 'prints' });
      for (;;) {
        for (const c of page.data) if (c.oracle_id) out.set(c.oracle_id, [...(out.get(c.oracle_id) ?? []), c]);
        if (!page.has_more || !page.next_page) break;
        page = await fetchPage(page.next_page);
      }
    } catch { /* this batch is skipped; the next check tries again */ }
  }
  return out;
}

let running: Promise<number> | null = null;

/**
 * Check the watchlist (at most every CHECK_EVERY unless `force`). Returns the number of new
 * notifications. Skipped when every alert type is off.
 */
export function runAlertCheck({ force = false } = {}): Promise<number> {
  if (running) return running;
  // Cleared after it's set (a check that returns without awaiting must not leave a stale promise behind).
  const run = checkNow(force).finally(() => { if (running === run) running = null; });
  running = run;
  return run;
}

async function checkNow(force: boolean): Promise<number> {
  const s = getSettings();
  if (!force && Date.now() - (s.lastAlertCheck ?? 0) < CHECK_EVERY) return 0;
  if (s.alertsAll === false && !force) return 0;
  const watch = watchT.all();
  const lots = collectionT.all().filter(hasLotAlert);
  if (!watch.length && !lots.length) { setSettings({ lastAlertCheck: Date.now() }); return 0; }

  const ids = [...new Set([...watch.map((w) => w.card.id), ...lots.map((i) => i.card.id)])];
  const { found } = await getCollection(ids.map((id) => ({ id })));
  const fresh = new Map(found.map((c) => [c.id, c]));
  const needPrints = watch.filter((w) => w.card.oracle_id && (w.priceMode === 'cheapest' || alertOn('printing', s) || !w.knownPrints));
  const prints = await printsByOracle([...new Set(needPrints.map((w) => w.card.oracle_id!))]);

  // Re-read after the network round trips so edits made meanwhile aren't lost.
  const items: WatchItem[] = [];
  const notes: Evaluation['notes'] = [];
  for (const current of watchT.all()) {
    let w: WatchItem = { ...current, card: fresh.get(current.card.id) ?? current.card };
    const list = current.card.oracle_id ? prints.get(current.card.oracle_id) : undefined;
    if (list?.length) {
      if (w.priceMode === 'cheapest') w = { ...w, cheapest: cheapestPrint(list, w.finish) };
      const p = evaluatePrintings(w, list, s);
      w = p.item;
      notes.push(...p.notes);
    }
    const e = evaluatePrice(w, watchedPrice(w), s);
    items.push(e.item);
    notes.push(...e.notes);
  }
  if (items.length) await watchT.putMany(items, false);
  await addNotifications(notes);
  const fromLots = await checkLotAlerts(fresh, s);
  setSettings({ lastAlertCheck: Date.now() });
  return notes.length + fromLots;
}

export async function addNotifications(notes: Evaluation['notes']) {
  if (!notes.length) return;
  const now = Date.now();
  await notificationsT.putMany(notes.map((n, i) => ({ ...n, id: uid(), read: false, createdAt: now + i, updatedAt: now })), false);
  await showSystemNotifications(notes);
}

/** Delete notifications older than KEEP_NOTIFICATIONS_DAYS. */
export async function pruneNotifications(now = Date.now()) {
  const old = notificationsT.all().filter((n) => now - n.createdAt > KEEP_NOTIFICATIONS_DAYS * DAY).map((n) => n.id);
  if (old.length) await notificationsT.removeMany(old);
}

/**
 * Testing aid (Settings → Notifications): pretend a watched card's price moved across its target,
 * through the same rules as a real check. Returns what happened, for a short message.
 */
export async function simulateCrossing(direction: 'below' | 'above'): Promise<string> {
  const s = getSettings();
  const w = watchT.all().find((x) => (direction === 'below' ? x.targetPrice != null : x.targetAbove != null));
  if (!w) {
    // No watched card with that target: try a collection lot's alert instead.
    const lot = collectionT.all().find((x) => (direction === 'below' ? x.alertBelow != null : x.alertAbove != null));
    if (!lot) return `No watched card or collection lot has a ${direction === 'below' ? 'buy-at or drop-to' : 'rise-to'} alert. Set one on the watchlist or a lot first.`;
    const t = direction === 'below' ? lot.alertBelow! : lot.alertAbove!;
    const away = { ...evaluateLot(lot, direction === 'below' ? t + 1 : Math.max(0, t - 1), s).item, lastPrice: finishPrice(lot.card, lot.finish) };
    const e = evaluateLot(away, direction === 'below' ? Math.max(0, t - 0.01) : t + 0.01, s);
    await addNotifications(e.notes);
    return e.notes.length ? `Test alert added for ${lot.card.name} (collection).` : `No alert: ${direction === 'below' ? 'price below' : 'price above'} alerts are turned off.`;
  }
  const target = direction === 'below' ? w.targetPrice! : w.targetAbove!;
  // Step back across the threshold first, so the crossing counts even if it was already crossed.
  const away = { ...evaluatePrice(w, direction === 'below' ? target + 1 : Math.max(0, target - 1), s).item, lastPrice: watchedPrice(w) };
  const e = evaluatePrice(away, direction === 'below' ? Math.max(0, target - 0.01) : target + 0.01, s);
  await addNotifications(e.notes);
  return e.notes.length ? `Test alert added for ${w.card.name}.` : `No alert: ${direction === 'below' ? 'price below' : 'price above'} alerts are turned off.`;
}

let timer: number | undefined;
/** Check on launch, then hourly while the app stays open (each run skips itself if checked recently). */
export function startAlertChecks() {
  void pruneNotifications().catch(() => undefined);
  void runAlertCheck().catch(() => undefined);
  window.clearInterval(timer);
  timer = window.setInterval(() => void runAlertCheck().catch(() => undefined), 60 * 60 * 1000);
}
