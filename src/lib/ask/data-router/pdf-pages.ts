import 'server-only';

/**
 * What a PDF holds, page by page (PLAN M6). A page with text is read as text, for free; a page that
 * is a picture of paper (a scan) has almost no text and an image on it. The two kinds are told apart
 * the way the knowledge library tells them (`ask/ingest/extract.ts`): little text and an image.
 *
 * A scanned page is sent to the model as a picture of that one page, rendered locally, so a long
 * scan is read a few pages at a time and never as one request over the API's size limit. When the
 * renderer is not available the caller sends the whole PDF and names the pages to read.
 */

/** A page with less text than this and an image on it is a scan. */
export const SCAN_MAX_CHARS = 40;
/**
 * A page with an image whose text is thin for its area is a scan too (owner taste pass): a scanned
 * page often carries a stamp, a header or an OCR layer of a few hundred stray characters, which the
 * plain character count took for a text page. Below this many letters and digits per 1,000 square
 * points (an A4 page is about 500) a page with an image is read as a picture.
 */
export const SCAN_MIN_DENSITY = 1.2;

/** Letters and digits per 1,000 square points of the page. */
export function textDensity(text: string, width: number, height: number): number {
  const area = (width * height) / 1000;
  if (!(area > 0)) return 0;
  return (text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) / area;
}

/** A scan: little text and an image, or an image with text too thin for the page's size. */
export function isScannedPage(text: string, imageCount: number, width?: number, height?: number): boolean {
  if (imageCount <= 0) return false;
  const chars = text.trim().length;
  if (chars < SCAN_MAX_CHARS) return true;
  return width !== undefined && height !== undefined && textDensity(text, width, height) < SCAN_MIN_DENSITY;
}
/** At most this many scanned pages of one file are read; the rest are listed as skipped. */
export const SCAN_MAX_PAGES = 30;
/** Scanned pages sent in one model call. */
export const SCAN_PAGES_PER_CALL = 5;
/** Above this size a whole PDF is not sent as one document; only rendered pages are. */
export const WHOLE_PDF_MAX_BYTES = 20 * 1024 * 1024;
const RENDER_WIDTH = 1400;

export interface PdfLayout {
  /** Every page's text, one string per page. */
  pages: string[];
  /** One-based numbers of the scanned pages, in order. */
  scanned: number[];
}

export class PdfUnreadable extends Error {
  constructor() {
    super('This file is not a readable PDF.');
    this.name = 'PdfUnreadable';
  }
}

/**
 * Memory (Dec 2026): pdf.js keeps every page it has worked on, with its decoded images, until the
 * document is destroyed. A scan decodes to tens of megabytes a page, so the document is always
 * destroyed here, and the page inspection (which decodes the images) opens its own copy that
 * unpdf releases page by page. Before this a long scanned PDF held every decoded page at once.
 */
export async function pdfLayout(data: Buffer): Promise<PdfLayout> {
  const { extractText, getDocumentProxy, inspectPages } = await import('unpdf');
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    // pdf.js takes over the buffer it is given, so it gets its own copy.
    pdf = await getDocumentProxy(new Uint8Array(data));
  } catch {
    throw new PdfUnreadable();
  }
  try {
    let pages: string[];
    try {
      pages = (await extractText(pdf, { mergePages: false })).text;
    } catch {
      throw new PdfUnreadable();
    }
    let scanned: number[];
    try {
      // Its own copy of the file, so unpdf lets each page's decoded images go before the next page.
      const inspected = await inspectPages(new Uint8Array(data));
      const sizes = await Promise.all(
        inspected.pages.map(async (_p, i) => {
          try {
            const page = await pdf.getPage(i + 1);
            const [x0, y0, x1, y1] = page.view;
            return { width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) };
          } catch {
            return null;
          }
        }),
      );
      scanned = inspected.pages.flatMap((p, i) =>
        isScannedPage(pages[i] ?? '', p.imageCount, sizes[i]?.width, sizes[i]?.height) ? [i + 1] : [],
      );
    } catch {
      // Without the inspection, a page with almost no text counts as a scan.
      scanned = pages.flatMap((page, i) => (page.trim().length < SCAN_MAX_CHARS ? [i + 1] : []));
    }
    return { pages, scanned };
  } finally {
    await pdf.loadingTask.destroy().catch(() => undefined);
  }
}

/**
 * The scanned pages as JPEG pictures, in the order asked. Null when the renderer cannot run here,
 * so the caller falls back to sending the whole PDF.
 */
export async function renderPdfPages(data: Buffer, pageNumbers: readonly number[]): Promise<Array<{ page: number; jpeg: Buffer }> | null> {
  if (pageNumbers.length === 0) return [];
  let pdf: Awaited<ReturnType<(typeof import('unpdf'))['getDocumentProxy']>> | null = null;
  try {
    const { getDocumentProxy, renderPageAsImage } = await import('unpdf');
    const proxy = await getDocumentProxy(new Uint8Array(data));
    pdf = proxy;
    const out: Array<{ page: number; jpeg: Buffer }> = [];
    for (const page of pageNumbers) {
      const image = await renderPageAsImage(proxy, page, {
        canvasImport: () => import('@napi-rs/canvas'),
        width: RENDER_WIDTH,
        format: 'jpeg',
        quality: 0.8,
      });
      out.push({ page, jpeg: Buffer.from(image) });
      // Only the small JPEG is kept; the page's decoded scan is let go before the next page.
      (await proxy.getPage(page)).cleanup();
    }
    return out;
  } catch (error) {
    console.warn('[ask-vcfo] scanned pages could not be rendered; the whole PDF is sent', error instanceof Error ? error.message.slice(0, 200) : error);
    return null;
  } finally {
    await pdf?.loadingTask.destroy().catch(() => undefined);
  }
}

/** Splits pages into groups for one model call each. */
export function pageGroups<T>(items: readonly T[], size = SCAN_PAGES_PER_CALL): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
