import { ViewPanel } from '../components/ViewPanel';
import { hostViewPanel, useViewPanel } from '../lib/viewPanel';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

/** Whether a CSS media query matches, kept up to date as the window resizes. */
function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const m = window.matchMedia?.(query);
      m?.addEventListener('change', onChange);
      return () => m?.removeEventListener('change', onChange);
    },
    () => !!window.matchMedia?.(query).matches,
    () => false,
  );
}
import { useWheelHandoff } from '../lib/wheelHandoff';
import type { Board, DeckFilter } from '../types';
import { useDeck, updateDeck, deleteDeck } from '../lib/store';
import { FORMATS, getFormat } from '../lib/formats';
import { boardCount, boardPrice, commanderEntry, formatUSD, validateDeck } from '../lib/rules';
import { refreshPrices, setDeckTags, toggleDeckFavorite } from '../lib/actions';
import { useAllDeckTags, usePriceSkips } from '../lib/hooks';
import { FavStar, TagEditor } from '../components/TagEditor';
import { SearchPanel, type SearchMode } from '../components/SearchPanel';
import { DeckList } from '../components/DeckList';
import { DeckDetails, type MetricsMode } from '../components/DeckDetails';
import { ImportExportModal } from '../components/ImportExportModal';
import { ColorPips } from '../components/Mana';
import { navigate } from '../lib/router';
import { clearPendingImport, onCardSearchRequest, peekPendingImport, requestCardSearch } from '../lib/searchBus';
import { Modal } from '../components/Modal';
import { ImportResultView } from '../components/ImportResult';
import { CompareModal, DeckHistoryModal } from '../components/DeckHistory';
import { DeckToCollectionModal } from '../components/AddCardsModal';
import { DeckNotesModal } from '../components/DeckNotes';
import { BackIcon, TrashIcon, CompareIcon, UploadIcon, CollectionIcon, EditIcon, UndoIcon, DownloadIcon, CheckIcon } from '../components/icons';
import { MenuButton } from '../components/MenuButton';
import { isFoldTier, useLayoutTier } from '../lib/screen';

const DAY = 24 * 60 * 60 * 1000;
type MobileTab = 'search' | 'deck' | 'details';

export function DeckPage({ id }: { id: string }) {
  const deck = useDeck(id);
  const [filter, setFilter] = useState<DeckFilter>({});
  // The board shown in the deck list; search adds (+ and drag and drop) go to it.
  const [board, setBoard] = useState<Board>('main');
  const [ie, setIe] = useState<'import' | 'export' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [history, setHistory] = useState(false);
  const [notes, setNotes] = useState(false);
  const [toCollection, setToCollection] = useState(false);
  // Compare window: open with an optional starting B side ('snap:<id>' / 'deck:<id>').
  const [compare, setCompare] = useState<{ initial?: string } | null>(null);
  const [mobileTab, setMobileTab] = useState<MobileTab>('deck');
  // Near-square screens (Galaxy Z Fold inner display, src/lib/screen.ts): a one-row header with deck
  // tags behind a button; sideways, Card Search stays on the left and Deck / Metrics share the right column.
  const tier = useLayoutTier();
  const fold = isFoldTier(tier);
  const foldWide = tier === 'fold-landscape';
  const [tagsOpen, setTagsOpen] = useState(false);
  // Sideways, Card Search is always on screen: a request to show it leaves the right column on the deck.
  const shownTab: MobileTab = foldWide && mobileTab === 'search' ? 'deck' : mobileTab;
  // Card Search can be hidden to give the deck list and Metrics more room (remembered in this browser).
  const [searchMode, setSearchModeState] = useState<SearchMode>(() => {
    try {
      const m = localStorage.getItem('grimoire.searchMode');
      if (m === 'expanded' || m === 'collapsed' || m === 'hidden') return m;
      return localStorage.getItem('grimoire.searchHidden') === '1' ? 'hidden' : 'expanded';
    } catch { return 'expanded'; }
  });
  const setSearchMode = (m: SearchMode) => {
    setSearchModeState(m);
    try { localStorage.setItem('grimoire.searchMode', m); localStorage.removeItem('grimoire.searchHidden'); } catch { /* session only */ }
  };
  const searchHidden = searchMode === 'hidden';
  // Metrics folds the same way: collapsed to a summary line, or hidden behind a slim rail.
  const [metricsMode, setMetricsModeState] = useState<MetricsMode>(() => {
    try {
      const m = localStorage.getItem('grimoire.metricsMode');
      return m === 'collapsed' || m === 'hidden' ? m : 'expanded';
    } catch { return 'expanded'; }
  });
  const setMetricsMode = (m: MetricsMode) => {
    setMetricsModeState(m);
    try { localStorage.setItem('grimoire.metricsMode', m); } catch { /* session only */ }
  };
  // Deck focus: Card Search and Metrics both hidden to their rails. Leaving it puts back what was open before.
  const focusOn = searchMode === 'hidden' && metricsMode === 'hidden';
  const beforeFocus = useRef<{ search: SearchMode; metrics: MetricsMode } | null>(null);
  const toggleFocus = () => {
    if (focusOn) {
      const was = beforeFocus.current;
      beforeFocus.current = null;
      setSearchMode(was && was.search !== 'hidden' ? was.search : 'expanded');
      setMetricsMode(was && was.metrics !== 'hidden' ? was.metrics : 'expanded');
    } else {
      beforeFocus.current = { search: searchMode, metrics: metricsMode };
      setSearchMode('hidden');
      setMetricsMode('hidden');
    }
  };
  // Click on the empty commander banner: show Card Search (expanded, or the Search tab on phones) and run "Find a commander".
  const [findCommander, setFindCommander] = useState(false);
  const requestFindCommander = () => {
    if (searchMode !== 'expanded') setSearchMode('expanded');
    setMobileTab('search');
    setFindCommander(true);
  };
  const view = useViewPanel();
  // Which column the view panel sits in: under Card Search (left) or under Metrics (right). Only the
  // panel's own ⇥ / ⇤ button moves it. Wide screens only; narrower ones keep it on the left.
  const wide = useMediaQuery('(min-width: 1401px)');
  const [viewSide, setViewSideState] = useState<'left' | 'right'>(() => {
    try { return localStorage.getItem('grimoire.viewSide') === 'right' ? 'right' : 'left'; } catch { return 'left'; }
  });
  const switchViewSide = () => {
    const next = viewSide === 'left' ? 'right' : 'left';
    setViewSideState(next);
    try { localStorage.setItem('grimoire.viewSide', next); } catch { /* session only */ }
  };
  const viewRight = wide && viewSide === 'right';
  const viewShown = view.items.length > 0 && view.mode !== 'hidden';
  // The view panel takes room in its column only while it has cards and isn't hidden.
  const hasView = viewShown && !viewRight;
  const hasViewRight = viewShown && viewRight;
  const viewPanel = deck && <ViewPanel deck={deck} board={board} side={viewRight ? 'right' : 'left'} onSwitchSide={wide ? switchViewSide : undefined} />;
  useEffect(() => hostViewPanel(), []);
  // Firefox: wheel over Card Search moves the page once Card Search can't scroll further (mid-size screens).
  const searchColRef = useRef<HTMLDivElement>(null);
  useWheelHandoff(searchColRef, !!deck);
  const validation = useMemo(() => (deck ? validateDeck(deck) : null), [deck]);
  const allDeckTags = useAllDeckTags();
  const priceSkips = usePriceSkips(deck);
  // Result of a main-menu import that created this deck (only shown when cards were missing).
  const [imported, setImported] = useState(() => peekPendingImport(id));
  const closeImported = () => { clearPendingImport(id); setImported(undefined); };
  // A 'Search' request (from an import result) should show the search column on phones.
  useEffect(() => onCardSearchRequest(() => setMobileTab('search')), []);

  // Refresh stale prices once when the deck is opened.
  useEffect(() => {
    if (deck && deck.entries.length && (!deck.pricesUpdatedAt || Date.now() - deck.pricesUpdatedAt > DAY)) {
      refreshPrices(deck.id).catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!deck || !validation) {
    return (
      <div className="page-center">
        <p>Deck not found.</p>
        <button className="btn" onClick={() => navigate('/')}>Back to library</button>
      </div>
    );
  }

  const fmt = getFormat(deck.format);
  const count = boardCount(deck, 'main');
  const cmd = commanderEntry(deck);
  const setFilterAndShow = (f: DeckFilter) => {
    setFilter(f);
    if (f.cmc != null || f.type || f.color) setMobileTab('deck');
  };

  // Fold, sideways: Deck and Metrics share the right column, switched by these tabs.
  const foldTabs = foldWide && (
    <nav className="fold-tabs" role="tablist" aria-label="Deck or Metrics">
      {(['deck', 'details'] as MobileTab[]).map((t) => (
        <button key={t} role="tab" aria-selected={shownTab === t} className={`tab ${shownTab === t ? 'active' : ''}`} onClick={() => setMobileTab(t)}>
          {t === 'deck' ? `Deck (${count})` : <>Metrics <span className={`legal-dot ${validation.legal ? 'ok' : 'bad'}`} aria-hidden /></>}
        </button>
      ))}
    </nav>
  );

  return (
    <div className={`deck-page${fold ? ' fold' : ''}`}>
      <header className="deck-header">
        <button className="btn btn-ghost deck-back" onClick={() => navigate('/')} aria-label="Library"><BackIcon /> <span className="deck-back-label">Library</span></button>
        <FavStar on={!!deck.favorite} onToggle={() => toggleDeckFavorite(deck.id)} size="md" label="favorite deck" />
        <input
          className="deck-name-input" value={deck.name} aria-label="Deck name"
          onChange={(e) => updateDeck(deck.id, (d) => { d.name = e.target.value; })}
        />
        {cmd && <ColorPips colors={cmd.card.color_identity} size={18} />}
        <select
          className="input input-sm" value={deck.format} aria-label="Format"
          onChange={(e) => updateDeck(deck.id, (d) => { d.format = e.target.value; })}
        >
          {(['Commander', 'Constructed', 'Digital', 'Other'] as const).map((g) => (
            <optgroup key={g} label={g}>
              {FORMATS.filter((f) => f.group === g).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </optgroup>
          ))}
        </select>
        {!fold && <div className="status-toggle" role="radiogroup" aria-label="Deck status">
          {(['in-progress', 'finished'] as const).map((s) => (
            <button
              key={s} role="radio" aria-checked={deck.status === s}
              className={`seg ${deck.status === s ? 'on' : ''}`}
              onClick={() => updateDeck(deck.id, (d) => { d.status = s; })}
            >
              {s === 'in-progress' ? 'In progress' : 'Finished'}
            </button>
          ))}
        </div>}
        <div className="header-stats">
          <span className={`header-count ${fmt.exact && count === fmt.deckSize ? 'done' : ''} ${fmt.exact && count > fmt.deckSize ? 'over' : ''}`}>
            {count}/{fmt.deckSize}
          </span>
          <span className="header-price" title={priceSkips.size ? 'Leaves out cards you own that are marked “don’t count”' : undefined}>{formatUSD(boardPrice(deck, 'main', priceSkips))}</span>
          <span className={`legal-dot ${validation.legal ? 'ok' : 'bad'}`} title={validation.legal ? 'Deck is legal' : 'Deck has issues — see Metrics'} />
        </div>
        <div className="header-actions">
          {fold && (
            <button className={`btn btn-sm deck-tags-btn ${tagsOpen ? 'on' : ''}`} onClick={() => setTagsOpen((o) => !o)} aria-expanded={tagsOpen} title="Deck tags">
              Tags{deck.tags?.length ? ` (${deck.tags.length})` : ''}
            </button>
          )}
          {!fold && <>
            <button className={`btn btn-sm notes-btn ${deck.notes ? 'has-notes' : ''}`} onClick={() => setNotes(true)} title={deck.notes ? 'Your notes for this deck' : 'Write notes for this deck'}>Notes</button>
            <button className="btn btn-sm" onClick={() => setHistory(true)} title="Changelog and snapshots">History</button>
            <button className="btn btn-sm" onClick={() => setIe('export')}>Export</button>
          </>}
          {confirmDelete ? (
            <span className="header-confirm" role="group" aria-label="Confirm delete">
              <span className="small">Delete this deck?</span>
              <button className="btn btn-sm btn-danger" onClick={async () => { await deleteDeck(deck.id); navigate('/'); }}>Delete</button>
              <button className="btn btn-sm btn-ghost" onClick={() => setConfirmDelete(false)}>Keep</button>
            </span>
          ) : (
            <MenuButton label="More deck actions" items={[
              // Fold layout: Notes, History and Export move in here to keep the header to one row.
              ...(fold ? [
                { label: deck.notes ? 'Notes ●' : 'Notes', icon: <EditIcon />, title: deck.notes ? 'Your notes for this deck' : 'Write notes for this deck', onSelect: () => setNotes(true) },
                { label: 'History', icon: <UndoIcon />, title: 'Changelog and snapshots', onSelect: () => setHistory(true) },
                { label: 'Export', icon: <DownloadIcon />, title: 'Export this deck', onSelect: () => setIe('export') },
                deck.status === 'finished'
                  ? { label: 'Mark in progress', icon: <EditIcon />, title: 'This deck is marked finished', onSelect: () => updateDeck(deck.id, (d) => { d.status = 'in-progress'; }) }
                  : { label: 'Mark finished', icon: <CheckIcon />, title: 'This deck is in progress', onSelect: () => updateDeck(deck.id, (d) => { d.status = 'finished'; }) },
              ] : []),
              { label: 'Compare', separated: fold, icon: <CompareIcon />, title: 'Compare with a snapshot or another deck', onSelect: () => setCompare({}) },
              { label: 'Import', icon: <UploadIcon />, title: 'Add cards from a pasted list or file', onSelect: () => setIe('import') },
              { label: 'Add to collection', icon: <CollectionIcon />, title: "Add this deck's cards to your collection", onSelect: () => setToCollection(true) },
              { label: 'Delete deck…', icon: <TrashIcon />, danger: true, separated: true, onSelect: () => setConfirmDelete(true) },
            ]} />
          )}
        </div>
      </header>
      {(!fold || tagsOpen) && <div className="deck-tags-row">
        <span className="label">▣ Deck tags</span>
        <TagEditor
          scope="deck" tags={deck.tags ?? []} onChange={(t) => setDeckTags(deck.id, t)} placeholder="Add deck tag… (cedh, budget, tribal)"
          suggestions={[{ label: 'Your deck tags', tags: allDeckTags }]}
        />
      </div>}

      <nav className="mobile-tabs">
        {(['search', 'deck', 'details'] as MobileTab[]).map((t) => (
          <button key={t} className={`tab ${mobileTab === t ? 'active' : ''}`} onClick={() => setMobileTab(t)}>
            {t === 'search' ? 'Search' : t === 'deck' ? `Deck (${count})` : 'Metrics'}
          </button>
        ))}
      </nav>

      <div className={`deck-workspace show-${shownTab} search-${searchMode} metrics-${metricsMode} ${hasView ? 'has-view' : ''} ${viewRight ? 'view-right' : ''} ${hasViewRight ? 'has-view-right' : ''} view-${view.mode}`}>
        <div className="col col-search" ref={searchColRef}>
          {searchHidden ? (
            <button type="button" className="search-rail" onClick={() => setSearchMode('collapsed')} title="Show Card Search" aria-label="Show Card Search">
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 4l4 4-4 4" /></svg><span className="search-rail-label">Card Search</span>
            </button>
          ) : <SearchPanel deck={deck} board={board} mode={searchMode} onMode={setSearchMode}
            findCommanderRequest={findCommander} onFindCommanderDone={() => setFindCommander(false)} />}
          {!viewRight && viewPanel}
        </div>
        <div className="col col-deck">{foldTabs}<DeckList deck={deck} validation={validation} filter={filter} setFilter={setFilter} board={board} setBoard={setBoard} onFindCommander={requestFindCommander}
          focus={{ on: focusOn, toggle: toggleFocus }} /></div>
        <div className="col col-details">
          {foldTabs}
          {foldWide ? <DeckDetails deck={deck} validation={validation} filter={filter} setFilter={setFilterAndShow} /> : metricsMode === 'hidden' ? (
            <button type="button" className="search-rail metrics-rail" onClick={() => setMetricsMode('collapsed')} title="Show Metrics" aria-label="Show Metrics">
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 4l-4 4 4 4" /></svg><span className="search-rail-label">Metrics</span>
              <span className={`legal-dot ${validation.legal ? 'ok' : 'bad'}`} title={validation.legal ? 'Legal' : 'Not legal yet'} />
            </button>
          ) : <DeckDetails deck={deck} validation={validation} filter={filter} setFilter={setFilterAndShow} mode={metricsMode} onMode={setMetricsMode} />}
          {viewRight && viewPanel}
        </div>
      </div>

      {notes && <DeckNotesModal deck={deck} onClose={() => setNotes(false)} />}
      {history && <DeckHistoryModal deck={deck} onClose={() => setHistory(false)} onCompare={(snapId) => { setHistory(false); setCompare({ initial: `snap:${snapId}` }); }} />}
      {compare && <CompareModal deck={deck} initial={compare.initial} onClose={() => setCompare(null)} />}
      {toCollection && <DeckToCollectionModal deck={deck} onClose={() => setToCollection(false)} />}
      {ie && <ImportExportModal deck={deck} initialTab={ie} onClose={() => setIe(null)} />}
      {imported && imported.missing.length > 0 && (
        <Modal onClose={closeImported} title="Import result">
          <ImportResultView result={imported} onSearch={(name) => { closeImported(); requestCardSearch(name); }} />
          <div className="ie-actions"><button className="btn btn-primary" onClick={closeImported}>Done</button></div>
        </Modal>
      )}
    </div>
  );
}
