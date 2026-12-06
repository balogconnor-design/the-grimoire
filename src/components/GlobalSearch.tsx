import { isNetworkError } from '../lib/scryfall';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { onCardSearchRequest } from '../lib/searchBus';
import type { Card } from '../types';
import { SORT_ORDERS, type SortOrder } from '../lib/scryfall';
import { buildAdvanced, countAdvanced, EMPTY_ADV, type Adv } from '../lib/advanced';
import { AdvancedSearch } from './AdvancedSearch';
import { TagBrowser } from './TagBrowser';
import { appendResults, hybridMore, hybridSearch } from '../lib/search';
import { useSubjects } from '../lib/hooks';
import { CardResult } from './CardResult';
import { CardResultRow, readResultView, ResultViewSwitch, type ResultView } from './CardResultRow';
import { CardModal } from './CardModal';
import { TagModal } from './TagModal';
import { AddToCollectionModal } from './CollectionModals';
import { SavedSearches } from './SavedSearches';
import { SCOPE_META, type TagScope } from './TagEditor';
import { SearchIcon, AdvancedIcon, TagIcon, StarIcon } from './icons';

const quoteTag = (t: string) => (/\s/.test(t) ? `"${t}"` : t);

/** Deck- and collection-agnostic card search for the main page. */
export function GlobalSearch() {
  const subjectFor = useSubjects();
  const [query, setQuery] = useState('');
  const [adv, setAdv] = useState<Adv>(EMPTY_ADV);
  const [showAdv, setShowAdv] = useState(false);
  const [showTags, setShowTags] = useState(false);
  const [favOnly, setFavOnly] = useState(false);
  const [order, setOrder] = useState<SortOrder>('name');
  const [results, setResults] = useState<Card[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [next, setNext] = useState<string>();
  const [local, setLocal] = useState('');
  const [localOnly, setLocalOnly] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Card | null>(null);
  const [tagging, setTagging] = useState<Card | null>(null);
  const [collecting, setCollecting] = useState<Card | null>(null);
  const [view, setView] = useState<ResultView>(readResultView);

  const advQuery = buildAdvanced(adv);
  const fullQuery = [query.trim(), advQuery, favOnly ? 'is:fav' : ''].filter(Boolean).join(' ');
  const advCount = countAdvanced(adv);

  const run = async (base = [query.trim(), advQuery].join(' '), fav = favOnly) => {
    const q = [base.trim(), fav ? 'is:fav' : ''].filter(Boolean).join(' ');
    if (!q) return;
    setShowTags(false);
    setLoading(true);
    setError('');
    try {
      const r = await hybridSearch(q, (c) => subjectFor(c), { order, dir: adv.dir, unique: adv.unique });
      setResults(r.cards);
      setTotal(r.total);
      setNext(r.next);
      setLocal(r.local);
      setLocalOnly(r.localOnly);
      setWarnings(r.warnings);
    } catch (e) {
      setError(isNetworkError(e) ? 'Couldn’t reach Scryfall. Check your connection and try again.' : (e as Error).message);
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const more = async () => {
    if (!next) return;
    setLoading(true);
    try {
      const r = await hybridMore(next, local, (c) => subjectFor(c));
      setResults((xs) => appendResults(xs ?? [], r.cards, adv.unique));
      setNext(r.next);
    } catch (e) {
      setError(isNetworkError(e) ? 'Couldn’t reach Scryfall. Check your connection and try again.' : (e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = (e: FormEvent) => { e.preventDefault(); void run(); };
  const apply = (q: string) => { setQuery(q); void run([q.trim(), advQuery].filter(Boolean).join(' ')); };
  // 'Search' buttons in import results pre-fill this search.
  // Run exactly what was asked for: advanced filters could hide the card being looked for.
  const applyRaw = (q: string) => { setQuery(q); void run(q, false); };
  const applyRef = useRef(applyRaw);
  applyRef.current = applyRaw;
  useEffect(() => onCardSearchRequest((q) => applyRef.current(q)), []);
  const onTagClick = (scope: TagScope, t: string) => apply(`${SCOPE_META[scope].key}:${quoteTag(t)}`);
  const renderCard = (c: Card) => (
    <CardResult
      key={c.id} card={c} subject={subjectFor(c)} onOpen={() => setOpen(c)} onTag={() => setTagging(c)}
      onCollect={() => setCollecting(c)} onTagClick={onTagClick}
    />
  );
  const renderRow = (c: Card) => (
    <CardResultRow
      key={c.id} card={c} subject={subjectFor(c)} view={view as 'list' | 'details'} onOpen={() => setOpen(c)} onTag={() => setTagging(c)}
      onCollect={() => setCollecting(c)} onTagClick={onTagClick}
    />
  );
  const clear = () => { setQuery(''); setAdv(EMPTY_ADV); setFavOnly(false); setResults(null); setTotal(null); setNext(undefined); setError(''); setWarnings([]); };

  return (
    <section className="panel global-search">
      <form className="search-form" onSubmit={onSubmit}>
        <div className="search-row">
          <div className="search-wrap">
            <span className="search-icon" aria-hidden><SearchIcon /></span>
            <input
              className="input library-search" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder='Search every card… e.g. t:dragon usd<5, tag:ramp, is:owned status:sell' aria-label="Search all cards"
            />
          </div>
          <button className="btn btn-primary" type="submit" disabled={loading}>Search</button>
          {(results || advCount > 0 || favOnly) && <button type="button" className="btn btn-ghost" onClick={clear}>Clear</button>}
        </div>
        <div className="search-options">
          <button type="button" className={`chip ${showAdv ? 'chip-on' : ''}`} onClick={() => setShowAdv((v) => !v)} aria-expanded={showAdv}>
            <AdvancedIcon /> Advanced{advCount > 0 && <span className="adv-count">{advCount}</span>}
          </button>
          <SavedSearches query={query} onApply={apply} />
          <button type="button" className={`chip ${showTags ? 'chip-on' : ''}`} onClick={() => setShowTags((v) => !v)} aria-pressed={showTags}>
            <TagIcon /> Tags
          </button>
          <button
            type="button" className={`chip ${favOnly ? 'chip-gold' : ''}`} aria-pressed={favOnly} title="Only favorite cards (owned or not)"
            onClick={() => { const on = !favOnly; setFavOnly(on); if (on || [query.trim(), advQuery].join(' ').trim() || results) void run(undefined, on); }}
          ><StarIcon /> Favorites</button>
          <select className="input input-sm" value={order} onChange={(e) => setOrder(e.target.value as SortOrder)} aria-label="Sort by">
            {SORT_ORDERS.map((o) => <option key={o.value} value={o.value}>Sort: {o.label}</option>)}
          </select>
          <span className="muted small">
            Scryfall syntax plus your own data: <code>#tag</code> <code>is:owned</code> <code>is:fav</code> <code>status:sell</code> <code>deck:</code>
          </span>
        </div>
        {showAdv && <AdvancedSearch value={adv} onChange={setAdv} />}
        {(advQuery || favOnly) && <div className="query-preview" title="Query being searched"><code>{fullQuery}</code></div>}
      </form>

      {showTags ? (
        <TagBrowser subjectFor={(c) => subjectFor(c)} renderCard={renderCard} onSearch={apply} />
      ) : (<>
      {(error || warnings.length > 0 || results) && (
        <div className="results-meta-row">
        <div className="results-meta">
{error ? (
            <span className="search-error">
              <span className="error-text">{error}</span>
              <button type="button" className="btn btn-sm" onClick={() => void run()}>Try again</button>
            </span>
          ) : (
            <>
              {results && <span>{localOnly ? `${results.length} of your cards` : total != null ? `${total.toLocaleString()} card${total === 1 ? '' : 's'}` : `${results.length} matching so far`}</span>}
              {localOnly && <span className="muted"> · searched your collection, decks and tagged cards (no Scryfall terms)</span>}
              {local && !localOnly && <span className="muted"> · filtered by <code>{local}</code></span>}
              {warnings.map((w) => <div key={w} className="warn-text">{w}</div>)}
            </>
          )}
        </div>
        {results && results.length > 0 && <ResultViewSwitch value={view} onChange={setView} />}
        </div>
      )}

      {results && results.length > 0 && (view === 'grid'
        ? <div className="results-grid">{results.map(renderCard)}</div>
        : <div className={`results-list ${view}`}>{results.map(renderRow)}</div>)}
      {loading && <div className="loading">Searching…</div>}
      {!loading && next && <button className="btn btn-ghost load-more" onClick={more}>Load more results</button>}
      {!loading && results?.length === 0 && !error && (
        <div className="empty">{favOnly && localOnly ? <>No favorite cards yet. Use <StarIcon on={false} /> on any card to add it.</> : 'No cards match that search.'}</div>
      )}
      </>)}

      {open && <CardModal card={open} onClose={() => setOpen(null)} siblings={(results ?? []).map((c) => ({ card: c }))} />}
      {tagging && <TagModal card={tagging} context={{ kind: 'search' }} onClose={() => setTagging(null)} />}
      {collecting && <AddToCollectionModal card={collecting} onClose={() => setCollecting(null)} />}
    </section>
  );
}
