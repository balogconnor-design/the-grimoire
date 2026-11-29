import { describe, expect, it, vi } from 'vitest';
import { freshDb } from './helpers';

type Store = typeof import('../src/lib/store');

/** A second "tab": its own copy of the store module (own memory, own channel), same database. */
async function secondTab(): Promise<Store> {
  vi.resetModules();
  const other = (await import('../src/lib/store')) as Store;
  await other.loadAll();
  return other;
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(check()).toBe(true);
};

describe('two open tabs', () => {
  it("a save in one tab shows up in the other's copy, so it never saves over it", async () => {
    await freshDb();
    const a = (await import('../src/lib/store')) as Store;
    const b = await secondTab();
    const deck = { id: 'd1', name: 'Shared', format: 'commander', status: 'in-progress', entries: [], createdAt: 1, updatedAt: 1 };

    await a.decksT.put(deck as never);
    await until(() => b.decksT.get('d1')?.name === 'Shared');

    // Tab B renames it; tab A sees the new name before its next edit.
    await b.decksT.put({ ...(b.decksT.get('d1') as object), name: 'Renamed' } as never);
    await until(() => a.decksT.get('d1')?.name === 'Renamed');

    // Settings too.
    a.setSettings({ edhrec: true });
    await until(() => b.getSettings().edhrec === true);

    // Deletes, through a multi-store transaction.
    await b.deleteDeck('d1');
    await until(() => a.decksT.get('d1') === undefined);
  });
});
