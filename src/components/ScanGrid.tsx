import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { loadPhoto, toUrl, type Rotation } from '../lib/scan/ocr';
import { applyMat, defaultGrid, gridCells, MAX_GRID, squareToQuad, type Grid, type Pt, type Quad } from '../lib/scan/grid';

const CORNER_NAMES = ['Top-left', 'Top-right', 'Bottom-right', 'Bottom-left'];
const PRESETS: { label: string; rows: number; cols: number }[] = [
  { label: '9-pocket (3 × 3)', rows: 3, cols: 3 },
  { label: '4-pocket (2 × 2)', rows: 2, cols: 2 },
  { label: '12-pocket (3 × 4)', rows: 3, cols: 4 },
];
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Lay a grid over a binder page photo: drag the four corners onto the page's outer pocket edges (or
 * move them with the arrow keys), and set the rows and columns. Each pocket is then read as one card.
 */
export function ScanGrid({ file, rotation, grid, onSave, onCancel }: {
  file: File;
  rotation: Rotation;
  grid?: Grid;
  onSave: (g: Grid | undefined) => void;
  onCancel: () => void;
}) {
  const [g, setG] = useState<Grid>(grid ?? defaultGrid());
  const [img, setImg] = useState<{ url: string; w: number; h: number } | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // The photo upright, as the scanner will see it, so the corners line up with what gets read.
  useEffect(() => {
    let url: string | undefined;
    let live = true;
    loadPhoto(file, rotation).then(async (c) => {
      url = await toUrl(c);
      if (live) setImg({ url, w: c.width, h: c.height });
      else URL.revokeObjectURL(url);
    }).catch(() => undefined);
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [file, rotation]);

  const move = (i: number, p: Pt) => setG((x) => ({ ...x, corners: x.corners.map((c, k) => (k === i ? { x: clamp(p.x), y: clamp(p.y) } : c)) as Quad }));

  const at = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const onDown = (i: number) => (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(i);
  };
  const onMove = (i: number) => (e: PointerEvent) => { if (drag === i) move(i, at(e)); };
  const onKey = (i: number) => (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.02 : 0.004;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    const c = g.corners[i];
    move(i, { x: c.x + d[0], y: c.y + d[1] });
  };

  // Grid lines, in the same 0-1 coordinates as the corners (the SVG is stretched over the photo).
  const lines = useMemo(() => {
    const m = squareToQuad(g.corners);
    const seg = (u0: number, v0: number, u1: number, v1: number) => [applyMat(m, u0, v0), applyMat(m, u1, v1)];
    const out: Pt[][] = [];
    for (let r = 1; r < g.rows; r++) out.push(seg(0, r / g.rows, 1, r / g.rows));
    for (let c = 1; c < g.cols; c++) out.push(seg(c / g.cols, 0, c / g.cols, 1));
    return out;
  }, [g]);
  const n = gridCells(g.rows, g.cols).length;
  const outline = g.corners.map((p) => `${p.x},${p.y}`).join(' ');
  const counts = Array.from({ length: MAX_GRID }, (_, i) => i + 1);

  return (
    <div className="ie-body">
      <p className="muted small">
        Drag the four corners onto the outer edges of the page's pockets (arrow keys move a selected corner; hold Shift for
        bigger steps), then set the rows and columns. Each pocket is read as one card; empty pockets are skipped.
      </p>
      <div className="scan-grid-sizes">
        {PRESETS.map((p) => (
          <button key={p.label} className={`chip ${g.rows === p.rows && g.cols === p.cols ? 'chip-on' : ''}`} aria-pressed={g.rows === p.rows && g.cols === p.cols}
            onClick={() => setG((x) => ({ ...x, rows: p.rows, cols: p.cols }))}>{p.label}</button>
        ))}
        <label className="small">Rows{' '}
          <select className="input input-sm" value={g.rows} onChange={(e) => setG((x) => ({ ...x, rows: Number(e.target.value) }))}>
            {counts.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
        <label className="small">Columns{' '}
          <select className="input input-sm" value={g.cols} onChange={(e) => setG((x) => ({ ...x, cols: Number(e.target.value) }))}>
            {counts.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
      </div>
      {!img ? <div className="loading">Loading photo…</div> : (
        <div className="scan-grid-wrap">
          <div className="scan-grid" ref={box} style={{ aspectRatio: `${img.w} / ${img.h}`, width: `min(100%, ${(62 * img.w) / img.h}vh)` }}>
            <img src={img.url} alt="Binder page" draggable={false} />
            <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
              <polygon points={outline} />
              {lines.map(([a, b], i) => <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />)}
            </svg>
            {g.corners.map((p, i) => (
              <button key={i} className={`scan-grid-handle ${drag === i ? 'on' : ''}`} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                aria-label={`${CORNER_NAMES[i]} corner`} title={`${CORNER_NAMES[i]} corner: drag, or use the arrow keys`}
                onPointerDown={onDown(i)} onPointerMove={onMove(i)} onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)}
                onKeyDown={onKey(i)} />
            ))}
          </div>
        </div>
      )}
      <div className="ie-actions">
        {grid && <button className="btn btn-ghost" onClick={() => onSave(undefined)}>Read as loose cards</button>}
        <button className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary" disabled={!img} onClick={() => onSave(g)}>Use grid ({n} pocket{n === 1 ? '' : 's'})</button>
      </div>
    </div>
  );
}
