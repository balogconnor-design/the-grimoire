import { openDB, type IDBPDatabase, type IDBPTransaction } from 'idb';
import { useSyncExternalStore } from 'react';
import { recordChanges } from './deckHistory';
import type { ThemeChoice } from './themes';
import type { Background, Game } from './game';
import type { AppNotification, CollectionItem, Deck, DeckSnapshot, GameResult, GlobalCardTags, PriceSnapshot, PurchasedDeck, SaleRecord, SavedSearch, WatchItem } from '../types';

// Internal name: renaming it makes existing data unreadable. Keep "deckforge".
const DB_NAME = 'deckforge';
const DB_VERSION = 8;
export const STORES = ['decks', 'collection', 'watchlist', 'sales', 'prices', 'searches', 'owneddecks', 'cardtags', 'decksnaps', 'game', 'images', 'notifications', 'gameresults', 'meta'] as const;
export type StoreName = (typeof STORES)[number];

type UpgradeStep = (d: IDBPDatabase) => void;

/** Create whatever stores are missing, so existing data is untouched. Idempotent. */
const ensureStores: UpgradeStep = (d) => {
  for (const s of STORES) {
    if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: s === 'meta' ? 'key' : 'id' });
  }
};

/**
 * Schema upgrade steps, keyed by the version they upgrade TO. Opening runs every step after the
 * stored version, in order. v1 had only 'decks'; v2/v3 added the rest; v4 added 'cardtags' (global tags); v5 added 'decksnaps' (deck snapshots); v6 added 'game' (life tracker game in progress) and 'images' (uploaded panel backgrounds); v7 added 'notifications' (watchlist alert inbox); v8 added 'gameresults' (win-rate tracker). Add a step here (and bump
 * DB_VERSION) only when the schema itself changes.
 */
export const UPGRADES: Record<number, UpgradeStep> = {
  1: ensureStores,
  2: ensureStores,
  3: ensureStores,
  4: ensureStores,
  5: ensureStores,
  6: ensureStores,
  7: ensureStores,
  8: ensureStores,
};

// ---------- Connection status (upgrades across tabs) ----------

/**
 * ok       — normal.
 * blocked  — this tab needs to upgrade the database, but another tab with an older version still has it open.
 * replaced — a newer version opened in another tab and needed the database, so this tab let go of it.
 */
export type DbStatus = 'ok' | 'blocked' | 'replaced';
let dbStatus: DbStatus = 'ok';
const dbStatusListeners = new Set<() => void>();
function setDbStatus(next: DbStatus) {
  if (dbStatus === next) return;
  dbStatus = next;
  dbStatusListeners.forEach((l) => l());
}
const subscribeDbStatus = (l: () => void) => { dbStatusListeners.add(l); return () => { dbStatusListeners.delete(l); }; };
export const getDbStatus = () => dbStatus;
export const useDbStatus = () => useSyncExternalStore(subscribeDbStatus, () => dbStatus);

export const REPLACED_MESSAGE = 'The Grimoire was updated in another tab. Reload this tab to keep going.';

let dbPromise: Promise<IDBPDatabase> | null = null;

function open(): Promise<IDBPDatabase> {
  const p: Promise<IDBPDatabase> = openDB(DB_NAME, DB_VERSION, {
    upgrade(d, oldVersion, newVersion) {
      for (let v = oldVersion + 1; v <= (newVersion ?? DB_VERSION); v++) UPGRADES[v]?.(d);
    },
    // Another tab (an older version of the app) still has the database open, so the upgrade waits.
    blocked: () => setDbStatus('blocked'),
    // A newer version wants to upgrade: close our connection so it isn't stuck waiting on this tab.
    // This tab's code is now out of date, so it stops saving until it is reloaded.
    blocking: () => {
      void p.then((d) => d.close());
      const gone = Promise.reject(new Error(REPLACED_MESSAGE));
      gone.catch(() => undefined);
      dbPromise = gone;
      setDbStatus('replaced');
    },
    // The browser closed the connection on its own (e.g. storage cleared): reopen on next use.
    terminated: () => { if (dbPromise === p) dbPromise = null; },
  });
  p.then(() => { if (dbStatus === 'blocked') setDbStatus('ok'); }, () => undefined);
  return p;
}

export function db() {
  dbPromise ??= open();
  return dbPromise;
}

/** Tests only: close and forget the connection so a fresh fake database can be opened. */
export async function resetDbForTests() {
  if (dbPromise) await dbPromise.then((d) => d.close(), () => undefined);
  dbPromise = null;
  setDbStatus('ok');
}

// ---------- Save-error reporting ----------

type ErrorListener = (message: string) => void;
const errorListeners = new Set<ErrorListener>();
/** The UI (Toast provider) subscribes here to show failed writes. */
export function onSaveError(l: ErrorListener) {
  errorListeners.add(l);
  return () => { errorListeners.delete(l); };
}
const reported = new WeakSet<object>();
/** True when this error was already shown to the user by the store (so callers needn't toast it again). */
export const wasReported = (err: unknown) => typeof err === 'object' && err !== null && reported.has(err);
export function reportSaveError(err: unknown) {
  if (typeof err === 'object' && err !== null) reported.add(err);
  const why = err instanceof Error ? err.message : String(err);
  const msg = why === REPLACED_MESSAGE ? `Couldn't save your changes. ${REPLACED_MESSAGE}` : `Couldn't save your changes${why ? ` (${why})` : ''}. The screen now shows what is actually saved.`;
  if (!errorListeners.size) console.error(msg);
  errorListeners.forEach((l) => l(msg));
}

// ---------- Generic reactive table ----------

interface Row { id: string; updatedAt: number }

interface Committed<T> { cleared: boolean; puts: Map<string, T>; deletes: Set<string> }

export interface Table<T extends Row> {
  name: StoreName;
  all: () => T[];
  get: (id: string) => T | undefined;
  load: () => Promise<void>;
  put: (row: T, touch?: boolean) => Promise<void>;
  putMany: (rows: T[], touch?: boolean) => Promise<void>;
  remove: (id: string) => Promise<void>;
  removeMany: (ids: string[]) => Promise<void>;
  replaceAll: (rows: T[]) => Promise<void>;
  update: (id: string, fn: (draft: T) => T | void) => void;
  /** Apply changes that a transaction has already committed to the database. */
  applyCommitted: (c: Committed<T>) => void;
  useAll: () => T[];
  useOne: (id: string | undefined) => T | undefined;
  useLoaded: () => boolean;
}

const tables = new Map<StoreName, Table<Row>>();

// ---------- Other tabs ----------

/**
 * Each tab keeps its own copy of the data in memory. After a save, a tab names the stores it changed
 * on this channel, and every other open tab reloads them, so a tab never edits (and saves over)
 * an out-of-date copy.
 */
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('grimoire-data') : null;
/** Per table: reload after another tab saved; begin/end bracket this tab's own writes to it. */
const reloaders = new Map<StoreName, { reload: () => void; begin: () => void; end: () => void }>();

function announce(stores: StoreName[]) {
  if (!stores.length) return;
  try { channel?.postMessage({ stores }); } catch { /* channel closed */ }
}

channel?.addEventListener('message', (e: MessageEvent<{ stores?: unknown }>) => {
  const stores = Array.isArray(e.data?.stores) ? (e.data.stores as StoreName[]) : [];
  for (const s of stores) {
    if (s === 'meta') { if (!settingsWriting) void loadSettings().catch(() => undefined); }
    else reloaders.get(s)?.reload();
  }
});

function createTable<T extends Row>(name: StoreName, sort: (a: T, b: T) => number): Table<T> {
  let rows: T[] = [];
  let loaded = false;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  };
  const set = (next: T[]) => {
    rows = next.sort(sort);
    emit();
  };

  /**
   * Single-store writes are optimistic (the screen updates at once). If the write fails, the
   * table is reloaded from the database, the error is reported to the UI, and the promise rejects.
   */
  const guarded = async (write: () => Promise<void>) => {
    const hooks = reloaders.get(name)!;
    hooks.begin();
    try {
      await write();
      announce([name]);
    } catch (e) {
      await t.load().catch(() => undefined);
      reportSaveError(e);
      throw e;
    } finally {
      hooks.end();
    }
  };

  // Another tab saved to this store. Reload it, but never over this tab's own unsaved (optimistic)
  // rows: while a write is in flight, or if one started during the read, reload once it's done.
  let writing = 0;
  let started = 0;
  let stale = false;
  const reloadFromOtherTab = async () => {
    if (writing) { stale = true; return; }
    const before = started;
    const next = (await (await db()).getAll(name)) as T[];
    if (started !== before || writing) { stale = true; return; }
    set(next);
  };
  reloaders.set(name, {
    reload: () => void reloadFromOtherTab().catch(() => undefined),
    begin: () => { writing++; started++; },
    end: () => { writing--; if (!writing && stale) { stale = false; void reloadFromOtherTab().catch(() => undefined); } },
  });

  const t: Table<T> = {
    name,
    all: () => rows,
    get: (id) => rows.find((r) => r.id === id),
    async load() {
      rows = ((await (await db()).getAll(name)) as T[]).sort(sort);
      loaded = true;
      emit();
    },
    async putMany(input, touch = true) {
      if (!input.length) return;
      const now = Date.now();
      const next = touch ? input.map((r) => ({ ...r, updatedAt: now })) : input;
      const ids = new Set(next.map((r) => r.id));
      set([...next, ...rows.filter((r) => !ids.has(r.id))]);
      await guarded(async () => {
        const tx = (await db()).transaction(name, 'readwrite');
        await Promise.all([...next.map((r) => tx.store.put(r)), tx.done]);
      });
    },
    put: (row, touch) => t.putMany([row], touch),
    async removeMany(ids) {
      const s = new Set(ids);
      set(rows.filter((r) => !s.has(r.id)));
      await guarded(async () => {
        const tx = (await db()).transaction(name, 'readwrite');
        await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
      });
    },
    remove: (id) => t.removeMany([id]),
    async replaceAll(next) {
      set([...next]);
      await guarded(async () => {
        const tx = (await db()).transaction(name, 'readwrite');
        await Promise.all([tx.store.clear(), ...next.map((r) => tx.store.put(r)), tx.done]);
      });
    },
    update(id, fn) {
      const current = t.get(id);
      if (!current) return;
      const draft = structuredClone(current);
      t.put(fn(draft) ?? draft).catch(() => undefined); // failure already reported + reloaded
    },
    applyCommitted({ cleared, puts, deletes }) {
      const base = cleared ? [] : rows.filter((r) => !deletes.has(r.id) && !puts.has(r.id));
      set([...puts.values(), ...base]);
    },
    useAll: () => useSyncExternalStore(subscribe, () => rows),
    useOne: (id) => useSyncExternalStore(subscribe, () => rows.find((r) => r.id === id)),
    useLoaded: () => useSyncExternalStore(subscribe, () => loaded),
  };
  tables.set(name, t as unknown as Table<Row>);
  return t;
}

const byUpdated = (a: Row, b: Row) => b.updatedAt - a.updatedAt;

export const decksT = createTable<Deck>('decks', byUpdated);
export const collectionT = createTable<CollectionItem>('collection', (a, b) => a.card.name.localeCompare(b.card.name) || a.card.set.localeCompare(b.card.set));
export const watchT = createTable<WatchItem>('watchlist', byUpdated);
export const salesT = createTable<SaleRecord>('sales', (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
export const pricesT = createTable<PriceSnapshot>('prices', (a, b) => a.id.localeCompare(b.id)); // oldest -> newest
export const searchesT = createTable<SavedSearch>('searches', (a, b) => a.name.localeCompare(b.name));

export const ownedDecksT = createTable<PurchasedDeck>('owneddecks', (a, b) => (b.acquiredAt ?? '').localeCompare(a.acquiredAt ?? '') || b.createdAt - a.createdAt);

/** Global card tags, keyed by card name (not tied to a deck or an owned copy). */
export const globalTagsT = createTable<GlobalCardTags>('cardtags', (a, b) => a.id.localeCompare(b.id));

/** Saved copies of decks (newest first). Kept apart from the deck so everyday deck saves stay small. */
export const snapshotsT = createTable<DeckSnapshot>('decksnaps', (a, b) => b.createdAt - a.createdAt);

/** Watchlist alert inbox (newest first). */
export const notificationsT = createTable<AppNotification>('notifications', (a, b) => b.createdAt - a.createdAt);

/** Win-rate tracker: games played with your decks (newest first). */
export const gameResultsT = createTable<GameResult>('gameresults', (a, b) => b.playedAt - a.playedAt || b.createdAt - a.createdAt);

export const TABLES = [decksT, collectionT, watchT, salesT, pricesT, searchesT, ownedDecksT, globalTagsT, snapshotsT, notificationsT, gameResultsT];

// ---------- Settings (meta store, key/value) ----------

export interface Settings {
  buyListMode: 'sum' | 'max';
  ignoreBasics: boolean;
  conditionAdjust: boolean;
  lastBackupAt?: number;
  lastCollectionRefresh?: number;
  /** Opt-in: fetch public EDHREC data (salt scores, commander suggestions). Off by default. */
  edhrec?: boolean;
  /** Opt-in: use Scryfall oracle tags (◆ ramp, removal…) on cards. Off by default. */
  scryfallTags?: boolean;
  /** Scryfall tag labels hidden one by one (kept while the tags are off). */
  hiddenScryfallTags?: string[];
  /** Existing lots were written into the transaction ledger as "bought" rows. */
  ledgerBackfilled?: boolean;
  /** Settings → Appearance. Unset until first changed (then the old dark/light choice is used). */
  theme?: ThemeChoice;
  /** Format picked first when creating or importing a deck. */
  defaultFormat?: string;
  /** Deck list (List view): flow groups into columns when it's wide enough (on unless false). The deck page's button overrides it for the visit. */
  deckColumns?: boolean;
  /** Life tracker: starting life and number of players for a new game. */
  lifeStartingLife?: number;
  lifePlayers?: number;
  /** Life tracker: the background behind every panel that has none of its own. */
  lifeTableBackground?: Background;
  /** Life tracker: typeface (LIFE_FONTS id) and color of the life numbers; unset = standard / the panel's text color. */
  lifeFont?: string;
  lifeColor?: string;
  /** Watchlist alerts. Each is on unless set to false; `alertsAll` false turns every type off. */
  alertsAll?: boolean;
  alertBelow?: boolean;
  alertAbove?: boolean;
  alertPrinting?: boolean;
  /** Opt-in: also show new watchlist alerts as phone / browser notifications (off unless true). */
  systemNotifications?: boolean;
  /** When the watchlist was last checked for alerts. */
  lastAlertCheck?: number;
  /** Android app: check GitHub Releases for a newer version (on unless false). */
  checkUpdates?: boolean;
  lastUpdateCheck?: number;
}

export const DEFAULT_SETTINGS: Settings = { buyListMode: 'sum', ignoreBasics: true, conditionAdjust: false };
let settings: Settings = DEFAULT_SETTINGS;
const settingsListeners = new Set<() => void>();
const emitSettings = (next: Settings) => {
  settings = next;
  settingsListeners.forEach((l) => l());
};

let settingsLoaded = false;

export async function loadSettings() {
  const row = await (await db()).get('meta', 'settings');
  settingsLoaded = true;
  emitSettings({ ...DEFAULT_SETTINGS, ...(row?.value ?? {}) });
}

export function getSettings() {
  return settings;
}

/** Settings saves in flight (a reload from another tab waits for them, so it can't undo this tab's change). */
let settingsWriting = 0;

export function setSettings(patch: Partial<Settings>) {
  emitSettings({ ...settings, ...patch });
  const value = settings;
  settingsWriting++;
  db()
    .then((d) => d.put('meta', { key: 'settings', value }))
    .then(() => announce(['meta']))
    .catch(async (e) => {
      await loadSettings().catch(() => undefined);
      reportSaveError(e);
    })
    .finally(() => { settingsWriting--; });
}

export async function replaceSettings(next: Partial<Settings>) {
  const value = { ...DEFAULT_SETTINGS, ...next };
  await transact(['meta'], async (tx) => { tx.putSettings(value); });
}

const subscribeSettings = (l: () => void) => { settingsListeners.add(l); return () => settingsListeners.delete(l); };
/** Call `l` whenever the settings change (including when they are first loaded). Returns an unsubscribe. */
export const onSettingsChange = (l: () => void) => { settingsListeners.add(l); return () => { settingsListeners.delete(l); }; };

export function useSettings(): Settings {
  return useSyncExternalStore(subscribeSettings, () => settings);
}

/** True once saved settings have been read from storage (before that, useSettings returns defaults). */
export function useSettingsLoaded(): boolean {
  return useSyncExternalStore(subscribeSettings, () => settingsLoaded);
}

export async function loadAll() {
  await Promise.all([...TABLES.map((t) => t.load()), loadSettings()]);
}

// ---------- Multi-store transactions ----------

/**
 * Handle passed to a transact() callback. Reads see earlier writes made in the same transaction.
 * Only await IndexedDB work (get/getAll) inside the callback: awaiting anything else (fetch, timers)
 * lets the browser auto-commit the transaction early.
 */
export interface Tx {
  get<T>(store: StoreName, id: string): Promise<T | undefined>;
  getAll<T>(store: StoreName): Promise<T[]>;
  /** Queue a put. `touch` (default true) stamps updatedAt like Table.put does. Returns the stored row. */
  put<T extends Row>(store: StoreName, row: T, touch?: boolean): T;
  delete(store: StoreName, id: string): void;
  clear(store: StoreName): void;
  getSettings(): Promise<Settings>;
  putSettings(next: Settings): void;
}

type RWTx = IDBPTransaction<unknown, StoreName[], 'readwrite'>;

/**
 * Run one IndexedDB transaction across every store an operation touches. Either every write
 * commits or none do. In-memory tables (and settings) are updated only after the commit.
 * On failure the transaction is aborted, the error is reported to the UI, touched tables are
 * reloaded from the database, and the promise rejects.
 */
export async function transact<R>(stores: StoreName[], fn: (tx: Tx) => Promise<R>): Promise<R> {
  const changes = new Map<StoreName, Committed<Row>>();
  const change = (s: StoreName) => {
    let c = changes.get(s);
    if (!c) changes.set(s, (c = { cleared: false, puts: new Map(), deletes: new Set() }));
    return c;
  };
  let newSettings: Settings | undefined;
  const pending: Promise<unknown>[] = [];
  const track = (p: Promise<unknown>) => { pending.push(p); p.catch(() => undefined); };

  let tx: RWTx | undefined;
  const hooks = stores.map((s) => reloaders.get(s)).filter((h) => h != null);
  hooks.forEach((h) => h.begin());
  try {
    const t = (tx = (await db()).transaction(stores, 'readwrite') as unknown as RWTx);
    const store = (s: StoreName) => t.objectStore(s);
    const api: Tx = {
      get: async (s, id) => (await store(s).get(id)) as never,
      getAll: async (s) => (await store(s).getAll()) as never,
      put(s, row, touch = true) {
        const r = touch ? { ...row, updatedAt: Date.now() } : row;
        track(store(s).put(r));
        const c = change(s);
        c.deletes.delete(r.id);
        c.puts.set(r.id, r);
        return r;
      },
      delete(s, id) {
        track(store(s).delete(id));
        const c = change(s);
        c.puts.delete(id);
        c.deletes.add(id);
      },
      clear(s) {
        track(store(s).clear());
        const c = change(s);
        c.cleared = true;
        c.puts.clear();
        c.deletes.clear();
      },
      async getSettings() {
        if (newSettings) return newSettings;
        const row = (await store('meta').get('settings')) as { value?: Partial<Settings> } | undefined;
        return { ...DEFAULT_SETTINGS, ...(row?.value ?? {}) };
      },
      putSettings(next) {
        newSettings = next;
        track(store('meta').put({ key: 'settings', value: next }));
      },
    };
    const result = await fn(api);
    await Promise.all(pending);
    await t.done;
    for (const [s, c] of changes) tables.get(s)?.applyCommitted(c);
    if (newSettings) emitSettings(newSettings);
    announce([...changes.keys(), ...(newSettings ? (['meta'] as const) : [])]);
    return result;
  } catch (e) {
    try { tx?.abort(); } catch { /* already finished */ }
    await tx?.done.catch(() => undefined);
    await Promise.all(stores.map((s) => (s === 'meta' ? loadSettings() : tables.get(s)?.load())?.catch(() => undefined)));
    reportSaveError(e);
    throw e;
  } finally {
    hooks.forEach((h) => h.end());
  }
}

// ---------- Deck API (kept for existing callers) ----------

export const loadDecks = () => decksT.load();
export function useDecks(): { decks: Deck[]; loaded: boolean } {
  return { decks: decksT.useAll(), loaded: decksT.useLoaded() };
}
export const useDeck = (id: string | undefined) => decksT.useOne(id);
export const getDeck = (id: string) => decksT.get(id);
/**
 * Save a deck. Card and commander changes since the stored version are added to its changelog
 * (a note starts a session of its own, e.g. "Restored snapshot ...").
 */
export const saveDeck = (deck: Deck, opts: { note?: string } = {}) =>
  decksT.put({ ...deck, changelog: recordChanges(getDeck(deck.id), deck, opts) });

/** Immutable update helper: fn receives a draft copy of the deck. */
export function updateDeck(id: string, fn: (d: Deck) => Deck | void) {
  const current = getDeck(id);
  if (!current) return;
  const draft: Deck = { ...current, entries: current.entries.map((e) => ({ ...e })) };
  const result = fn(draft) ?? draft;
  saveDeck(result).catch(() => undefined); // failure already reported + reloaded
}

/** Delete a deck, its snapshots and game results, and release the collection copies committed to it, in one transaction. */
export async function deleteDeck(id: string) {
  await transact(['decks', 'collection', 'decksnaps', 'gameresults'], async (tx) => {
    tx.delete('decks', id);
    for (const s of await tx.getAll<DeckSnapshot>('decksnaps')) if (s.deckId === id) tx.delete('decksnaps', s.id);
    for (const r of await tx.getAll<GameResult>('gameresults')) if (r.deckId === id) tx.delete('gameresults', r.id);
    for (const i of await tx.getAll<CollectionItem>('collection')) {
      if (!i.allocations?.[id]) continue;
      const allocations = { ...i.allocations };
      delete allocations[id];
      tx.put('collection', { ...i, allocations });
    }
  });
}

// ---------- Life tracker (game in progress, uploaded images) ----------

const GAME_ID = 'current';
/** The newest game waiting to be written, and the write loop running now (if any). */
let pendingGame: { game: Game | null } | null = null;
let gameSaving: Promise<void> | null = null;

/** The saved game in progress, if any. */
export async function loadSavedGame(): Promise<Game | undefined> {
  const row = (await (await db()).get('game', GAME_ID)) as { game?: Game } | undefined;
  return row?.game;
}

/**
 * Save the game (null deletes it). Rapid taps don't queue a write each: while one write runs, only
 * the newest game waits, and it's written next. The promise settles once the newest game is saved.
 */
export function saveGame(game: Game | null): Promise<void> {
  pendingGame = { game };
  gameSaving ??= (async () => {
    let error: unknown = null;
    try {
      while (pendingGame) {
        const { game: g } = pendingGame;
        pendingGame = null;
        try {
          const d = await db();
          if (g) await d.put('game', { id: GAME_ID, game: g, updatedAt: g.updatedAt });
          else await d.delete('game', GAME_ID);
          error = null;
        } catch (e) {
          error = e;
        }
      }
    } finally {
      gameSaving = null;
    }
    if (error) throw error;
  })();
  return gameSaving;
}

/** Stored as bytes + type rather than a Blob: some WebKit builds can't put a Blob in IndexedDB. */
export interface StoredImage { id: string; data: ArrayBuffer; type: string; createdAt: number; updatedAt: number }

export async function putImage(blob: Blob): Promise<string> {
  const id = 'img-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const now = Date.now();
  const data = await blob.arrayBuffer();
  await (await db()).put('images', { id, data, type: blob.type || 'image/jpeg', createdAt: now, updatedAt: now } satisfies StoredImage);
  return id;
}

/** Every stored image, for backups. */
export async function allImages(): Promise<StoredImage[]> {
  return (await (await db()).getAll('images')) as StoredImage[];
}

export async function getImage(id: string): Promise<Blob | undefined> {
  const row = (await (await db()).get('images', id)) as StoredImage | undefined;
  return row ? new Blob([row.data], { type: row.type }) : undefined;
}

/** Delete stored images no longer used by the saved game. */
export async function pruneImages(keep: Set<string>) {
  const d = await db();
  for (const key of (await d.getAllKeys('images')) as string[]) if (!keep.has(key)) await d.delete('images', key);
}
