// Watchlist alerts: price below / above a target, and new printings. There's no server, so checks run
// only while the app is open: on launch and then hourly, but at most every CHECK_EVERY (Scryfall
// updates prices about once a day). Results go into the notification inbox (notificationsT), and,
// when turned on, the phone / browser notifications too (systemNotify.ts).

import type { AlertKind, AppNotification, Card, Finish, WatchItem } from '../types';
import { finishPrice } from './collection';
import { cardImage } from './rules';
import { getCollection, searchCards, fetchPage } from './scryfall';
import { getSettings, notificationsT, setSettings, watchT, type Settings } from './store';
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

export interface Evaluation { item: WatchItem; notes: Omit<AppNotification, 'id' | 'read' | 'createdAt' | 'updatedAt'>[] }

/**
 * Compare a watched card's price with its targets. An alert fires when a threshold is first crossed,
 * then not again until the price goes back across it (`crossed` remembers which side it's on).
 * Crossings are tracked even while a type is turned off, so turning it on later doesn't flood the inbox.
 */
export function evaluatePrice(w: WatchItem, price: number | null, s: Settings = getSettings()): Evaluation {
  const previous = w.lastPrice ?? null;
  const crossed = { ...(w.crossed ?? {}) };
  const notes: Evaluation['notes'] = [];
  const base = { watchId: w.id, cardId: w.priceMode === 'cheapest' && w.cheapest ? w.cheapest.cardId : w.card.id, cardName: w.card.name, image: cardImage(w.card, 'small'), finish: w.finish };
  if (price != null) {
    if (w.targetPrice != null) {
      const now = price <= w.targetPrice;
      if (now && !crossed.below && alertOn('below', s)) notes.push({ ...base, kind: 'below', oldPrice: previous, newPrice: price, target: w.targetPrice });
      crossed.below = now;
    } else delete crossed.below;
    if (w.targetAbove != null) {
      const now = price >= w.targetAbove;
      if (now && !crossed.above && alertOn('above', s)) notes.push({ ...base, kind: 'above', oldPrice: previous, newPrice: price, target: w.targetAbove });
      crossed.above = now;
    } else delete crossed.above;
  }
  return { item: { ...w, crossed, lastPrice: price }, notes };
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
  if (!watch.length) { setSettings({ lastAlertCheck: Date.now() }); return 0; }

  const { found } = await getCollection(watch.map((w) => ({ id: w.card.id })));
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
  await watchT.putMany(items, false);
  await addNotifications(notes);
  setSettings({ lastAlertCheck: Date.now() });
  return notes.length;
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
  if (!w) return `No watched card has a ${direction === 'below' ? 'buy-at' : 'rise-to'} target. Set one on the watchlist first.`;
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
