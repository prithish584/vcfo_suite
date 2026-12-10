import type { ReactElement } from 'react';
import { renderToBuffer } from '@react-pdf/renderer';
import { registerFonts } from './fonts';

/** Render a kit template (or any `<Document>` built with `DocFrame`) to PDF bytes. */
export async function renderDocPdf(document: ReactElement): Promise<Buffer> {
  registerFonts();
  return renderToBuffer(document as Parameters<typeof renderToBuffer>[0]);
}
