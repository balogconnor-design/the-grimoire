import { HoverArtLayer } from './components/HoverArt';
import { useEffect, useMemo } from 'react';
import { SettingsPage } from './pages/SettingsPage';
import { LifePage } from './pages/LifePage';
import { InboxBell } from './components/Inbox';
import { Library } from './pages/Library';
import { DeckPage } from './pages/DeckPage';
import { CollectionPage } from './pages/CollectionPage';
import { HelpPage } from './pages/HelpPage';
import { navigate, parseRoute, usePath } from './lib/router';
import { UpdatePrompt } from './components/UpdatePrompt';
import { DataSafety } from './components/DataSafety';
import { CrashTest, ErrorBoundary } from './components/ErrorBoundary';
import { isNativeApp, isPortable } from './lib/device';
import logoUrl from './assets/grimoire-logo.png';
import { HelpIcon, SettingsIcon } from './components/icons';

export function App() {
  const path = usePath();
  const route = useMemo(() => parseRoute(path), [path]);
  const section = route.page;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={() => navigate('/')}>
          <img className="brand-logo" src={logoUrl} alt="" width={36} height={36} />
          <span className="brand-name">The Grimoire</span>
        </button>
        <nav className="main-nav" aria-label="Main">
          <button className={`nav-link ${section === 'home' || section === 'deck' ? 'on' : ''}`} onClick={() => navigate('/')}><span className="nav-long">Search &amp; </span>Decks</button>
          <button className={`nav-link ${section === 'collection' ? 'on' : ''}`} onClick={() => navigate('/collection')}>Collection</button>
          <button className={`nav-link ${section === 'life' ? 'on' : ''}`} onClick={() => navigate('/life')}>Life</button>
        </nav>
        <span className="muted small topbar-tag">card data from Scryfall</span>
        <InboxBell />
        <button className={`icon-btn help-btn ${section === 'help' ? 'on' : ''}`} onClick={() => navigate('/help')} title="Help & about" aria-label="Help and about"><HelpIcon /></button>
        <button className={`icon-btn theme-btn ${section === 'settings' ? 'on' : ''}`} onClick={() => navigate('/settings')} title="Settings" aria-label="Settings"><SettingsIcon /></button>
      </header>
      <DataSafety />
      <HoverArtLayer />
      <main>
        {/* Keyed by path: a crash shows the Reload screen here, and moving to another page clears it. */}
        <ErrorBoundary key={path}>
          {route.page === 'deck' ? <DeckPage key={route.id} id={route.id} />
            : route.page === 'collection' ? <CollectionPage tab={route.tab} />
              : route.page === 'help' ? <HelpPage />
              : route.page === 'settings' ? <SettingsPage />
              : route.page === 'life' ? <LifePage />
                : route.page === 'crash-test' ? <CrashTest />
                  : <Library />}
        </ErrorBoundary>
      </main>
      {/* The portable launcher already works offline, so it skips the service worker (which would
          otherwise keep serving the old app after the portable app folder is replaced). */}
      {/* The Android app updates through new APKs (see lib/updates.ts), so it skips the service worker too. */}
      {!isPortable() && !isNativeApp() && <UpdatePrompt />}
      {section === 'home' && (
      <footer className="app-footer muted small">
        <p className="footer-data">Your decks and collection are saved only in this browser on this device. Use <strong>Collection → Export &amp; backup</strong> to keep a copy or move them elsewhere. <button className="link-btn" onClick={() => navigate('/help')}>Help &amp; about</button></p>
        The Grimoire is unofficial fan content. It is not affiliated with, endorsed by, or sponsored by Wizards of the Coast. Magic: The Gathering, card names, text, symbols and artwork are the property of Wizards of the Coast LLC and the artists. Card images and data are provided by Scryfall.
      </footer>
      )}
    </div>
  );
}
