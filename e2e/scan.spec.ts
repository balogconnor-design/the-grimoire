import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { mockScryfall, SOL_RING } from './scryfall';

// The photo scanner end to end: real OCR (Tesseract, served by the app) on cards drawn in a canvas,
// under the same Content-Security-Policy the hosted site sends, then the review screen and the add.

const CSP = /Content-Security-Policy: (.+)/.exec(readFileSync(new URL('../public/_headers', import.meta.url), 'utf8'))![1].trim();

/** Every page and worker script from the app gets the production CSP header (vite preview sends none). */
async function withCsp(page: Page) {
  await page.context().route(/^http:\/\/localhost:4173\//, async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': CSP } });
  });
}

// Lightning Bolt in two printings (made from the Sol Ring fixture; only the fields the scanner shows).
const bolt = (set: string, cn: string, setName: string) => ({
  ...SOL_RING, id: `bolt-${set}`, oracle_id: 'bolt', name: 'Lightning Bolt', set, set_name: setName, collector_number: cn,
  type_line: 'Instant', finishes: ['nonfoil', 'foil'], prices: { usd: '1.50', usd_foil: '4.00' },
});
const BOLT_M10 = bolt('m10', '146', 'Magic 2010');
const BOLT_2X2 = bolt('2x2', '117', 'Double Masters 2022');

/**
 * A PNG "photo" of two cards on a table: Sol Ring with its collector line (C21 #263), and Lightning
 * Bolt whose collector line is covered by a sleeve sticker (so its printing has to be guessed).
 */
async function cardPhoto(page: Page): Promise<Buffer> {
  const data = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1600; c.height = 1200;
    const g = c.getContext('2d')!;
    g.fillStyle = '#6b6b6b'; g.fillRect(0, 0, c.width, c.height); // table
    const card = (x: number, title: string, type: string, text: string, info?: [string, string]) => {
      const y = 140, w = 630, h = 880;
      g.fillStyle = '#111'; g.fillRect(x, y, w, h); // black border
      g.fillStyle = '#e8e4dc'; g.fillRect(x + 28, y + 28, w - 56, h - 90); // frame
      g.fillStyle = '#111';
      g.font = 'bold 28px Georgia, serif'; g.fillText(title, x + 46, y + 68);
      g.font = '28px Georgia, serif'; g.fillText(type, x + 46, y + 520);
      g.font = '24px Georgia, serif'; g.fillText(text, x + 46, y + 590);
      if (!info) return;
      g.fillStyle = '#eee'; g.font = 'bold 15px Arial, sans-serif';
      g.fillText(info[0], x + 40, y + h - 36);
      g.fillText(info[1], x + 40, y + h - 16);
    };
    card(120, 'Sol Ring', 'Artifact', 'Tap: Add two colorless mana.', ['263/281 R', 'C21 • EN    Mike Bierek']);
    card(850, 'Lightning Bolt', 'Instant', 'Deal 3 damage to any target.');
    return c.toDataURL('image/png').split(',')[1];
  });
  return Buffer.from(data, 'base64');
}

/**
 * A PNG "photo" of a 4-pocket binder page filling the default grid (4% in from each edge): Sol Ring
 * (C21 #263) and Lightning Bolt (M10 #146) on top, two empty sleeves below.
 */
async function binderPhoto(page: Page): Promise<Buffer> {
  const data = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1400; c.height = 1956;
    const g = c.getContext('2d')!;
    g.fillStyle = '#2b2b33'; g.fillRect(0, 0, c.width, c.height); // binder
    const x0 = 56, y0 = 78, pw = 644, ph = 900;
    for (let r = 0; r < 2; r++) for (let k = 0; k < 2; k++) {
      g.fillStyle = '#c9ccd6'; g.fillRect(x0 + k * pw + 3, y0 + r * ph + 3, pw - 6, ph - 6); // sleeve
    }
    const card = (x: number, y: number, title: string, type: string, text: string, info: [string, string]) => {
      const w = 630, h = 880;
      g.fillStyle = '#111'; g.fillRect(x, y, w, h);
      g.fillStyle = '#e8e4dc'; g.fillRect(x + 28, y + 28, w - 56, h - 90);
      g.fillStyle = '#111';
      g.font = 'bold 28px Georgia, serif'; g.fillText(title, x + 46, y + 68);
      g.font = '28px Georgia, serif'; g.fillText(type, x + 46, y + 520);
      g.font = '24px Georgia, serif'; g.fillText(text, x + 46, y + 590);
      g.fillStyle = '#eee'; g.font = 'bold 15px Arial, sans-serif';
      g.fillText(info[0], x + 40, y + h - 36);
      g.fillText(info[1], x + 40, y + h - 16);
    };
    card(x0 + 7, y0 + 10, 'Sol Ring', 'Artifact', 'Tap: Add two colorless mana.', ['263/281 R', 'C21 • EN    Mike Bierek']);
    card(x0 + pw + 7, y0 + 10, 'Lightning Bolt', 'Instant', 'Deal 3 damage to any target.', ['146/249 C', 'M10 • EN    Christopher Moeller']);
    return c.toDataURL('image/png').split(',')[1];
  });
  return Buffer.from(data, 'base64');
}

/**
 * A PDF like a flatbed scanner saves: each page one JPEG at 300 dpi (DCTDecode), nothing else.
 * Written by hand so the test needs no PDF library of its own.
 */
async function scannerPdf(page: Page, png: Buffer, pages: number): Promise<Buffer> {
  const { jpeg, w, h } = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    c.getContext('2d')!.drawImage(img, 0, 0);
    return { jpeg: c.toDataURL('image/jpeg', 0.95).split(',')[1], w: img.width, h: img.height };
  }, png.toString('base64'));
  const image = Buffer.from(jpeg, 'base64');
  const pw = (w * 72) / 300, ph = (h * 72) / 300; // points, so 300 dpi gives the image back pixel for pixel
  const objs: Buffer[] = [];
  const kids = Array.from({ length: pages }, (_, i) => `${3 + i * 3} 0 R`).join(' ');
  objs.push(Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'));
  objs.push(Buffer.from(`<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`));
  for (let i = 0; i < pages; i++) {
    const [pg, content, im] = [3 + i * 3, 4 + i * 3, 5 + i * 3];
    const draw = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    objs[pg - 1] = Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${content} 0 R >>`);
    objs[content - 1] = Buffer.from(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    objs[im - 1] = Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`),
      image, Buffer.from('\nendstream'),
    ]);
  }
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n')];
  const offsets: number[] = [];
  let at = parts[0].length;
  objs.forEach((o, i) => {
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from('\nendobj\n')]);
    offsets.push(at); at += b.length; parts.push(b);
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`));
  return Buffer.concat(parts);
}

test('scan a PDF from a flatbed scanner: each page becomes a photo and is read', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await withCsp(page);
  await mockScryfall(page);
  await page.route('https://api.scryfall.com/cards/collection', async (route) => {
    const ids = route.request().postDataJSON().identifiers as { name?: string; set?: string }[];
    const data = ids.map((x) => (x.name === 'Lightning Bolt' ? BOLT_M10 : SOL_RING));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ object: 'list', data, not_found: [] }) });
  });

  await page.goto('/#/collection');
  await page.getByRole('button', { name: '+ Add cards' }).first().click();
  await page.getByRole('button', { name: 'Scan photos' }).click();
  const pdf = await scannerPdf(page, await cardPhoto(page), 2);
  await page.getByTestId('scan-files').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: pdf });

  // Two pages, two photos; scan just the first.
  await expect(page.getByRole('img', { name: 'Photo 2' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Remove photo 2' }).click();
  await page.getByRole('button', { name: 'Scan photo', exact: true }).click();

  await expect(page.getByText('2 cards found')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('scan-tile').filter({ hasText: 'Lightning Bolt' })).toBeVisible();
  await page.getByRole('button', { name: /Confirmed \(1\)/ }).click();
  await expect(page.getByTestId('scan-tile').filter({ hasText: 'Sol Ring' })).toContainText('C21 #263');
  expect(errors).toEqual([]);
});

test('scan a binder page: a grid over the pockets, each read as one card, empty pockets skipped', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await withCsp(page);
  await mockScryfall(page);
  await page.route('https://api.scryfall.com/cards/collection', async (route) => {
    const ids = route.request().postDataJSON().identifiers as { name?: string; set?: string }[];
    const data = ids.map((x) => (x.name === 'Lightning Bolt' || x.set === 'm10' ? BOLT_M10 : SOL_RING));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ object: 'list', data, not_found: [] }) });
  });

  await page.goto('/#/collection');
  await page.getByRole('button', { name: '+ Add cards' }).first().click();
  await page.getByRole('button', { name: 'Scan photos' }).click();
  await page.getByTestId('scan-files').setInputFiles({ name: 'binder.png', mimeType: 'image/png', buffer: await binderPhoto(page) });

  await page.getByRole('button', { name: 'Binder grid for photo 1' }).click();
  await expect(page.getByRole('img', { name: 'Binder page' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Top-left corner' })).toBeVisible();
  await page.getByRole('button', { name: '4-pocket (2 × 2)' }).click();
  await page.getByRole('button', { name: 'Use grid (4 pockets)' }).click();
  await expect(page.getByText('2 × 2 grid')).toBeVisible();
  await page.getByRole('button', { name: 'Scan photo', exact: true }).click();

  // Both printings were read from the cards, so nothing needs checking.
  await expect(page.getByText('2 cards found')).toBeVisible({ timeout: 90_000 });
  const tiles = page.getByTestId('scan-tile');
  await expect(tiles).toHaveCount(2);
  await expect(tiles.nth(0)).toContainText('Sol Ring');
  await expect(tiles.nth(0)).toContainText('C21 #263');
  await expect(tiles.nth(1)).toContainText('Lightning Bolt');
  await expect(tiles.nth(1)).toContainText('M10 #146');
  await expect(tiles.nth(1)).toContainText('Printing read from card');

  await page.getByRole('button', { name: '+ More photos' }).click();
  await expect(page.getByText('2 found · 2 empty')).toBeVisible();
  expect(errors).toEqual([]);
});

test('scan a photo: reads the cards, a printing is read or picked, then they go into the collection', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await withCsp(page);
  await mockScryfall(page);
  // Lookups by set + number or by name, and Lightning Bolt's printings.
  await page.route('https://api.scryfall.com/cards/collection', async (route) => {
    const ids = route.request().postDataJSON().identifiers as { name?: string; set?: string; collector_number?: string }[];
    const data = ids.map((x) => (x.name === 'Lightning Bolt' ? (x.set === '2x2' ? BOLT_2X2 : BOLT_M10) : SOL_RING));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ object: 'list', data, not_found: [] }) });
  });
  await page.route(/https:\/\/api\.scryfall\.com\/cards\/search\?.*oracleid/, (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ object: 'list', total_cards: 2, has_more: false, data: [BOLT_2X2, BOLT_M10] }),
  }));

  await page.goto('/#/collection');
  await page.getByRole('button', { name: '+ Add cards' }).first().click();
  await page.getByRole('button', { name: 'Scan photos' }).click();
  await page.getByTestId('scan-files').setInputFiles({ name: 'cards.png', mimeType: 'image/png', buffer: await cardPhoto(page) });
  await expect(page.getByRole('img', { name: 'Photo 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Scan photo', exact: true }).click();

  // Bolt's printing was guessed, so it's in "Check these"; Sol Ring's was read, so it's under Confirmed (folded).
  await expect(page.getByText('2 cards found')).toBeVisible({ timeout: 90_000 });
  const tiles = page.getByTestId('scan-tile');
  await expect(tiles).toHaveCount(1);
  const boltTile = tiles.filter({ hasText: 'Lightning Bolt' });
  await expect(boltTile).toContainText('Printing guessed');
  await expect(boltTile).toContainText('M10 #146');
  await expect(boltTile.getByRole('img', { name: 'From your photo' })).toBeVisible();
  await page.getByRole('button', { name: /Confirmed \(1\)/ }).click();
  const solTile = tiles.filter({ hasText: 'Sol Ring' });
  await expect(solTile).toContainText('C21 #263');
  await expect(solTile).toContainText('Printing read from card');

  // Pick the right printing of Bolt, make it foil, add two Sol Rings.
  await boltTile.getByRole('button', { name: 'Change printing' }).click();
  await page.getByRole('button', { name: /Lightning Bolt \(2X2 #117\)/ }).click();
  await expect(boltTile).toContainText('2X2 #117');
  await expect(boltTile).toContainText('Printing chosen');
  await boltTile.getByLabel('Finish').selectOption('foil');
  await expect(boltTile).toContainText('$4.00');
  await solTile.getByRole('button', { name: 'One more' }).click();
  await expect(solTile.getByLabel('Quantity')).toHaveText('2');

  await page.getByRole('button', { name: 'Add 3 cards to collection' }).click();
  await expect(page.getByText('Added 3 cards to your collection')).toBeVisible();
  await page.locator('.coll-tabs').getByRole('button', { name: 'Inventory' }).click();
  await expect(page.locator('main')).toContainText('Sol Ring');
  await expect(page.locator('main')).toContainText('Lightning Bolt');
  expect(errors).toEqual([]);
});
