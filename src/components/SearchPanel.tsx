import { isNetworkError } from '../lib/scryfall';
import { useEffect, useRef, useMemo, useState, type FormEvent } from 'react';
import { onCardSearchRequest } from '../lib/searchBus';
import type { Board, Card, Deck } from '../types';
import { SORT_ORDERS, type SortOrder } from '../lib/scryfall';
import { buildAdvanced, countAdvanced, EMPTY_ADV, type Adv } from '../lib/advanced';
import { AdvancedSearch } from './AdvancedSearch';
import { TagBrowser } from './TagBrowser';
import { getFormat } from '../lib/formats';
import { deckIdentity } from '../lib/rules';
import { addCard, armCommanderPick, disarmCommanderPick } from '../lib/actions';
import { appendResults, hybridMore, hybridSearch } from '../lib/search';
import { useSubjects } from '../lib/hooks';
import { CardModal } from './CardModal';
import { CardResult } from './CardResult';
import { CardResultRow, readResultView, ResultViewSwitch, type ResultView } from './CardResultRow';
import { TagModal } from './TagModal';
import { AddToCollectionModal } from './CollectionModals';
import { SavedSearches } from './SavedSearches';
import { SCOPE_META, type TagScope } from './TagEditor';
import { ColorPips } from './Mana';
import { useToast } from './Toast';
import { ExternalIcon, AdvancedIcon, TagIcon, StarIcon } from './icons';

/** Quick searches for the most played cards (Scryfall's EDHREC order) within the deck's colours and format. */
const POPULAR = {
  staples: { label: 'Popular staples', query: '-t:land', title: 'Most played nonland cards in your colours (by EDHREC popularity)' },
  lands: { label: 'Popular lands', query: 't:land -t:basic', title: 'Most played nonbasic lands in your colours (by EDHREC popularity)' },
} as const;

const BOARD_NAME: Record<Board, { full: string; short: string }> = {
  main: { full: 'main deck', short: 'in deck' },
  side: { full: 'sideboard', short: 'in side' },
  maybe: { full: 'maybeboard', short: 'in maybe' },
};

/** Card search on the deck page. The + button and drag and drop add to the board shown in the deck list. */
export type SearchMode = 'expanded' | 'collapsed' | 'hidden';

export function SearchPanel({ deck, board = 'main', mode = 'expanded', onMode, findCommanderRequest, onFindCommanderDone }: {
  deck: Deck; board?: Board;
  /** Set by the page when the empty commander banner is clicked: run "Find a commander", then call onFindCommanderDone. */
  findCommanderRequest?: boolean;
  onFindCommanderDone?: () => void;
  /** Collapsed keeps just the search bar and the first row of buttons; searching expands it again. */
  mode?: Exclude<SearchMode, 'hidden'>;
  onMode?: (m: SearchMode) => void;
}) {
  const collapsed = mode === 'collapsed';
  const expand = () => { if (collapsed) onMode?.('expanded'); };
  const fmt = getFormat(deck.format);
  const identity = deckIdentity(deck);
  const toast = useToast();

  const [query, setQuery] = useState('');
  const [adv, setAdv] = useState<Adv>(EMPTY_ADV);
  const [showAdv, setShowAdv] = useState(false);
  const [showTags, setShowTags] = useState(false);
  const [favOnly, setFavOnly] = useState(false);
  const [useIdentity, setUseIdentity] = useState(true);
  const [useLegal, setUseLegal] = useState(true);
  const [order, setOrder] = useState<SortOrder>('edhrec');
  const [results, setResults] = useState<Card[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [next, setNext] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Card | null>(null);
  const [tagging, setTagging] = useState<Card | null>(null);
  const [collecting, setCollecting] = useState<Card | null>(null);
  const [local, setLocal] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [view, setView] = useState<ResultView>(readResultView);
  const subjects = useSubjects();
  const subjectFor = (c: Card) => subjects(c, { deckId: deck.id });

  const constraintsFor = (withIdentity: boolean, legal: boolean) => {
    const c: string[] = [];
    if (withIdentity && identity) c.push(identity.length ? `id<=${identity.join('').toLowerCase()}` : 'id:c');
    if (legal && fmt.searchKey) c.push(`f:${fmt.searchKey}`);
    return c.join(' ');
  };
  const constraints = constraintsFor(useIdentity, useLegal);

  const userQuery = [query.trim(), buildAdvanced(adv)].filter(Boolean).join(' ');
  const fullQuery = [userQuery, favOnly ? 'is:fav' : '', constraints].filter(Boolean).join(' ');

  const inDeck = useMemo(() => {
    const m = new Map<string, number>();
    deck.entries.forEach((e) => e.board === board && m.set(e.card.name, (m.get(e.card.name) ?? 0) + e.qty));
    return m;
  }, [deck.entries, board]);
  // Cards already in the deck (any board) are shown greyed out rather than hidden.
  const inAnyBoard = useMemo(() => new Set(deck.entries.map((e) => e.card.name)), [deck.entries]);

  /** The search on screen, so it can run again when the commander or the Identity / Legal filters change. */
  const lastRun = useRef<{ base: string; fav: boolean; sortBy: SortOrder; commanderSearch?: boolean } | null>(null);
  const run = async (base = userQuery, extra = constraints, fav = favOnly, sortBy: SortOrder = order) => {
    expand();
    const q = [base.trim(), fav ? 'is:fav' : ''].filter(Boolean).join(' ');
    if (!q && !extra.trim()) return;
    disarmCommanderPick(deck.id); // a new search ends a commander pick (findCommander arms it again)
    lastRun.current = { base, fav, sortBy };
    setShowTags(false);
    setLoading(true);
    setError('');
    try {
      const res = await hybridSearch(q, subjectFor, { order: sortBy, extra, dir: adv.dir, unique: adv.unique });
      setResults(res.cards);
      setTotal(res.total ?? null);
      setNext(res.next);
      setLocal(res.local);
      setWarnings(res.warnings);
    } catch (e) {
      setError(isNetworkError(e) ? 'Couldn’t reach Scryfall. Check your connection and try again.' : (e as Error).message);
      setResults([]);
      setTotal(null);
    } finally {
      setLoading(false);
    }
  };

  const loadMore = async () => {
    if (!next) return;
    setLoading(true);
    try {
      const res = await hybridMore(next, local, subjectFor);
      setResults((r) => appendResults(r, res.cards, adv.unique));
      setNext(res.next);
    } catch (e) {
      setError(isNetworkError(e) ? 'Couldn’t reach Scryfall. Check your connection and try again.' : (e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void run();
  };

  const findCommander = () => {
    setQuery('is:commander');
    void run('is:commander', constraintsFor(false, useLegal));
    if (lastRun.current) lastRun.current.commanderSearch = true;
    // The first card added from here on (+, drag and drop, the card window) becomes the commander.
    armCommanderPick(deck.id);
  };
  const findRef = useRef(findCommander);
  findRef.current = findCommander;
  useEffect(() => {
    if (!findCommanderRequest) return;
    findRef.current();
    onFindCommanderDone?.();
  }, [findCommanderRequest]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => disarmCommanderPick(deck.id), [deck.id]);

  /** Run the search on screen again with these filters (nothing happens before a first search). */
  const rerun = (withIdentity: boolean, legal: boolean) => {
    const last = lastRun.current;
    if (!last) return;
    void run(last.base, last.commanderSearch ? constraintsFor(false, legal) : constraintsFor(withIdentity, legal), last.fav, last.sortBy);
    if (last.commanderSearch && lastRun.current) { lastRun.current.commanderSearch = true; armCommanderPick(deck.id); }
  };
  const toggleIdentity = (on: boolean) => { setUseIdentity(on); rerun(on, useLegal); };
  const toggleLegal = (on: boolean) => { setUseLegal(on); rerun(useIdentity, on); };

  // A new commander (from ★, drag and drop or Set as Commander) applies its color identity straight away:
  // the Identity filter turns on and the search on screen runs again. After "Find a commander" the
  // commander list has done its job, so it is cleared instead.
  const identityKey = identity ? identity.join('') || 'C' : '';
  const prevIdentity = useRef(identityKey);
  const rerunRef = useRef(rerun);
  rerunRef.current = rerun;
  useEffect(() => {
    if (prevIdentity.current === identityKey) return;
    prevIdentity.current = identityKey;
    if (!identityKey) return;
    setUseIdentity(true);
    if (lastRun.current?.commanderSearch) {
      lastRun.current = null;
      setQuery('');
      setResults([]);
      setTotal(null);
      setNext(undefined);
      setWarnings([]);
      return;
    }
    rerunRef.current(true, useLegal);
  }, [identityKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const popular = (kind: keyof typeof POPULAR) => {
    const q = POPULAR[kind].query;
    setQuery(q);
    setOrder('edhrec');
    void run([q, buildAdvanced(adv)].filter(Boolean).join(' '), undefined, undefined, 'edhrec');
  };

  const apply = (q: string) => { setQuery(q); void run([q.trim(), buildAdvanced(adv)].filter(Boolean).join(' ')); };
  // 'Search' buttons in import results pre-fill this search.
  // Run exactly what was asked for: advanced filters could hide the card being looked for.
  const applyRaw = (q: string) => { setQuery(q); void run(q, undefined, false); };
  const applyRef = useRef(applyRaw);
  applyRef.current = applyRaw;
  useEffect(() => onCardSearchRequest((q) => applyRef.current(q)), []);
  const onTagClick = (scope: TagScope, t: string) => apply(`${SCOPE_META[scope].key}:${/\s/.test(t) ? `"${t}"` : t}`);

  const advCount = countAdvanced(adv);
  const target = BOARD_NAME[board];

  const quickAdd = (c: Card) => (
    <button className="quick-add" title={`Add 1 to ${target.full}`} aria-label={`Add ${c.name} to ${target.full}`} onClick={() => toast(addCard(deck.id, c, 1, board), 'success')}>+</button>
  );
  const renderRow = (c: Card) => {
    const n = inDeck.get(c.name);
    return (
      <CardResultRow
        key={c.id} card={c} subject={subjectFor(c)} view={view as 'list' | 'details'} draggable dim={inAnyBoard.has(c.name)}
        onOpen={() => setSelected(c)} onTag={() => setTagging(c)} onCollect={() => setCollecting(c)} onTagClick={onTagClick}
        badge={n ? <span className="in-deck-badge">{n} {target.short}</span> : null}
        addButton={quickAdd(c)}
      />
    );
  };
  const renderCard = (c: Card, subject = subjectFor(c)) => {
    const n = inDeck.get(c.name);
    return (
      <CardResult
        key={c.id} card={c} subject={subject} draggable dim={inAnyBoard.has(c.name)}
        onOpen={() => setSelected(c)} onTag={() => setTagging(c)} onCollect={() => setCollecting(c)} onTagClick={onTagClick}
        badge={n ? <span className="in-deck-badge">{n} {target.short}</span> : null}
        addButton={quickAdd(c)}
      />
    );
  };

  return (
    <section className={`panel search-panel ${collapsed ? 'collapsed' : ''}`}>
      {/* Pinned to the top of the panel while the results scroll. */}
      <div className="panel-controls">
      <div className="panel-head">
        <h2>Card Search</h2>
        <span className="panel-head-tools">
          <a className="muted small" href="https://scryfall.com/docs/syntax" target="_blank" rel="noreferrer">Syntax guide <ExternalIcon /></a>
          {onMode && !collapsed && (
            <button type="button" className="icon-btn sm search-mode-btn" onClick={() => onMode('collapsed')} title="Collapse Card Search to just the search bar" aria-label="Collapse Card Search"><Chevron dir="up" /></button>
          )}
          {onMode && collapsed && (
            <>
              <button type="button" className="icon-btn sm search-mode-btn" onClick={() => onMode('expanded')} title="Expand Card Search" aria-label="Expand Card Search"><Chevron dir="down" /></button>
              <button type="button" className="icon-btn sm search-mode-btn hide-search-btn" onClick={() => onMode('hidden')} title="Hide Card Search for more room" aria-label="Hide Card Search"><Chevron dir="left" /></button>
            </>
          )}
        </span>
      </div>

      <form onSubmit={onSubmit} className="search-form">
        <div className="search-row">
          <input
            className="input search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Search Scryfall… e.g. t:creature o:"draw a card" mv<=3'
            aria-label="Scryfall search query"
          />
          <button className="btn btn-primary" type="submit" disabled={loading}>Search</button>
        </div>

        <div className="search-options">
          {/* Collapsed shows only the first four: Advanced, Saved, Tags, Favorites (see .search-panel.collapsed). */}
          <button type="button" className={`chip ${showAdv ? 'chip-on' : ''}`} onClick={() => { expand(); setShowAdv((s) => !s); }} aria-expanded={showAdv}>
            <AdvancedIcon /> Advanced{advCount > 0 && <span className="adv-count">{advCount}</span>}
          </button>
          <SavedSearches query={query} onApply={apply} />
          <button type="button" className={`chip ${showTags ? 'chip-on' : ''}`} onClick={() => { expand(); setShowTags((v) => !v); }} aria-pressed={showTags}><TagIcon /> Tags</button>
          <button
            type="button" className={`chip ${favOnly ? 'chip-gold' : ''}`} aria-pressed={favOnly} title="Only favorite cards (owned or not)"
            onClick={() => { const on = !favOnly; setFavOnly(on); if (on || userQuery || results.length) void run(undefined, undefined, on); }}
          ><StarIcon /> Favorites</button>
          {fmt.hasCommander && identity && (
            <label className={`chip ${useIdentity ? 'chip-on' : ''}`}>
              <input type="checkbox" checked={useIdentity} onChange={(e) => toggleIdentity(e.target.checked)} />
              Identity <ColorPips colors={identity} size={13} />
            </label>
          )}
          {fmt.searchKey && (
            <label className={`chip ${useLegal ? 'chip-on' : ''}`}>
              <input type="checkbox" checked={useLegal} onChange={(e) => toggleLegal(e.target.checked)} />
              Legal in {fmt.name.replace(' (EDH)', '')}
            </label>
          )}
          <select className="input input-sm" value={order} onChange={(e) => setOrder(e.target.value as SortOrder)} aria-label="Sort by">
            {SORT_ORDERS.map((o) => <option key={o.value} value={o.value}>Sort: {o.label}</option>)}
          </select>
          {fmt.hasCommander && !identity && (
            <button type="button" className="chip chip-gold" onClick={findCommander}><StarIcon /> Find a commander</button>
          )}
          {fmt.hasCommander && (Object.keys(POPULAR) as (keyof typeof POPULAR)[]).map((k) => (
            <button key={k} type="button" className="chip chip-gold" title={POPULAR[k].title} onClick={() => popular(k)}><StarIcon /> {POPULAR[k].label}</button>
          ))}
          {board !== 'main' && <span className="add-target" title="The + button and drag and drop add to the board shown in the deck list">Adding to the {target.full}</span>}
        </div>
      </form>
      </div>

      {/* Advanced scrolls with the results (it can be taller than the panel); Enter in it still searches. */}
      {(showAdv || fullQuery) && (
        <form onSubmit={onSubmit} className="search-form search-form-extra">
          {showAdv && <AdvancedSearch value={adv} onChange={setAdv} />}
          {fullQuery && <div className="query-preview" title="Query sent to Scryfall"><code>{fullQuery}</code></div>}
        </form>
      )}

      <div className="search-body">
      {showTags ? (
        <TagBrowser subjectFor={(c) => subjects(c)} renderCard={(c) => renderCard(c, subjects(c))} onSearch={apply} />
      ) : (
        <>
          <div className="results-meta-row">
            <div className="results-meta">
{error ? (
                <span className="search-error">
                  <span className="error-text">{error}</span>
                  <button type="button" className="btn btn-sm" onClick={() => void run()}>Try again</button>
                </span>
              ) : (
                <>
                  {total != null ? <span>{total.toLocaleString()} card{total === 1 ? '' : 's'}</span> : results.length > 0 && <span>{results.length} matching so far</span>}
                  {local && <span className="muted"> · filtered by <code>{local}</code></span>}
                  {warnings.map((w) => <div key={w} className="warn-text">{w}</div>)}
                </>
              )}
            </div>
            {results.length > 0 && <ResultViewSwitch value={view} onChange={setView} />}
          </div>

          {view === 'grid'
            ? <div className="results-grid">{results.map((c) => renderCard(c))}</div>
            : <div className={`results-list ${view}`}>{results.map(renderRow)}</div>}

          {loading && <div className="loading">Searching Scryfall…</div>}
          {!loading && next && (
            <button className="btn btn-ghost load-more" onClick={loadMore}>Load more results</button>
          )}
          {!loading && total === 0 && !error && <div className="empty">No cards match that search.</div>}
          {!loading && total == null && !error && (
            <div className="empty search-hints">
              <p>Search the full Scryfall database, or your tagged cards with <code>#tag</code>. Try:</p>
              {['t:legendary t:creature', 'o:"draw a card" mv<=2', 't:instant o:counter', 'otag:ramp', 't:land o:"any color"'].map((ex) => (
                <button key={ex} className="chip" onClick={() => { setQuery(ex); void run(ex); }}>
                  <code>{ex}</code>
                </button>
              ))}
              <p className="muted small">Drag a card onto the deck list, or use its + button, to add it.</p>
            </div>
          )}
        </>
      )}

      </div>

      {selected && <CardModal card={selected} deckId={deck.id} onClose={() => setSelected(null)} siblings={results.map((c) => ({ card: c }))} />}
      {tagging && <TagModal card={tagging} context={{ kind: 'deck', deckId: deck.id }} onClose={() => setTagging(null)} />}
      {collecting && <AddToCollectionModal card={collecting} deckId={deck.id} onClose={() => setCollecting(null)} />}
    </section>
  );
}

/** A small chevron icon pointing the way the panel moves. */
export function Chevron({ dir }: { dir: 'up' | 'down' | 'left' | 'right' }) {
  const d = dir === 'up' ? 'M4 10l4-4 4 4' : dir === 'down' ? 'M4 6l4 4 4-4' : dir === 'left' ? 'M10 4l-4 4 4 4' : 'M6 4l4 4-4 4';
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
  );
}
