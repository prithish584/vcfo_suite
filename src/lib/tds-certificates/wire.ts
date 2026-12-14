/**
 * TDS certificates — the shapes the API answers with and the page reads (no server imports, so
 * the browser can use them). docs/specs/tds-certificates/PLAN.md.
 */
import type { HoldReason } from './match';

export type TdsFormWire = '16' | '16A';
export type TdsRecipientKindWire = 'employee' | 'vendor' | 'client';
export type TdsShareStatusWire = 'awaiting' | 'sending' | 'sent' | 'failed' | 'rejected';

export interface TdsPeriod {
  form: TdsFormWire;
  fy: string;
  /** `Q1`..`Q4` for Form 16A; empty for Form 16. */
  quarter: string;
}

export interface TdsRecipientDto {
  id: string;
  pan: string;
  name: string;
  email: string;
  kind: TdsRecipientKindWire;
  autoShare: boolean;
}

export interface TdsShareDto {
  id: string;
  fileId: string;
  fileName: string;
  period: string;
  recipientName: string;
  toEmail: string;
  pan: string;
  mode: 'manual' | 'bulk';
  status: TdsShareStatusWire;
  requestedByName: string | null;
  requestedAt: string;
  decidedByName: string | null;
  decidedAt: string | null;
  sentFrom: string | null;
  sentAt: string | null;
  error: string | null;
}

export interface TdsCertificateDto {
  fileId: string;
  fileName: string;
  sizeBytes: number;
  pan: string | null;
  /** True when staff set the PAN by hand. */
  panSetByHand: boolean;
  status: 'matched' | 'held';
  holdReason: HoldReason | null;
  holdText: string | null;
  recipient: TdsRecipientDto | null;
  /** The newest email of this certificate, if any. */
  lastShare: TdsShareDto | null;
  /** Matched, with no email waiting, going or gone to the recipient. */
  ready: boolean;
}

export interface TdsUploadDto {
  id: string;
  fileName: string;
  source: 'upload' | 'sharepoint';
  status: 'staged' | 'applied' | 'discarded';
  pdfCount: number;
  skipped: string[];
  uploadedByName: string | null;
  uploadedAt: string;
  sharepointUrl: string | null;
  sharepointNote: string | null;
}

/** The read card of one staged zip: what it holds and what needs attention before Apply. */
export interface TdsReadCardDto {
  upload: TdsUploadDto;
  matched: number;
  noRecipient: number;
  noPan: number;
  /** Files whose name says another quarter than the one picked. */
  otherQuarter: number;
  /** PDFs over the 3 MB attachment limit. */
  tooLarge: number;
}

export interface TdsBoardDto {
  engagementId: string;
  companyName: string;
  period: TdsPeriod;
  periodLabel: string;
  formName: string;
  mayApprove: boolean;
  /** Saving uploads to SharePoint is switched on for the app (SHAREPOINT_WRITE_ENABLED). */
  sharepointWriteOn: boolean;
  recipients: TdsRecipientDto[];
  certificates: TdsCertificateDto[];
  staged: TdsReadCardDto[];
  uploads: TdsUploadDto[];
  counts: { inZip: number; matched: number; held: number; ready: number; awaiting: number; sent: number; failed: number };
}

export interface TdsSharepointZipDto {
  itemId: string;
  name: string;
  path: string;
  sizeBytes: number;
  modifiedAt: string | null;
}
