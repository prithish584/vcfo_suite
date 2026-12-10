import 'server-only';

import { createElement } from 'react';
import { date as docDate } from '@/lib/doc-kit';
import { renderDocPdf } from '@/lib/doc-kit/pdf';
import { Brief } from './pdf-brief-document';
import { standardDownloadName } from '@/lib/files/download-name';
import type { BriefItem } from './pdf-brief-types';
import { StatusBriefDocument } from './pdf-status-brief-document';
import type { StatusBrief } from './status-brief';

export { BRIEF_DISCLAIMER, type BriefItem } from './pdf-brief-types';

/**
 * Branded PDF brief of saved explanations (F3) — for the client to forward to
 * their parent company.
 */

export async function renderBriefPdf(input: {
  items: BriefItem[];
  companyName: string;
  firmName: string;
  now?: Date;
}): Promise<Buffer> {
  const date = docDate(input.now ?? new Date());
  return renderDocPdf(createElement(Brief, { items: input.items, companyName: input.companyName, firmName: input.firmName, date }));
}

/** C4: the monthly status brief as a PDF. */
export async function renderStatusBriefPdf(input: { brief: StatusBrief; firmName: string; now?: Date }): Promise<Buffer> {
  const date = docDate(input.now ?? new Date());
  return renderDocPdf(createElement(StatusBriefDocument, { brief: input.brief, date }));
}

/** GL-08: `<Title or Brief>_<Client>_<DD-MM-YYYY>.pdf`. */
export function briefFilename(companyName: string, single?: string, on: Date = new Date()): string {
  return standardDownloadName(single?.trim() || 'Brief', companyName, 'pdf', on);
}
