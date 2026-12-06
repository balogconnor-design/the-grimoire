import { useEffect, useRef, useState } from 'react';
import type { Deck } from '../types';
import { updateDeck } from '../lib/store';
import { Modal } from './Modal';

/** How long typing pauses before the notes are saved. */
const SAVE_AFTER_MS = 500;

const saveNotes = (deckId: string, text: string) =>
  updateDeck(deckId, (d) => { d.notes = text.trim() ? text : undefined; });

/** Free-text notes for a deck (plan, mulligans, cuts, combo lines). Saved as you type; kept in snapshots and backups. */
export function DeckNotesModal({ deck, onClose }: { deck: Deck; onClose: () => void }) {
  const [text, setText] = useState(deck.notes ?? '');
  const [saved, setSaved] = useState(true);
  const latest = useRef(text);
  latest.current = text;
  const dirty = useRef(false);

  useEffect(() => {
    if (!dirty.current) return;
    setSaved(false);
    const t = setTimeout(() => { saveNotes(deck.id, latest.current); dirty.current = false; setSaved(true); }, SAVE_AFTER_MS);
    return () => clearTimeout(t);
  }, [text, deck.id]);

  // Closing (✕, Esc or Done) saves anything still waiting.
  const close = () => {
    if (dirty.current) saveNotes(deck.id, latest.current);
    onClose();
  };

  return (
    <Modal onClose={close} title={`Notes · ${deck.name}`}>
      <textarea
        className="input deck-notes-text" value={text} autoFocus
        onChange={(e) => { dirty.current = true; setText(e.target.value); }}
        placeholder={'Game plan, mulligan rules, cards to cut, combo lines…'}
        aria-label="Deck notes"
      />
      <div className="deck-notes-foot">
        <span className="muted small">{saved ? 'Saved' : 'Saving…'} · kept in snapshots and backups</span>
        <button className="btn btn-primary btn-sm" onClick={close}>Done</button>
      </div>
    </Modal>
  );
}
