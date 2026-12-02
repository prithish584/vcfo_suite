import 'server-only';

/**
 * MIS — page 1 of the PDF report (the one-page dashboard) as a PNG picture, for the monthly email.
 * The page is drawn the way Ask draws scanned pages (`src/lib/ask/data-router/pdf-pages.ts`): PDF.js
 * through `unpdf`, on the native `@napi-rs/canvas`. The PDF embeds Roboto, so no system font is
 * needed and the ₹ sign draws.
 *
 * A month with short tables leaves the lower part of the page empty, so the picture is cut where
 * the dashboard ends: the empty band and the page footer under it are left out.
 *
 * It fails soft. When the canvas cannot load or the page cannot be drawn, the answer is null and the
 * email goes out without the picture; its text, buttons and attachments do not depend on it.
 */

/** Twice the width the email shows the picture at, so it stays sharp on a dense screen. */
export const PAGE_IMAGE_WIDTH = 1400;
/** An empty band at least this share of the page's height is where the dashboard ends. */
const EMPTY_BAND = 0.08;
/** Page ground kept under the last drawn row, as a share of the picture's width. */
const BOTTOM_MARGIN = 0.024;

/**
 * The row to cut the page at, or null to keep it whole. A row is empty when every pixel on it has
 * the colour of the page's ground (read from the top-left corner). The cut is at the start of the
 * lowest empty band that is tall enough, plus a small margin.
 */
export function dashboardBottom(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): number | null {
  const empty = (y: number) => {
    const row = y * width * 4;
    for (let x = 0; x < width; x += 2) {
      const i = row + x * 4;
      if (Math.abs(rgba[i] - rgba[0]) > 6 || Math.abs(rgba[i + 1] - rgba[1]) > 6 || Math.abs(rgba[i + 2] - rgba[2]) > 6) return false;
    }
    return true;
  };
  const need = Math.round(height * EMPTY_BAND);
  let end = height;
  while (end > 0) {
    while (end > 0 && !empty(end - 1)) end -= 1;
    let start = end;
    while (start > 0 && empty(start - 1)) start -= 1;
    if (end - start >= need && start > 0) return Math.min(height, start + Math.round(width * BOTTOM_MARGIN));
    end = start;
  }
  return null;
}

export async function pdfFirstPagePng(pdf: Uint8Array, width = PAGE_IMAGE_WIDTH): Promise<Buffer | null> {
  try {
    const { getDocumentProxy, renderPageAsImage } = await import('unpdf');
    const canvasModule = await import('@napi-rs/canvas');
    // PDF.js takes over the buffer it is given, so it gets its own copy and the caller can still attach the PDF.
    const doc = await getDocumentProxy(new Uint8Array(pdf));
    const page = Buffer.from(await renderPageAsImage(doc, 1, { canvasImport: async () => canvasModule, width }));
    try {
      const image = await canvasModule.loadImage(page);
      const whole = canvasModule.createCanvas(image.width, image.height);
      whole.getContext('2d').drawImage(image, 0, 0);
      const bottom = dashboardBottom(whole.getContext('2d').getImageData(0, 0, image.width, image.height).data, image.width, image.height);
      if (!bottom || bottom >= image.height) return page;
      const cut = canvasModule.createCanvas(image.width, bottom);
      cut.getContext('2d').drawImage(image, 0, 0);
      return cut.toBuffer('image/png');
    } catch {
      // The whole page is still a good picture when it cannot be cut.
      return page;
    }
  } catch (error) {
    console.warn('[mis] the dashboard picture could not be drawn; the email goes without it', error instanceof Error ? error.message.slice(0, 200) : error);
    return null;
  }
}
