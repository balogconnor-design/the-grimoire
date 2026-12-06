import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ToastProvider } from './components/Toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import { getSettings, loadAll, onSettingsChange } from './lib/store';
import { applyTheme } from './lib/themes';
import { loadSymbology } from './lib/scryfall';
import { autoRefreshCollection, backfillLedger } from './lib/collection';
import { startAlertChecks } from './lib/alerts';
import { startUpdateChecks } from './lib/updates';
import { listenForNotificationTaps } from './lib/systemNotify';
import { watchScryfallTagSettings } from './lib/scryfallTags';
import { watchScreen } from './lib/screen';
import './styles.css';

// Load every store, then refresh collection + deck prices (at most once a day) to build price history.
void loadAll().then(async () => {
  await backfillLedger();
  await autoRefreshCollection();
  // Watchlist alerts: on launch, then hourly while open (each check skips itself if one ran in the last 12 hours).
  startAlertChecks();
  // Android app only: is there a newer release on GitHub?
  startUpdateChecks();
});
// Android app: tapping an alert in the notification shade opens the inbox.
listenForNotificationTaps();
// Scryfall tags (opt-in): the bundled data loads the first time they are turned on.
watchScryfallTagSettings();
// Layout tier for near-square screens (Galaxy Z Fold inner display): <html data-layout>, before the first render.
watchScreen();
// Theme: public/theme-boot.js applied the last one before load; follow the saved setting from here on.
onSettingsChange(() => applyTheme(getSettings().theme));
// Symbols used to be cached for a year without re-checking; drop that cache so a bad copy can't stick.
if (typeof caches !== 'undefined') void caches.delete('scryfall-symbols').catch(() => undefined);
void loadSymbology();

// Branch preview builds only (see vite.config.ts): an on-page console, opened from the gear button.
if (__PREVIEW_CONSOLE__) void import('eruda').then(({ default: eruda }) => eruda.init());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Last resort for crashes outside a page (header, banners); pages have their own in App.tsx. */}
    <ErrorBoundary>
      <ToastProvider>
        <App />
      </ToastProvider>
    </ErrorBoundary>
  </StrictMode>,
);
