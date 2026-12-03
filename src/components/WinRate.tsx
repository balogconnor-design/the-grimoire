import { useState, type FormEvent, type ReactNode } from 'react';
import type { Deck, GameMethod, GameOutcome, GameResult } from '../types';
import {
  byOpponent, byPodSize, DETAIL_PROMPT, isMethodFor, methodBreakdown, methodLabel, METHODS, OUTCOME_LABEL, OUTCOME_SHORT, pctText, record,
  recordText, recordTitle, useDeckResults, winTurns, type Record3, type ResultDraft,
} from '../lib/results';
import { gameResultsT, useDecks } from '../lib/store';
import { Collapsible } from './Collapsible';
import { Modal } from './Modal';

/** What the form produces; the caller adds id, source and timestamps. */
export type ResultValues = Pick<GameResult, 'deckId' | 'outcome' | 'method' | 'detail' | 'turn' | 'players' | 'opponents' | 'notes' | 'playedAt'>;

const OUTCOME_BUTTON: Record<GameOutcome, string> = { win: 'Won', loss: 'Lost', draw: 'Draw' };

const toDateInput = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** Noon local time on that day, so the date never shifts across time zones. */
const fromDateInput = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d, 12).getTime() : NaN;
};
const numOrUndef = (s: string) => {
  const n = Math.round(Number(s));
  return s.trim() && Number.isFinite(n) && n >= 1 ? n : undefined;
};

/**
 * The result form: won / lost / draw, how, the turn, the pod, who you faced and notes. Used after a
 * life tracker game and for results entered by hand on the deck page.
 */
export function ResultForm({ initial, playedAt, notes: initialNotes, chooseDeck, showDate, top, saveLabel = 'Save result', onSave, onCancel, onDelete, onSkip }: {
  initial: ResultDraft;
  playedAt?: number;
  notes?: string;
  /** Show a deck picker (the life tracker); otherwise the deck is fixed by `initial.deckId`. */
  chooseDeck?: boolean;
  /** Show a date field (results entered by hand). */
  showDate?: boolean;
  /** Extra fields above the form (the life tracker's "Who are you?"). */
  top?: ReactNode;
  saveLabel?: string;
  onSave: (v: ResultValues) => void;
  onCancel: () => void;
  onDelete?: () => void;
  /** Leave without recording (the life tracker, before a rematch or new game). */
  onSkip?: () => void;
}) {
  const { decks } = useDecks();
  const [deckId, setDeckId] = useState(initial.deckId ?? '');
  const [outcome, setOutcome] = useState<GameOutcome | undefined>(initial.outcome);
  const [method, setMethod] = useState<GameMethod | ''>(initial.method ?? '');
  const [detail, setDetail] = useState(initial.detail ?? '');
  const [turn, setTurn] = useState(initial.turn ? String(initial.turn) : '');
  const [players, setPlayers] = useState(initial.players ? String(initial.players) : '');
  const [opponents, setOpponents] = useState(initial.opponents.join(', '));
  const [notes, setNotes] = useState(initialNotes ?? '');
  const [date, setDate] = useState(toDateInput(playedAt ?? Date.now()));
  const [confirmDelete, setConfirmDelete] = useState(false);

  const pickOutcome = (o: GameOutcome) => {
    setOutcome(o);
    if (method && !isMethodFor(o, method)) { setMethod(''); setDetail(''); }
  };
  const prompt = method ? DETAIL_PROMPT[method] : undefined;
  const when = showDate ? fromDateInput(date) : playedAt ?? Date.now();
  const deckOk = !!deckId && (!chooseDeck || decks.some((d) => d.id === deckId));
  const ok = deckOk && !!outcome && Number.isFinite(when);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ok || !outcome) return;
    onSave({
      deckId, outcome, playedAt: when,
      method: method || undefined,
      detail: prompt && detail.trim() ? detail.trim() : undefined,
      turn: numOrUndef(turn),
      players: numOrUndef(players),
      opponents: opponents.split(',').map((s) => s.trim()).filter(Boolean),
      notes: notes.trim() || undefined,
    });
  };

  return (
    <form className="gr-form" onSubmit={submit}>
      {top}
      {chooseDeck && (
        <label className="gr-field">
          <span className="label">Your deck</span>
          <select className="input input-sm" value={deckId} onChange={(e) => setDeckId(e.target.value)} aria-label="Your deck">
            <option value="">Choose a deck…</option>
            {decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
      )}
      <div className="gr-field">
        <span className="label">Result</span>
        <div className="status-toggle" role="radiogroup" aria-label="Result">
          {(['win', 'loss', 'draw'] as GameOutcome[]).map((o) => (
            <button key={o} type="button" role="radio" aria-checked={outcome === o} className={`seg gr-seg ${o} ${outcome === o ? 'on' : ''}`} onClick={() => pickOutcome(o)}>{OUTCOME_BUTTON[o]}</button>
          ))}
        </div>
      </div>
      {outcome && (
        <label className="gr-field">
          <span className="label">{outcome === 'win' ? 'Won by' : outcome === 'loss' ? 'Lost to' : 'How'}</span>
          <select className="input input-sm" value={method} onChange={(e) => setMethod(e.target.value as GameMethod | '')} aria-label="How the game ended">
            <option value="">Not saying</option>
            {METHODS[outcome].map(([m, label]) => <option key={m} value={m}>{label}</option>)}
          </select>
        </label>
      )}
      {prompt && (
        <input className="input input-sm" value={detail} onChange={(e) => setDetail(e.target.value)} placeholder={prompt} aria-label={prompt} maxLength={80} />
      )}
      <div className="gr-row">
        <label className="gr-field">
          <span className="label">Turn</span>
          <input className="input input-sm" type="number" min={1} max={99} inputMode="numeric" value={turn} onChange={(e) => setTurn(e.target.value)} placeholder="—" aria-label="Turn the game ended" />
        </label>
        <label className="gr-field">
          <span className="label">Players</span>
          <input className="input input-sm" type="number" min={1} max={12} inputMode="numeric" value={players} onChange={(e) => setPlayers(e.target.value)} placeholder="—" aria-label="Players in the game" />
        </label>
        {showDate && (
          <label className="gr-field">
            <span className="label">Date</span>
            <input className="input input-sm" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date played" />
          </label>
        )}
      </div>
      <label className="gr-field">
        <span className="label">Opposing commanders</span>
        <input className="input input-sm" value={opponents} onChange={(e) => setOpponents(e.target.value)} placeholder="Separated by commas" aria-label="Opposing commanders" />
      </label>
      <label className="gr-field">
        <span className="label">Notes</span>
        <input className="input input-sm" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" aria-label="Notes" maxLength={200} />
      </label>
      {chooseDeck && !decks.length && <p className="muted small">Results are saved against one of your decks. Make a deck first.</p>}
      <div className="gr-actions">
        <button className="btn btn-primary" disabled={!ok}>{saveLabel}</button>
        {onSkip && <button type="button" className="btn" onClick={onSkip}>Don't record</button>}
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        {onDelete && (confirmDelete
          ? <button type="button" className="btn btn-danger" onClick={onDelete}>Delete this result</button>
          : <button type="button" className="btn btn-danger-outline" onClick={() => setConfirmDelete(true)}>Delete</button>)}
      </div>
    </form>
  );
}

/** Save a result: a new row, or a changed copy of an existing one. */
export function saveResult(v: ResultValues, existing: GameResult | undefined, id: string, source: GameResult['source']) {
  const now = Date.now();
  const row: GameResult = { ...v, id, source: existing?.source ?? source, createdAt: existing?.createdAt ?? now, updatedAt: now };
  return gameResultsT.put(row).catch(() => undefined); // failures are reported by the store
}

const newId = () => 'res-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** "7–3 · 70%" with the full counts on hover. */
export function RecordBadge({ r, className = '' }: { r: Record3; className?: string }) {
  return <span className={`record-badge ${className}`} title={recordTitle(r)}>{recordText(r)} · {pctText(r)}</span>;
}

function FormChip({ outcome }: { outcome: GameOutcome }) {
  return <span className={`gr-chip ${outcome}`} title={OUTCOME_LABEL[outcome]}>{OUTCOME_SHORT[outcome]}</span>;
}

const SHOWN = 5;

/** Metrics → Win rate: the deck's record, how it wins and loses, and every game, with manual entry. */
export function WinRateSection({ deck }: { deck: Deck }) {
  const results = useDeckResults(deck.id);
  const [editing, setEditing] = useState<GameResult | 'new' | null>(null);
  const [all, setAll] = useState(false);
  const r = record(results);
  const turns = winTurns(results);
  const wins = methodBreakdown(results, 'win');
  const losses = methodBreakdown(results, 'loss');
  const pods = byPodSize(results);
  const opps = byOpponent(results).slice(0, 8);
  const shown = all ? results : results.slice(0, SHOWN);
  const current = editing && editing !== 'new' ? editing : undefined;

  return (
    <Collapsible id="winrate" title="Win rate" meta={r.games ? <RecordBadge r={r} /> : 'No games yet'}
      right={<button className="link-btn small" onClick={() => setEditing('new')}>+ Add result</button>}>
      {!r.games ? (
        <p className="muted small">
          Record games from the Life tracker (pick this deck for your player, then <b>Record result</b> in the game menu), or add them here.
        </p>
      ) : (
        <>
          <div className="winrate-head">
            <span className="winrate-pct">{pctText(r)}</span>
            <span className="muted small">{r.wins} won · {r.losses} lost{r.draws ? ` · ${r.draws} drawn` : ''} · {r.games} game{r.games === 1 ? '' : 's'}</span>
          </div>
          <div className="winrate-form" aria-label="Recent games, newest first">
            {results.slice(0, 10).map((x) => <FormChip key={x.id} outcome={x.outcome} />)}
          </div>
          {turns.counted > 0 && (
            <p className="small">Wins on turn <b>{Number.isInteger(turns.average) ? turns.average : turns.average!.toFixed(1)}</b> on average · fastest turn <b>{turns.fastest}</b></p>
          )}
          {wins.length > 0 && <Breakdown title="How it wins" rows={wins} total={r.wins} />}
          {losses.length > 0 && <Breakdown title="How it loses" rows={losses} total={r.losses} />}
          {pods.length > 1 && (
            <>
              <h4 className="winrate-sub">By pod size</h4>
              <ul className="top-cards">
                {pods.map((p) => <li key={p.players}><span>{p.players} players</span><RecordBadge r={p.record} /></li>)}
              </ul>
            </>
          )}
          {opps.length > 0 && (
            <>
              <h4 className="winrate-sub">Against</h4>
              <ul className="top-cards">
                {opps.map((o) => <li key={o.name}><span className="truncate">{o.name}</span><RecordBadge r={o.record} /></li>)}
              </ul>
            </>
          )}
          <h4 className="winrate-sub">Games</h4>
          <ul className="winrate-games">
            {shown.map((x) => (
              <li key={x.id}>
                <button className="winrate-game" onClick={() => setEditing(x)} title="Edit or delete">
                  <FormChip outcome={x.outcome} />
                  <span className="truncate">
                    {[methodLabel(x.outcome, x.method) + (x.detail && x.method !== 'other' ? ` (${x.detail})` : x.detail ? `: ${x.detail}` : ''), x.turn ? `T${x.turn}` : '', x.opponents?.length ? `vs ${x.opponents.join(', ')}` : '']
                      .filter(Boolean).join(' · ') || OUTCOME_LABEL[x.outcome]}
                  </span>
                  <span className="muted tiny">{new Date(x.playedAt).toLocaleDateString()}</span>
                </button>
              </li>
            ))}
          </ul>
          {results.length > SHOWN && (
            <button className="link-btn small" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${results.length}`}</button>
          )}
        </>
      )}
      {editing && (
        <Modal onClose={() => setEditing(null)} title={current ? 'Edit result' : 'Add a result'}>
          <ResultForm
            initial={current ? { ...current, opponents: current.opponents ?? [] } : { deckId: deck.id, opponents: [] }}
            playedAt={current?.playedAt} notes={current?.notes} showDate
            onSave={(v) => { void saveResult(v, current, current?.id ?? newId(), 'manual'); setEditing(null); }}
            onCancel={() => setEditing(null)}
            onDelete={current ? () => { void gameResultsT.remove(current.id).catch(() => undefined); setEditing(null); } : undefined}
          />
        </Modal>
      )}
    </Collapsible>
  );
}

function Breakdown({ title, rows, total }: { title: string; rows: ReturnType<typeof methodBreakdown>; total: number }) {
  return (
    <>
      <h4 className="winrate-sub">{title}</h4>
      <ul className="winrate-methods">
        {rows.map((m) => (
          <li key={m.method}>
            <div className="winrate-method">
              <span>{m.label}</span>
              <span className="muted small">{m.count} · {Math.round((m.count / total) * 100)}%</span>
            </div>
            <div className="progress thin"><div className="progress-fill" style={{ width: `${(m.count / total) * 100}%` }} /></div>
            {m.details.length > 0 && <div className="muted tiny">{m.details.slice(0, 3).map((d) => (d.count > 1 ? `${d.name} ×${d.count}` : d.name)).join(' · ')}</div>}
          </li>
        ))}
      </ul>
    </>
  );
}
