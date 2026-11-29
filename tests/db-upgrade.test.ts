import { beforeEach, describe, expect, it } from 'vitest';
import { openDB } from 'idb';
import { db, getDbStatus, resetDbForTests, saveDeck } from '../src/lib/store';
import { newDeck } from '../src/lib/actions';
import { freshDb } from './helpers';

// The app's internal database name (see store.ts).
const DB_NAME = 'deckforge';

beforeEach(async () => {
  await freshDb();
});

describe('database upgrades across tabs', () => {
  it('steps aside when a newer version (another tab) needs to upgrade', async () => {
    const current = (await db()).version;
    // A "newer tab" opens with a higher version: it must not hang waiting on this tab.
    const newer = await openDB(DB_NAME, current + 1);
    expect(newer.version).toBe(current + 1);
    expect(getDbStatus()).toBe('replaced');
    // This tab stops saving instead of writing with out-of-date code.
    await expect(saveDeck(newDeck('After upgrade', 'commander'))).rejects.toThrow(/updated in another tab/);
    newer.close();
  });

  it('waits for an older tab, then finishes loading once it closes', async () => {
    await resetDbForTests();
    globalThis.indexedDB = new IDBFactory();
    // An "older tab" holds the database at version 1 and doesn't let go on its own.
    const older = await openDB(DB_NAME, 1, { upgrade: (d) => { d.createObjectStore('decks', { keyPath: 'id' }); } });
    const opening = db();
    await new Promise((r) => setTimeout(r, 20));
    expect(getDbStatus()).toBe('blocked');
    older.close();
    const d = await opening;
    expect(d.objectStoreNames.contains('decksnaps')).toBe(true); // upgraded to the current version
    expect(getDbStatus()).toBe('ok');
  });
});
