import { cleanTargetBracket } from './bracket';
import type { Game } from './game';
import type { AlertKind, AppNotification, Card, CollectionItem, Deck, DeckSnapshot, GameMethod, GameOutcome, GameResult, GlobalCardTags, PriceSnapshot, PurchasedDeck, SaleRecord, SavedSearch, TxKind, WatchItem } from '../types';
import { allocatedQty, backfillLedgerTx, clampAllocations, FINISH_LABEL, intentLabel, itemPL, itemUnitValue, printBadges } from './collection';
import {
  allImages, collectionT, decksT, DEFAULT_SETTINGS, gameResultsT, getSettings, globalTagsT, loadSavedGame, notificationsT, ownedDecksT, pricesT, salesT, searchesT, setSettings,
  snapshotsT, transact, watchT, type Settings, type StoreName,
} from './store';
import { isNativeApp, prefersShareSheet } from './device';

export type SaveResult = 'downloaded' | 'shared' | 'cancelled';

/**
 * Save a text file. On phones and tablets this opens the share sheet (Save to Files, Drive, AirDrop,
 * email...), which is more reliable there than a download, especially in the installed app; elsewhere,
 * or if sharing isn't possible, it downloads. Must be called straight from a click: the share sheet
 * needs the user's tap, so nothing may be awaited before calling this.
 */
export async function download(filename: string, text: string, type = 'text/plain'): Promise<SaveResult> {
  // The Android app's WebView can't download files: write it to the app's cache, then offer the share sheet.
  if (isNativeApp()) return saveInApp(filename, text);
  if (prefersShareSheet()) {
    const file = new File([text], filename, { type });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        return 'shared';
      } catch (err) {
        if ((err as Error).name === 'AbortError') return 'cancelled';
        // Any other failure: fall back to a normal download below.
      }
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}

async function saveInApp(filename: string, text: string): Promise<SaveResult> {
  const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  const { uri } = await Filesystem.writeFile({ path: filename, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
  try {
    await Share.share({ title: filename, files: [uri] });
    return 'shared';
  } catch (err) {
    if (/cancel/i.test((err as Error).message ?? '')) return 'cancelled';
    throw err;
  }
}

const stamp = () => new Date().toISOString().slice(0, 10);

// ---------- Collection exports ----------

/** "4 Sol Ring (C21) 263 *F*" — readable by Moxfield, Archidekt and most collection tools. */
export function collectionToText(items: CollectionItem[]): string {
  return items.map((i) => {
    const f = i.finish === 'foil' ? ' *F*' : i.finish === 'etched' ? ' *E*' : '';
    return `${i.qty} ${i.card.name} (${i.card.set.toUpperCase()}) ${i.card.collector_number}${f}`;
  }).join('\n') + '\n';
}

const csvCell = (v: unknown) => {
  if (v == null) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function collectionToCSV(items: CollectionItem[], deckName: (id: string) => string): string {
  const head = [
    'Name', 'Set code', 'Set name', 'Collector number', 'Finish', 'Treatment', 'Language', 'Quantity', 'Condition',
    'Purchase price (each)', 'Acquired', 'Source', 'Current price (each)', 'Current value', 'P/L ($)', 'P/L (%)',
    'Status', 'Target price', 'Tags', 'Favorite', 'Allocated', 'Allocated to', 'Notes', 'Scryfall ID',
  ];
  const rows = items.map((i) => {
    const unit = itemUnitValue(i);
    const pl = itemPL(i);
    return [
      i.card.name, i.card.set.toUpperCase(), i.card.set_name, i.card.collector_number, FINISH_LABEL[i.finish],
      printBadges(i.card).join(' '), i.card.lang ?? 'en', i.qty, i.condition ?? '',
      i.purchasePrice?.toFixed(2) ?? '', i.acquiredAt ?? '', i.source ?? '', unit?.toFixed(2) ?? '',
      unit != null ? (unit * i.qty).toFixed(2) : '', pl.diff?.toFixed(2) ?? '', pl.pct?.toFixed(1) ?? '',
      intentLabel(i.intent), i.targetPrice?.toFixed(2) ?? '', i.tags.join('; '), i.favorite ? 'yes' : '',
      allocatedQty(i) || '', Object.entries(i.allocations).map(([d, n]) => `${deckName(d)} ×${n}`).join('; '),
      i.notes ?? '', i.card.id,
    ];
  });
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

export function exportCollection(items: CollectionItem[], format: 'text' | 'csv', deckName: (id: string) => string) {
  if (format === 'text') download(`collection-${stamp()}.txt`, collectionToText(items));
  else download(`collection-${stamp()}.csv`, collectionToCSV(items, deckName), 'text/csv');
}

// ---------- Full backup / restore ----------

// Internal key: renaming it makes old backups unreadable. Keep "deckforge".
const BACKUP_APP = 'deckforge';
/** v2 (2026-11-29) added notifications, the life tracker game in progress and uploaded images; v3 (2026-12-03) game results. */
export const BACKUP_VERSION = 3;

/** An uploaded image in a backup: its bytes as base64. */
export interface BackupImage { id: string; type: string; data: string }

export interface Backup {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
  decks: Deck[];
  collection: CollectionItem[];
  watchlist: WatchItem[];
  sales: SaleRecord[];
  prices: PriceSnapshot[];
  searches: SavedSearch[];
  ownedDecks: PurchasedDeck[];
  /** Global card tags. Missing from backups made before global tags existed. */
  globalTags: GlobalCardTags[];
  /** Deck snapshots. Missing from backups made before snapshots existed. */
  deckSnapshots: DeckSnapshot[];
  /** Watchlist alert inbox. Missing before v2. */
  notifications: AppNotification[];
  /** Life tracker game in progress, if any. Missing before v2. */
  game: Game | null;
  /** Uploaded life tracker backgrounds. Missing before v2. */
  images: BackupImage[];
  /** Win-rate tracker results. Missing before v3. */
  gameResults: GameResult[];
  settings: Partial<Settings>;
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** Everything on this device, as one backup. */
export async function makeBackup(): Promise<Backup> {
  const [game, images] = await Promise.all([loadSavedGame(), allImages()]);
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    decks: decksT.all(),
    collection: collectionT.all(),
    watchlist: watchT.all(),
    sales: salesT.all(),
    prices: pricesT.all(),
    searches: searchesT.all(),
    ownedDecks: ownedDecksT.all(),
    globalTags: globalTagsT.all(),
    deckSnapshots: snapshotsT.all(),
    notifications: notificationsT.all(),
    game: game ?? null,
    images: images.map((i) => ({ id: i.id, type: i.type, data: toBase64(i.data) })),
    gameResults: gameResultsT.all(),
    settings: { ...getSettings() },
  };
}

/** The backup file's text. Prepare it ahead of a click: saving on phones must start straight from the tap. */
export async function backupText(): Promise<string> {
  return JSON.stringify(await makeBackup());
}

/**
 * Save a full backup file. Pass text from backupText() when calling from a click (so phones can open
 * the share sheet). The "last backup" date only moves if the file was actually saved.
 */
export async function downloadBackup(text?: string): Promise<SaveResult> {
  const result = await download(`grimoire-backup-${stamp()}.json`, text ?? (await backupText()), 'application/json');
  if (result !== 'cancelled') setSettings({ lastBackupAt: Date.now() });
  return result;
}

/** Records dropped (or repaired) while reading a backup because they were incomplete or invalid. */
export interface DroppedCounts {
  decks: number;
  deckCards: number;
  collection: number;
  watchlist: number;
  sales: number;
  prices: number;
  searches: number;
  ownedDecks: number;
  globalTags: number;
  deckSnapshots: number;
  notifications: number;
  images: number;
  gameResults: number;
  /** Lots whose deck allocations added up to more than the lot's quantity (trimmed, not dropped). */
  allocationsClamped: number;
}

export interface BackupSummary {
  exportedAt: string;
  decks: number;
  collection: number;
  copies: number;
  watchlist: number;
  sales: number;
  prices: number;
  searches: number;
  ownedDecks: number;
  globalTags: number;
  deckSnapshots: number;
  notifications: number;
  images: number;
  gameResults: number;
  /** A life tracker game in progress is included. */
  game: boolean;
  dropped: DroppedCounts;
  /** Total records dropped (not counting clamped allocations). */
  droppedTotal: number;
}

/**
 * Upgrade raw backup data from an older backup format to the current one. Each step is keyed by
 * the version it upgrades FROM.
 */
const BACKUP_MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  // v1 to v2: no notifications, game or images yet.
  1: (raw) => ({ ...raw, notifications: [], game: null, images: [] }),
  // v2 to v3: no game results yet.
  2: (raw) => ({ ...raw, gameResults: [] }),
};

export function migrateBackup(raw: Record<string, unknown>, fromVersion: number): Record<string, unknown> {
  let data = raw;
  for (let v = fromVersion; v < BACKUP_VERSION; v++) {
    const step = BACKUP_MIGRATIONS[v];
    if (step) data = step(data);
  }
  return { ...data, version: BACKUP_VERSION };
}

// ---------- Record validation ----------

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TX_KINDS: TxKind[] = ['bought', 'received', 'sold', 'traded'];
const ALERT_KINDS: AlertKind[] = ['below', 'above', 'printing', 'update'];
const OUTCOMES: GameOutcome[] = ['win', 'loss', 'draw'];
const METHODS: GameMethod[] = ['combat', 'commander', 'poison', 'decked', 'altwin', 'combo', 'concede', 'losecard', 'simultaneous', 'drawcard', 'other'];
const posInt = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 1 ? Math.round(x) : undefined);

/** A stored card snapshot needs at least id, name, set and collector number. */
export function isValidCard(c: unknown): c is Card {
  return isObj(c) && isStr(c.id) && isStr(c.name) && isStr(c.set) && isStr(c.collector_number);
}

function cleanAllocations(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObj(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 1) out[k] = Math.floor(v);
  }
  return out;
}

/** Parse and sanity-check a backup file. Throws a readable error if it isn't one. */
export function parseBackup(text: string): { backup: Backup; summary: BackupSummary } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("That file isn't valid JSON.");
  }
  if (!isObj(data) || data.app !== BACKUP_APP || typeof data.version !== 'number') throw new Error("That file isn't a Grimoire backup.");
  if (data.version > BACKUP_VERSION) throw new Error('This backup was made by a newer version of the app.');
  const b = migrateBackup(data, data.version);

  const arr = (x: unknown, name: string): unknown[] => {
    if (x == null) return [];
    if (!Array.isArray(x)) throw new Error(`Backup is damaged (${name}).`);
    return x;
  };
  const dropped: DroppedCounts = { decks: 0, deckCards: 0, collection: 0, watchlist: 0, sales: 0, prices: 0, searches: 0, ownedDecks: 0, globalTags: 0, deckSnapshots: 0, notifications: 0, images: 0, gameResults: 0, allocationsClamped: 0 };
  const keep = <T,>(list: unknown[], key: Exclude<keyof DroppedCounts, 'deckCards' | 'allocationsClamped'>, fix: (x: Record<string, unknown>) => T | null): T[] => {
    const out: T[] = [];
    for (const x of list) {
      const v = isObj(x) ? fix(x) : null;
      if (v) out.push(v); else dropped[key]++;
    }
    return out;
  };

  const decks = keep<Deck>(arr(b.decks, 'decks'), 'decks', (d) => {
    if (!isStr(d.id) || !Array.isArray(d.entries)) return null;
    const entries = (d.entries as unknown[]).filter((e): e is Deck['entries'][number] => {
      const ok = isObj(e) && isStr(e.uid) && typeof e.qty === 'number' && e.qty >= 1 && isValidCard(e.card)
        && (e.board === 'main' || e.board === 'side' || e.board === 'maybe');
      if (!ok) dropped.deckCards++;
      return ok;
    });
    const deck = { ...(d as unknown as Deck), name: typeof d.name === 'string' ? d.name : 'Untitled deck', entries };
    if (deck.commanderUid && !entries.some((e) => e.uid === deck.commanderUid)) deck.commanderUid = undefined;
    if (!Array.isArray(deck.changelog)) delete deck.changelog;
    else deck.changelog = deck.changelog.filter((c) => isObj(c) && isStr(c.id) && typeof c.at === 'number' && Array.isArray(c.items));
    const target = cleanTargetBracket(deck.targetBracket);
    if (target) deck.targetBracket = target;
    else delete deck.targetBracket;
    return deck;
  });

  const collection = keep<CollectionItem>(arr(b.collection, 'collection'), 'collection', (i) => {
    if (!isStr(i.id) || !isValidCard(i.card) || typeof i.qty !== 'number' || !Number.isFinite(i.qty) || i.qty < 1) return null;
    const item: CollectionItem = {
      ...(i as unknown as CollectionItem),
      qty: Math.floor(i.qty),
      tags: Array.isArray(i.tags) ? i.tags.filter(isStr) : [],
      allocations: cleanAllocations(i.allocations),
      favorite: !!i.favorite,
      finish: i.finish === 'foil' || i.finish === 'etched' ? i.finish : 'nonfoil',
    };
    if (allocatedQty(item) > item.qty) {
      clampAllocations(item);
      dropped.allocationsClamped++;
    }
    return item;
  });

  const watchlist = keep<WatchItem>(arr(b.watchlist, 'watchlist'), 'watchlist', (w) => (isStr(w.id) && isValidCard(w.card) ? (w as unknown as WatchItem) : null));
  const sales = keep<SaleRecord>(arr(b.sales, 'sales'), 'sales', (s) =>
    isStr(s.id) && isValidCard(s.card) && TX_KINDS.includes(s.kind as TxKind) && typeof s.date === 'string' && DATE_RE.test(s.date)
      ? (s as unknown as SaleRecord) : null);
  const prices = keep<PriceSnapshot>(arr(b.prices, 'prices'), 'prices', (p) => (isStr(p.id) && isObj(p.prices) ? (p as unknown as PriceSnapshot) : null));
  const searches = keep<SavedSearch>(arr(b.searches, 'searches'), 'searches', (s) => (isStr(s.id) && typeof s.query === 'string' ? (s as unknown as SavedSearch) : null));
  const ownedDecks = keep<PurchasedDeck>(arr(b.ownedDecks, 'ownedDecks'), 'ownedDecks', (d) => (isStr(d.id) ? (d as unknown as PurchasedDeck) : null));

  const globalTags = keep<GlobalCardTags>(arr(b.globalTags, 'globalTags'), 'globalTags', (g) => {
    if (!isStr(g.id) || !Array.isArray(g.tags)) return null;
    const tags = [...new Set(g.tags.filter(isStr))];
    const favorite = g.favorite === true;
    return tags.length || favorite
      ? { id: g.id, card: isValidCard(g.card) ? g.card : undefined, tags, ...(favorite ? { favorite } : {}), updatedAt: typeof g.updatedAt === 'number' ? g.updatedAt : Date.now() }
      : null;
  });

  const deckIds = new Set(decks.map((d) => d.id));
  const deckSnapshots = keep<DeckSnapshot>(arr(b.deckSnapshots, 'deckSnapshots'), 'deckSnapshots', (s) => {
    if (!isStr(s.id) || !isStr(s.deckId) || !deckIds.has(s.deckId) || !Array.isArray(s.entries)) return null;
    const entries = (s.entries as unknown[]).filter((e): e is Deck['entries'][number] =>
      isObj(e) && isStr(e.uid) && typeof e.qty === 'number' && e.qty >= 1 && isValidCard(e.card) && (e.board === 'main' || e.board === 'side' || e.board === 'maybe'));
    const createdAt = typeof s.createdAt === 'number' ? s.createdAt : Date.now();
    return { ...(s as unknown as DeckSnapshot), name: typeof s.name === 'string' && s.name ? s.name : 'Snapshot', entries, createdAt, updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : createdAt };
  });

  const notifications = keep<AppNotification>(arr(b.notifications, 'notifications'), 'notifications', (n) =>
    isStr(n.id) && isStr(n.cardId) && ALERT_KINDS.includes(n.kind as AlertKind) && typeof n.createdAt === 'number'
      ? { ...(n as unknown as AppNotification), read: n.read === true, updatedAt: typeof n.updatedAt === 'number' ? n.updatedAt : n.createdAt } : null);
  const images = keep<BackupImage>(arr(b.images, 'images'), 'images', (i) =>
    isStr(i.id) && isStr(i.type) && typeof i.data === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(i.data) ? { id: i.id, type: i.type, data: i.data } : null);
  const gameResults = keep<GameResult>(arr(b.gameResults, 'gameResults'), 'gameResults', (r) => {
    if (!isStr(r.id) || !isStr(r.deckId) || !OUTCOMES.includes(r.outcome as GameOutcome) || typeof r.playedAt !== 'number') return null;
    const out: GameResult = {
      id: r.id, deckId: r.deckId, outcome: r.outcome as GameOutcome, source: r.source === 'tracker' ? 'tracker' : 'manual', playedAt: r.playedAt,
      opponents: Array.isArray(r.opponents) ? r.opponents.filter(isStr) : [],
      createdAt: typeof r.createdAt === 'number' ? r.createdAt : r.playedAt, updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : r.playedAt,
    };
    if (METHODS.includes(r.method as GameMethod)) out.method = r.method as GameMethod;
    if (isStr(r.detail)) out.detail = r.detail;
    if (isStr(r.notes)) out.notes = r.notes;
    const turn = posInt(r.turn);
    if (turn) out.turn = turn;
    const players = posInt(r.players);
    if (players) out.players = players;
    return out;
  });
  const g = b.game;
  const game = isObj(g) && Array.isArray(g.players) && g.players.length >= 1 && Array.isArray(g.past) && Array.isArray(g.future) ? (g as unknown as Game) : null;

  const backup: Backup = {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: typeof b.exportedAt === 'string' ? b.exportedAt : '',
    decks, collection, watchlist, sales, prices, searches, ownedDecks, globalTags, deckSnapshots, notifications, game, images, gameResults,
    settings: isObj(b.settings) ? (b.settings as Partial<Settings>) : {},
  };
  return {
    backup,
    summary: {
      exportedAt: backup.exportedAt,
      decks: decks.length,
      collection: collection.length,
      copies: collection.reduce((n, i) => n + i.qty, 0),
      watchlist: watchlist.length,
      sales: sales.length,
      prices: prices.length,
      searches: searches.length,
      ownedDecks: ownedDecks.length,
      globalTags: globalTags.length,
      deckSnapshots: deckSnapshots.length,
      notifications: notifications.length,
      images: images.length,
      gameResults: gameResults.length,
      game: !!game,
      dropped,
      droppedTotal: Object.values(dropped).reduce((a, n) => a + n, 0) - dropped.allocationsClamped,
    },
  };
}

export type RestoreMode = 'replace' | 'merge';

type Row = { id: string; updatedAt: number };

function tableGroups(b: Backup): [StoreName, Row[]][] {
  return [
    ['decks', b.decks], ['collection', b.collection], ['watchlist', b.watchlist], ['sales', b.sales],
    ['prices', b.prices], ['searches', b.searches], ['owneddecks', b.ownedDecks], ['cardtags', b.globalTags], ['decksnaps', b.deckSnapshots],
    ['notifications', b.notifications], ['gameresults', b.gameResults],
  ];
}

const imageRows = (b: Backup) => b.images.map((i) => ({ id: i.id, type: i.type, data: fromBase64(i.data), createdAt: Date.now(), updatedAt: Date.now() }));
const gameRow = (g: Game) => ({ id: 'current', game: g, updatedAt: g.updatedAt });

/** What a merge would do: rows added, and rows replaced by a newer copy (per store). */
export interface MergePlan { added: number; updated: number; byStore: Partial<Record<StoreName, { added: number; updated: number }>> }

/** A merge keeps whichever copy of a record changed last; records only on one side are kept. */
const mergeWins = (incoming: Row, existing: Row | undefined) => !existing || (incoming.updatedAt ?? 0) > (existing.updatedAt ?? 0);

export async function planMerge(b: Backup): Promise<MergePlan> {
  const local = new Map<StoreName, Row[]>([
    ['decks', decksT.all()], ['collection', collectionT.all()], ['watchlist', watchT.all()], ['sales', salesT.all()], ['prices', pricesT.all()],
    ['searches', searchesT.all()], ['owneddecks', ownedDecksT.all()], ['cardtags', globalTagsT.all()], ['decksnaps', snapshotsT.all()], ['notifications', notificationsT.all()],
    ['gameresults', gameResultsT.all()],
  ]);
  const plan: MergePlan = { added: 0, updated: 0, byStore: {} };
  for (const [store, rows] of tableGroups(b)) {
    const have = new Map((local.get(store) ?? []).map((r) => [r.id, r]));
    const c = { added: 0, updated: 0 };
    for (const r of rows) {
      const e = have.get(r.id);
      if (!e) c.added++; else if (mergeWins(r, e)) c.updated++;
    }
    if (c.added || c.updated) plan.byStore[store] = c;
    plan.added += c.added;
    plan.updated += c.updated;
  }
  const haveImages = new Set((await allImages()).map((i) => i.id));
  const newImages = b.images.filter((i) => !haveImages.has(i.id)).length;
  if (newImages) { plan.byStore.images = { added: newImages, updated: 0 }; plan.added += newImages; }
  if (b.game && !(await loadSavedGame())) { plan.byStore.game = { added: 1, updated: 0 }; plan.added++; }
  return plan;
}

/**
 * Restore a backup. All-or-nothing: one transaction.
 * - replace: everything on this device becomes the backup's contents (settings included).
 * - merge: records only in the backup are added; a record on both sides keeps whichever copy changed
 *   last. This device's settings and its game in progress stay; the backup's game is used only if
 *   there's none here.
 */
export async function restoreBackup(b: Backup, mode: RestoreMode = 'replace') {
  const groups = tableGroups(b);
  await transact([...groups.map(([s]) => s), 'game', 'images', 'meta'], async (tx) => {
    if (mode === 'replace') {
      for (const [store, rows] of groups) {
        tx.clear(store);
        for (const r of rows) tx.put(store, r, false);
      }
      tx.clear('images');
      for (const r of imageRows(b)) tx.put('images', r, false);
      tx.clear('game');
      if (b.game) tx.put('game', gameRow(b.game), false);
      tx.putSettings({ ...DEFAULT_SETTINGS, ...b.settings, lastBackupAt: Date.now() });
    } else {
      for (const [store, rows] of groups) {
        const have = new Map((await tx.getAll<Row>(store)).map((r) => [r.id, r]));
        for (const r of rows) if (mergeWins(r, have.get(r.id))) tx.put(store, r, false);
      }
      const haveImages = new Set((await tx.getAll<Row>('images')).map((r) => r.id));
      for (const r of imageRows(b)) if (!haveImages.has(r.id)) tx.put('images', r, false);
      if (b.game && !(await tx.get('game', 'current'))) tx.put('game', gameRow(b.game), false);
    }
    // Older backups have no ledger rows for their lots: let the backfill run (in the same transaction).
    await backfillLedgerTx(tx);
  });
}
