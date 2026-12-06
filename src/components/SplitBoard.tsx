import { useMemo, useState, type DragEvent } from 'react';
import type { Board, Deck, DeckEntry } from '../types';
import { boardCount, boardEntries, boardPrice, entryPrice, formatUSD, manaCost } from '../lib/rules';
import { addCard, moveEntry, removeEntry, setQty } from '../lib/actions';
import { entrySorter, type SortBy } from '../lib/deckGroups';
import { ENTRY_DRAG, isCardDrag, isEntryDrag, readCardDrag, readEntryDrag } from '../lib/dnd';
import { pinOnRightClick } from '../lib/viewPanel';
import { CardModal } from './CardModal';
import { ManaCost } from './Mana';
import { hideArt, hoverArtProps } from './HoverArt';
import { useToast } from './Toast';
import { ToLeftIcon, TrashIcon } from './icons';

export const BOARD_LABEL: Record<Board, string> = { main: 'Main', side: 'Sideboard', maybe: 'Maybeboard' };

/**
 * The second board shown beside Main on a wide deck list (Sideboard or Maybeboard): compact rows.
 * Drag rows between the two columns to move cards, drop search results here to add them to this board,
 * and drag a row onto the view panel to pin it.
 */
export function SplitBoard({ deck, board, sortBy, priceSkips }: {
  deck: Deck; board: Exclude<Board, 'main'>; sortBy: SortBy; priceSkips?: ReadonlyMap<string, number>;
}) {
  const toast = useToast();
  const [open, setOpen] = useState<DeckEntry | null>(null);
  const [over, setOver] = useState<'add' | 'move' | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const entries = useMemo(() => [...boardEntries(deck, board)].sort(entrySorter(sortBy)), [deck, board, sortBy]);

  // Accept search results (add here) and rows from the main list (move here); our own rows are ignored.
  const accepts = (e: DragEvent) => isCardDrag(e.dataTransfer) || (isEntryDrag(e.dataTransfer) && !dragging);
  const onDragOver = (e: DragEvent) => {
    if (!accepts(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = isCardDrag(e.dataTransfer) ? 'copy' : 'move';
    const kind = isCardDrag(e.dataTransfer) ? 'add' : 'move';
    if (over !== kind) setOver(kind);
  };
  const onDragLeave = (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); };
  const onDrop = (e: DragEvent) => {
    setOver(null);
    const card = readCardDrag(e.dataTransfer);
    if (card) {
      e.preventDefault();
      e.stopPropagation();
      toast(addCard(deck.id, card, 1, board), 'success');
      return;
    }
    const uid = readEntryDrag(e.dataTransfer);
    const entry = uid ? deck.entries.find((x) => x.uid === uid) : undefined;
    if (!entry || entry.board === board) return;
    e.preventDefault();
    e.stopPropagation();
    if (entry.uid === deck.commanderUid) { toast('The commander stays in the main deck', 'info'); return; }
    moveEntry(deck.id, entry.uid, board);
    toast(`Moved ${entry.card.name} to ${BOARD_LABEL[board]}`);
  };

  return (
    <div className={`split-board split-${board} ${over ? 'drop-on' : ''}`} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}
      onMouseLeave={hideArt} aria-label={BOARD_LABEL[board]}>
      <div className="split-board-head">
        <span className="split-board-title">
          {BOARD_LABEL[board]}
          <span className="split-board-note">{board === 'maybe' ? 'Ideas · not in the deck' : 'Outside the main deck'}</span>
        </span>
        <span className="group-count">{boardCount(deck, board)}</span>
        <span className="group-price">{formatUSD(boardPrice(deck, board, priceSkips))}</span>
      </div>
      {over && <div className="drop-hint">Drop to {over} to {BOARD_LABEL[board]}</div>}
      {entries.length === 0 ? (
        <div className="empty small">Nothing in the {BOARD_LABEL[board].toLowerCase()} yet. Drag cards here from search or the main deck.</div>
      ) : (
        <ul className="entries split-entries">
          {entries.map((e) => (
            <li key={e.uid} className={`entry ${dragging === e.uid ? 'dragging' : ''}`} {...hoverArtProps(e.card)}
              onContextMenu={pinOnRightClick(e.card, e.uid, hideArt)}
              draggable title="Drag onto the main deck to move it there, or onto the view panel to pin it"
              onDragStart={(ev) => {
                ev.dataTransfer.setData(ENTRY_DRAG, e.uid);
                ev.dataTransfer.setData('text/plain', e.card.name);
                ev.dataTransfer.effectAllowed = 'copyMove';
                hideArt();
                setDragging(e.uid);
              }}
              onDragEnd={() => setDragging(null)}>
              <div className="qty-ctrl">
                <button className="icon-btn sm" onClick={() => setQty(deck.id, e.uid, e.qty - 1)} aria-label="Remove one">−</button>
                <span className="qty">{e.qty}</span>
                <button className="icon-btn sm" onClick={() => setQty(deck.id, e.uid, e.qty + 1)} aria-label="Add one">+</button>
              </div>
              <div className="entry-main">
                <button className="entry-name" onClick={() => { hideArt(); setOpen(e); }}><span className="truncate">{e.card.name}</span></button>
              </div>
              <ManaCost cost={manaCost(e.card)} size={14} />
              <span className="entry-price">{formatUSD(entryPrice(e, priceSkips))}</span>
              <div className="entry-actions">
                <button className="icon-btn sm" title="Move to the main deck" aria-label={`Move ${e.card.name} to the main deck`}
                  onClick={() => { moveEntry(deck.id, e.uid, 'main'); toast(`Moved ${e.card.name} to Main`); }}><ToLeftIcon /></button>
                <button className="icon-btn sm danger" title="Remove" aria-label={`Remove ${e.card.name}`} onClick={() => removeEntry(deck.id, e.uid)}><TrashIcon /></button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <CardModal card={open.card} deckId={deck.id} entryUid={open.uid} onClose={() => setOpen(null)}
          siblings={entries.map((x) => ({ card: x.card, entryUid: x.uid }))} />
      )}
    </div>
  );
}
