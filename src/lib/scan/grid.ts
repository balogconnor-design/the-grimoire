/**
 * Binder pages: the user lays a grid over the photo (four corners, rows × columns), and each pocket is
 * read as one card. The corners may form any four-sided shape, since a page photographed at a slight
 * angle looks like a trapezoid; each pocket is straightened (a perspective warp) before it's read.
 *
 * The math here is pure and unit-tested; `warpCell` draws on a canvas.
 */
import type { Box } from './detect';

export interface Pt { x: number; y: number }
/** Corners in order top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Pt, Pt, Pt, Pt];

/** A grid over a photo. Corners are fractions (0-1) of the upright photo's width and height. */
export interface Grid { corners: Quad; rows: number; cols: number }

export const MAX_GRID = 5;

/** The starting grid: 3 × 3 (the common 9-pocket page), a little in from the photo's edges. */
export function defaultGrid(rows = 3, cols = 3): Grid {
  const a = 0.04, b = 0.96;
  return { rows, cols, corners: [{ x: a, y: a }, { x: b, y: a }, { x: b, y: b }, { x: a, y: b }] };
}

/** A 3 × 3 projective transform, row by row (the last entry is 1). */
export type Mat = [number, number, number, number, number, number, number, number];

/**
 * The transform taking the unit square onto a quad: (0,0) → top-left, (1,0) → top-right,
 * (1,1) → bottom-right, (0,1) → bottom-left (Heckbert's square-to-quad mapping).
 */
export function squareToQuad(q: Quad): Mat {
  const [p0, p1, p2, p3] = q;
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = det ? (dx3 * dy2 - dx2 * dy3) / det : 0;
  const h = det ? (dx1 * dy3 - dx3 * dy1) / det : 0;
  return [
    p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x,
    p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y,
    g, h,
  ];
}

export function applyMat(m: Mat, u: number, v: number): Pt {
  const w = m[6] * u + m[7] * v + 1;
  return { x: (m[0] * u + m[1] * v + m[2]) / w, y: (m[3] * u + m[4] * v + m[5]) / w };
}

/** A pocket, as its span of the unit square (u across, v down). */
export interface Cell { row: number; col: number; u0: number; v0: number; u1: number; v1: number }

/** The pockets, row by row from the top left (the order they're listed in afterwards). */
export function gridCells(rows: number, cols: number): Cell[] {
  const out: Cell[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) out.push({ row, col, u0: col / cols, v0: row / rows, u1: (col + 1) / cols, v1: (row + 1) / rows });
  }
  return out;
}

/** A pocket's corners in the photo (same order as a Quad). */
export function cellQuad(m: Mat, c: Cell): Quad {
  return [applyMat(m, c.u0, c.v0), applyMat(m, c.u1, c.v0), applyMat(m, c.u1, c.v1), applyMat(m, c.u0, c.v1)];
}

/** The grid's corners in pixels of a `w` × `h` image. */
export const toPixels = (q: Quad, w: number, h: number): Quad => q.map((p) => ({ x: p.x * w, y: p.y * h })) as Quad;

/** Where a straightened pocket's title is: the top sixth (the card may sit a little low in its sleeve). */
export function pocketTitle(b: Box): Box {
  const w = b.x1 - b.x0, h = b.y1 - b.y0;
  return { x0: b.x0 + 0.02 * w, y0: b.y0, x1: b.x1 - 0.02 * w, y1: b.y0 + 0.16 * h };
}

/** Where its set line and collector number are: the bottom-left, below the text box. */
export function pocketInfo(b: Box): Box {
  const w = b.x1 - b.x0, h = b.y1 - b.y0;
  return { x0: b.x0, y0: b.y0 + 0.82 * h, x1: b.x0 + 0.75 * w, y1: b.y1 };
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * One pocket of `src` straightened into its own canvas, about as many pixels as it covers in the photo
 * (at most `maxWidth` wide). `m` maps the unit square onto the grid in `src`'s pixels.
 */
export function warpCell(src: HTMLCanvasElement, m: Mat, cell: Cell, maxWidth = 1000): HTMLCanvasElement | null {
  const q = cellQuad(m, cell);
  let w = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2;
  let h = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
  const s = Math.min(1, maxWidth / w);
  w = Math.round(w * s);
  h = Math.round(h * s);
  if (w < 16 || h < 16) return null;

  // Only the part of the photo under this pocket is read back.
  const sx0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p.x)))), sy0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p.y))));
  const sx1 = Math.min(src.width, Math.ceil(Math.max(...q.map((p) => p.x))) + 1), sy1 = Math.min(src.height, Math.ceil(Math.max(...q.map((p) => p.y))) + 1);
  const sw = sx1 - sx0, sh = sy1 - sy0;
  if (sw < 2 || sh < 2) return null;
  const from = src.getContext('2d', { willReadFrequently: true })!.getImageData(sx0, sy0, sw, sh).data;

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const to = img.data;
  for (let j = 0; j < h; j++) {
    const v = cell.v0 + ((j + 0.5) / h) * (cell.v1 - cell.v0);
    for (let i = 0; i < w; i++) {
      const p = applyMat(m, cell.u0 + ((i + 0.5) / w) * (cell.u1 - cell.u0), v);
      // Bilinear sampling.
      const fx = Math.min(sw - 1.001, Math.max(0, p.x - sx0 - 0.5)), fy = Math.min(sh - 1.001, Math.max(0, p.y - sy0 - 0.5));
      const x = Math.floor(fx), y = Math.floor(fy), ax = fx - x, ay = fy - y;
      const k00 = (y * sw + x) * 4, k10 = k00 + 4, k01 = k00 + sw * 4, k11 = k01 + 4;
      const o = (j * w + i) * 4;
      for (let c = 0; c < 3; c++) {
        to[o + c] = (from[k00 + c] * (1 - ax) + from[k10 + c] * ax) * (1 - ay) + (from[k01 + c] * (1 - ax) + from[k11 + c] * ax) * ay;
      }
      to[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return out;
}
