import { beforeEach, describe, expect, it } from 'vitest';
import { BACKUP_VERSION, makeBackup, parseBackup, planMerge, restoreBackup } from '../src/lib/backup';
import { newGame } from '../src/lib/game';
import { allImages, getImage, getSettings, loadSavedGame, notificationsT, putImage, saveGame, setSettings, watchT } from '../src/lib/store';
import type { AppNotification, WatchItem } from '../src/types';
import { card, freshDb } from './helpers';

const note = (id: string, updatedAt = 1): AppNotification => ({ id, kind: 'below', watchId: 'w', cardId: 'c', cardName: 'Sol Ring', read: false, createdAt: 1, updatedAt });
const watch = (id: string, qty: number, updatedAt: number): WatchItem => ({ id, card: card('Sol Ring'), finish: 'nonfoil', qty, addedAt: 1, updatedAt });

beforeEach(async () => {
  await freshDb();
});

describe('backup v2', () => {
  it('round-trips notifications, the game in progress and uploaded images', async () => {
    await notificationsT.put(note('n1'), false);
    const game = newGame(3, 30);
    await saveGame(game);
    const imageId = await putImage(new Blob([new Uint8Array([1, 2, 3, 250])], { type: 'image/jpeg' }));
    const text = JSON.stringify(await makeBackup());

    await freshDb();
    const { backup, summary } = parseBackup(text);
    expect(summary).toMatchObject({ notifications: 1, images: 1, game: true, droppedTotal: 0 });
    await restoreBackup(backup);
    expect(notificationsT.all().map((n) => n.id)).toEqual(['n1']);
    expect((await loadSavedGame())?.id).toBe(game.id);
    const blob = await getImage(imageId);
    expect([...new Uint8Array(await blob!.arrayBuffer())]).toEqual([1, 2, 3, 250]);
  });

  it('still reads a version 1 backup (no notifications, game or images)', () => {
    const v1 = { app: 'deckforge', version: 1, exportedAt: '2026-11-01T00:00:00Z', decks: [], collection: [], settings: {} };
    const { backup, summary } = parseBackup(JSON.stringify(v1));
    expect(backup.version).toBe(BACKUP_VERSION);
    expect(backup.notifications).toEqual([]);
    expect(backup.game).toBeNull();
    expect(summary.images).toBe(0);
  });

  it('merge: adds new records, keeps the newer copy of shared ones, keeps this device\'s settings and game', async () => {
    // The backup: watch items a (old), b (new), and a game.
    await watchT.putMany([watch('a', 1, 100), watch('b', 2, 100)], false);
    await saveGame(newGame(2, 40));
    setSettings({ lifeStartingLife: 20 });
    const { backup } = parseBackup(JSON.stringify(await makeBackup()));

    // This device: a changed later (qty 5), c only here, its own game and settings.
    await freshDb();
    await watchT.putMany([watch('a', 5, 200), watch('c', 3, 50)], false);
    const mine = newGame(4, 40);
    await saveGame(mine);
    setSettings({ lifeStartingLife: 30 });

    const plan = await planMerge(backup);
    expect(plan.byStore.watchlist).toEqual({ added: 1, updated: 0 });
    await restoreBackup(backup, 'merge');
    expect(watchT.all().map((w) => [w.id, w.qty]).sort()).toEqual([['a', 5], ['b', 2], ['c', 3]]);
    expect((await loadSavedGame())?.id).toBe(mine.id);
    expect(getSettings().lifeStartingLife).toBe(30);
  });

  it('merge takes a backup copy that changed later than the local one', async () => {
    await watchT.put(watch('a', 9, 500), false);
    const { backup } = parseBackup(JSON.stringify(await makeBackup()));
    await freshDb();
    await watchT.put(watch('a', 1, 100), false);
    expect((await planMerge(backup)).byStore.watchlist).toEqual({ added: 0, updated: 1 });
    await restoreBackup(backup, 'merge');
    expect(watchT.all()[0].qty).toBe(9);
  });

  it('replace clears images and the game that are not in the backup', async () => {
    const { backup } = parseBackup(JSON.stringify(await makeBackup())); // empty
    await putImage(new Blob([new Uint8Array([9])], { type: 'image/png' }));
    await saveGame(newGame(2, 40));
    await restoreBackup(backup, 'replace');
    expect(await allImages()).toEqual([]);
    expect(await loadSavedGame()).toBeUndefined();
  });
});
