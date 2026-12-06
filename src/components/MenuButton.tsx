import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MoreIcon } from './icons';

export interface MenuItem {
  label: ReactNode;
  onSelect: () => void;
  icon?: ReactNode;
  title?: string;
  danger?: boolean;
  /** Draw a divider above this item. */
  separated?: boolean;
}

/**
 * A "⋯" button that opens a small menu of less-used actions. Closes on a choice, a click outside or Escape
 * (which gives focus back to the button); ↑ ↓ Home End move between items.
 */
export function MenuButton({ items, label = 'More actions', className = '' }: { items: MenuItem[]; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus();
    const away = (e: Event) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const onKey = (e: React.KeyboardEvent) => {
    const els = [...(list.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]') ?? [])];
    const i = els.indexOf(document.activeElement as HTMLButtonElement);
    const go = (n: number) => { e.preventDefault(); els[(n + els.length) % els.length]?.focus(); };
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); btn.current?.focus(); }
    else if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(els.length - 1);
    else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <div className={`menu-wrap ${className}`} ref={wrap} onKeyDown={open ? onKey : undefined}>
      <button
        ref={btn} type="button" className={`btn btn-sm menu-trigger ${open ? 'on' : ''}`} aria-haspopup="menu" aria-expanded={open}
        aria-label={label} title={label} onClick={() => setOpen((o) => !o)}
      ><MoreIcon /></button>
      {open && (
        <div className="menu-list" role="menu" aria-label={label} ref={list}>
          {items.map((it, i) => (
            <button
              key={i} type="button" role="menuitem" title={it.title}
              className={`menu-item ${it.danger ? 'danger' : ''} ${it.separated ? 'separated' : ''}`}
              onClick={() => { setOpen(false); it.onSelect(); }}
            >
              <span className="menu-item-icon" aria-hidden>{it.icon}</span>{it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
