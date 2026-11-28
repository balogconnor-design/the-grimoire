// PDFs from a flatbed scanner, turned into one image per page so the scanner reads them like photos.
// pdf.js is loaded only when someone picks a PDF. Its worker and image decoders come from the app's
// own files under /pdfjs/ (served and copied by vite.config.ts), never a CDN: the CSP only allows our scripts.

/** Pages read from one PDF at most; a scanner's batch of binder pages is far less. */
export const MAX_PDF_PAGES = 40;
/** Scanners mostly save 300 dpi; rendering finer only enlarges the embedded image. */
const DPI = 300;
/** Same cap as the OCR's source image (MAX_SOURCE in ocr.ts), so nothing is rendered just to be shrunk. */
const MAX_SIDE = 4000;

export const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

export interface PdfPages { pages: File[]; total: number }

/** Render each page of `file` (up to MAX_PDF_PAGES) to a JPEG named after the PDF and page. */
export async function pdfPages(file: File, onPage?: (n: number, of: number) => void): Promise<PdfPages> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js';
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), wasmUrl: '/pdfjs/wasm/', enableXfa: false });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    await task.destroy();
    if ((e as Error).name === 'PasswordException') throw new Error(`${file.name} is password protected`);
    throw new Error(`${file.name} couldn't be opened as a PDF`);
  }
  try {
    const total = doc.numPages;
    const count = Math.min(total, MAX_PDF_PAGES);
    const base = file.name.replace(/\.pdf$/i, '');
    const pages: File[] = [];
    for (let n = 1; n <= count; n++) {
      onPage?.(n, count);
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 }); // in points, 72 to the inch
      const scale = Math.min(DPI / 72, MAX_SIDE / Math.max(size.width, size.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.95));
      canvas.width = canvas.height = 0; // free the pixels now, not at the next GC
      page.cleanup();
      if (!blob) throw new Error(`Page ${n} of ${file.name} couldn't be drawn`);
      pages.push(new File([blob], count > 1 ? `${base} p${n}.jpg` : `${base}.jpg`, { type: 'image/jpeg' }));
    }
    return { pages, total };
  } finally {
    await task.destroy(); // the document and its worker
  }
}
