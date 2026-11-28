import { describe, expect, it } from 'vitest';
import { applyMat, cellQuad, defaultGrid, gridCells, pocketInfo, pocketTitle, squareToQuad, toPixels, type Quad } from '../src/lib/scan/grid';
import { readPocket, type Box, type Detection } from '../src/lib/scan/detect';
import { NameIndex } from '../src/lib/scan/names';

const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe('binder grid math', () => {
  const trapezoid: Quad = [{ x: 100, y: 50 }, { x: 900, y: 80 }, { x: 980, y: 1200 }, { x: 20, y: 1150 }];

  it('maps the unit square onto the four corners', () => {
    const m = squareToQuad(trapezoid);
    close(applyMat(m, 0, 0), trapezoid[0]);
    close(applyMat(m, 1, 0), trapezoid[1]);
    close(applyMat(m, 1, 1), trapezoid[2]);
    close(applyMat(m, 0, 1), trapezoid[3]);
  });

  it('keeps straight lines straight (a pocket edge stays a line under perspective)', () => {
    const m = squareToQuad(trapezoid);
    const [a, b, c] = [applyMat(m, 0, 1 / 3), applyMat(m, 0.5, 1 / 3), applyMat(m, 1, 1 / 3)];
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    expect(Math.abs(cross)).toBeLessThan(1e-6);
  });

  it('a rectangle splits into even pockets', () => {
    const m = squareToQuad(toPixels(defaultGrid().corners, 1000, 1000));
    const cells = gridCells(3, 3);
    expect(cells).toHaveLength(9);
    expect(cells[0]).toMatchObject({ row: 0, col: 0 });
    expect(cells[5]).toMatchObject({ row: 1, col: 2 });
    const q = cellQuad(m, cells[4]);
    close(q[0], { x: 40 + 920 / 3, y: 40 + 920 / 3 });
    close(q[2], { x: 40 + (2 * 920) / 3, y: 40 + (2 * 920) / 3 });
  });

  it('pocket title and info strips sit at the top and the bottom-left', () => {
    const b: Box = { x0: 0, y0: 0, x1: 630, y1: 880 };
    expect(pocketTitle(b).y1).toBeLessThan(0.2 * 880);
    expect(pocketInfo(b).y0).toBeGreaterThan(0.8 * 880);
    expect(pocketInfo(b).x1).toBeLessThan(630);
  });
});

describe('reading one pocket', () => {
  const index = new NameIndex(['Sol Ring', 'Lightning Bolt', 'Opt', 'Counterspell']);
  const sets = new Set(['c21', 'm10']);
  const box: Box = { x0: 0, y0: 0, x1: 630, y1: 880 };

  it('takes the name from the title bar and the printing from the info strip', () => {
    const d = readPocket(box, { text: 'Sol Ring @', conf: 85 }, '263/281 R\nC21 • EN Mike Bierek', index, sets);
    expect(d).toMatchObject({ matches: [{ name: 'Sol Ring', score: 1 }], set: 'c21', cn: '263', from: 'title' });
  });

  it('an empty pocket gives nothing, and a short name needs a confident reading', () => {
    expect(readPocket(box, { text: '', conf: 0 }, '', index, sets)).toBeNull();
    expect(readPocket(box, { text: 'Opt', conf: 40 }, '', index, sets)).toBeNull();
    expect(readPocket(box, { text: 'Opt', conf: 90 }, '', index, sets)?.matches[0].name).toBe('Opt');
  });

  it('a set line alone still finds the card (by its number)', () => {
    const d = readPocket(box, { text: '~~ //', conf: 20 }, '146/249 C\nM10 • EN', index, sets);
    expect(d).toMatchObject({ matches: [], set: 'm10', cn: '146', from: 'info' });
  });

  it('fills in from the whole-pocket reading when the close-ups fall short', () => {
    const more: Detection[] = [{ matches: [{ name: 'Lightning Bolt', score: 0.95 }], read: 'Lightnlng Bolt', card: box, from: 'title', set: 'm10', cn: '146' }];
    const d = readPocket(box, { text: 'Lghtn Bo', conf: 30 }, 'M10 • EN', index, sets, more);
    expect(d).toMatchObject({ matches: [{ name: 'Lightning Bolt' }], read: 'Lightnlng Bolt', set: 'm10', cn: '146' });
  });
});
