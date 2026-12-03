import { useEffect, useState } from 'react';

// Hash routes: #/, #/deck/<id>, #/collection[/<tab>], #/help, #/settings, #/life, #/crash-test. Add a page by adding a Route variant and
// a pattern to ROUTES; App.tsx renders by `route.page`.

export const COLLECTION_TABS = ['overview', 'stats', 'inventory', 'favorites', 'decks', 'transactions', 'buy', 'binder', 'watch'] as const;
export type CollectionTab = (typeof COLLECTION_TABS)[number];

export type Route =
  | { page: 'home' }
  | { page: 'deck'; id: string }
  | { page: 'collection'; tab: CollectionTab }
  | { page: 'help' }
  | { page: 'settings' }
  | { page: 'life' }
  | { page: 'crash-test' };

/** Old tab names still found in bookmarks and links. */
const TAB_ALIASES: Record<string, CollectionTab> = { sales: 'transactions' };

const collectionTab = (raw: string | undefined): CollectionTab => {
  const t = TAB_ALIASES[raw ?? ''] ?? raw;
  return (COLLECTION_TABS as readonly string[]).includes(t ?? '') ? (t as CollectionTab) : 'overview';
};

/** Each pattern is tried in order against the path; the first match wins. Unknown paths go home. */
const ROUTES: { pattern: RegExp; route: (m: RegExpMatchArray) => Route }[] = [
  { pattern: /^\/deck\/([^/]+)/, route: (m) => ({ page: 'deck', id: m[1] }) },
  { pattern: /^\/collection(?:\/(\w+))?/, route: (m) => ({ page: 'collection', tab: collectionTab(m[1]) }) },
  { pattern: /^\/help/, route: () => ({ page: 'help' }) },
  { pattern: /^\/settings/, route: () => ({ page: 'settings' }) },
  { pattern: /^\/life/, route: () => ({ page: 'life' }) },
  // Throws on purpose, to check the crash screen (see ErrorBoundary.tsx).
  { pattern: /^\/crash-test/, route: () => ({ page: 'crash-test' }) },
];

/** The route for a path such as "/collection/watch" (the part of the URL after "#"). */
export function parseRoute(path: string): Route {
  for (const { pattern, route } of ROUTES) {
    const m = path.match(pattern);
    if (m) return route(m);
  }
  return { page: 'home' };
}

const currentPath = () => window.location.hash.slice(1) || '/';

/** The current path (after "#"), updated on every navigation. */
export function usePath(): string {
  const [path, setPath] = useState(currentPath);
  useEffect(() => {
    const on = () => setPath(currentPath());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return path;
}

export function navigate(path: string) {
  window.location.hash = path;
}
