import { describe, expect, it } from 'vitest';
import { COLLECTION_TABS, parseRoute } from '../src/lib/router';

describe('parseRoute', () => {
  it('goes home for the root and for unknown paths', () => {
    expect(parseRoute('/')).toEqual({ page: 'home' });
    expect(parseRoute('/nope')).toEqual({ page: 'home' });
    expect(parseRoute('')).toEqual({ page: 'home' });
  });

  it('reads a deck id', () => {
    expect(parseRoute('/deck/abc-123')).toEqual({ page: 'deck', id: 'abc-123' });
  });

  it('reads every collection tab, defaulting to overview', () => {
    expect(parseRoute('/collection')).toEqual({ page: 'collection', tab: 'overview' });
    for (const tab of COLLECTION_TABS) expect(parseRoute(`/collection/${tab}`)).toEqual({ page: 'collection', tab });
    expect(parseRoute('/collection/unknown')).toEqual({ page: 'collection', tab: 'overview' });
  });

  it('keeps the old "sales" tab link working', () => {
    expect(parseRoute('/collection/sales')).toEqual({ page: 'collection', tab: 'transactions' });
  });

  it('reads help', () => {
    expect(parseRoute('/help')).toEqual({ page: 'help' });
  });
});
