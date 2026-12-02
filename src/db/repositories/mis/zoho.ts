import 'server-only';
import type { AuthContext } from '@/auth/guards';
import { connFor, getFirmConnection, type ConnectionRow } from '@/db/repositories/integrations/connections';
import { listFirmOrgs } from '@/db/repositories/integrations/hub';
import { listInvoices } from '@/lib/integrations/zoho/books';
import { ZohoApiError } from '@/lib/integrations/zoho/client';
import { zohoConfigured } from '@/lib/integrations/zoho/oauth';
import { monthLabel } from '@/lib/mis/format';
import { revenueFromBooksInvoices } from '@/lib/mis/sales/zoho-invoices';
import type { MisZohoDto } from '@/lib/mis/wire';
import { updateBookSettings } from './books';
import { conflict, invalid, managedBook, MisError, MONTH, scopedBook, type BookRow } from './shared';
import { stageSalesParties, type StagedUpload } from './uploads';

/**
 * MIS — Sync from Zoho (owner, 2 Dec 2026). A book may name its client's Zoho Books organisation
 * on the firm's Zoho connection (`settings.zohoBooks`, no migration); the month's client revenue is
 * then read from that organisation's invoices and staged as the month's `sales` upload, which waits
 * for Apply exactly like an uploaded file. The Zoho parts are reused, never forked: the firm
 * connection and its discovered organisations (`src/db/repositories/integrations`) and the Books
 * reader (`src/lib/integrations/zoho/books.ts`).
 *
 * Who: anyone who may edit the book reads the state and presses Sync; only whoever manages the
 * book (`manages`, see `shared.ts`) chooses the organisation. The trial balance cannot come from
 * Zoho: Zoho Books documents no trial balance API, so it stays an Excel import.
 */

export type MisZohoWhat = 'sales' | 'tb';

/** The firm's discovered Zoho Books organisations (not Zoho Invoice, CRM and the rest). */
async function booksOrgs(ctx: AuthContext): Promise<Array<{ id: string; name: string }>> {
  const rows = await listFirmOrgs(ctx);
  return rows.filter((r) => r.app === 'books').map((r) => ({ id: r.externalOrgId, name: r.name }));
}

async function stateOf(ctx: AuthContext, book: BookRow, manages: boolean): Promise<MisZohoDto> {
  const configured = zohoConfigured();
  const conn = await getFirmConnection(ctx);
  const orgs = conn ? await booksOrgs(ctx) : [];
  const chosen = book.settings?.zohoBooks ?? null;
  return {
    configured,
    connected: Boolean(conn),
    orgId: chosen?.orgId ?? null,
    // The name as Zoho has it now, else as it was when chosen.
    orgName: chosen ? (orgs.find((o) => o.id === chosen.orgId)?.name ?? chosen.name) : null,
    orgs,
    canChoose: manages,
  };
}

export async function getMisZoho(ctx: AuthContext, bookId: string): Promise<MisZohoDto> {
  const { book, manages } = await scopedBook(ctx, bookId);
  return stateOf(ctx, book, manages);
}

/**
 * Names the book's Zoho Books organisation, or clears it with null. Whoever manages the book only
 * (403 `manager_only`); the firm must be connected to Zoho (409 `zoho_not_connected`) and the
 * organisation must be one of its discovered Books organisations (400 `unknown_zoho_org`).
 */
export async function setMisZohoOrg(ctx: AuthContext, bookId: string, orgId: string | null): Promise<MisZohoDto> {
  const book = await managedBook(ctx, bookId);
  let zohoBooks: { orgId: string; name: string } | undefined;
  if (orgId !== null) {
    const id = typeof orgId === 'string' ? orgId.trim() : '';
    if (!id) throw invalid('unknown_zoho_org');
    if (!(await getFirmConnection(ctx))) throw conflict('zoho_not_connected');
    const org = (await booksOrgs(ctx)).find((o) => o.id === id);
    if (!org) throw invalid('unknown_zoho_org');
    zohoBooks = { orgId: org.id, name: org.name };
  }
  // An undefined key is dropped when the settings are written, which clears the choice.
  const row = await updateBookSettings(ctx, book.id, { settings: { zohoBooks } });
  return stateOf(ctx, row ?? { ...book, settings: { ...book.settings, zohoBooks } }, true);
}

/** First and last day of "YYYY-MM". */
function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** A failed Zoho read, as a code the screen can word: reconnect, or try again. */
function zohoFailure(e: unknown): MisError {
  const message = e instanceof Error ? e.message : '';
  const code = (e as { code?: unknown } | null)?.code;
  if (message === 'zoho_not_connected') return conflict('zoho_not_connected');
  const signIn =
    message === 'zoho_token_unreadable' ||
    code === 'invalid_code' ||
    code === 'invalid_grant' ||
    code === 'access_denied' ||
    (e instanceof ZohoApiError && e.status === 401);
  if (signIn) return conflict('zoho_reconnect');
  console.error('[mis] Zoho read failed', message.slice(0, 200));
  return new MisError(502, 'zoho_read_failed');
}

/**
 * Reads the month's invoices from the book's Zoho Books organisation and stages the revenue per
 * customer as the month's client revenue. Refused with 409 `zoho_not_connected` (keys not set or no
 * firm connection), 409 `zoho_org_not_chosen`, 400 `no_rows` (no invoice to count in the month),
 * 409 `zoho_reconnect` (Zoho refused the saved sign-in) and 502 `zoho_read_failed` (any other
 * Zoho failure, such as the rate limit).
 */
export async function syncMisSalesFromZoho(ctx: AuthContext, bookId: string, month: string): Promise<StagedUpload> {
  const { book } = await scopedBook(ctx, bookId);
  if (!MONTH.test(month ?? '')) throw invalid('bad_month');
  const conn: ConnectionRow | null = zohoConfigured() ? await getFirmConnection(ctx) : null;
  if (!conn) throw conflict('zoho_not_connected');
  const org = book.settings?.zohoBooks;
  if (!org?.orgId) throw conflict('zoho_org_not_chosen');
  const { from, to } = monthRange(month);
  let invoices;
  try {
    invoices = await listInvoices(connFor(conn), org.orgId, from, to, 'books');
  } catch (e) {
    throw zohoFailure(e);
  }
  const revenue = revenueFromBooksInvoices(invoices, { from, to, baseCurrency: book.currency || 'INR' });
  if (!revenue.parties.length) throw invalid('no_rows');
  const warnings = revenue.warnings.slice(0, 20);
  const summary = {
    source: 'zoho_books',
    orgId: org.orgId,
    orgName: org.name,
    month,
    from,
    to,
    invoices: revenue.invoices,
    total: revenue.total,
    parties: revenue.parties,
    warnings,
    readAt: new Date().toISOString(),
  };
  return stageSalesParties(ctx, book, {
    month,
    fileName: `Zoho Books invoices ${monthLabel(month)}`,
    file: { bytes: new TextEncoder().encode(JSON.stringify(summary, null, 2)), ext: 'json', contentType: 'application/json' },
    stats: {
      rows: revenue.invoices,
      periodText: `${from} to ${to}`,
      sheetName: null,
      revenueSource: 'zoho',
      parties: revenue.parties.map((p) => ({ name: p.name, revenue: p.revenue })),
      total: revenue.total,
      warnings,
      source: 'zoho',
    },
  });
}

/** The route's entry point: client revenue syncs; a trial balance is refused (409 `zoho_tb_not_available`). */
export async function syncMisFromZoho(ctx: AuthContext, bookId: string, month: string, what: MisZohoWhat): Promise<StagedUpload> {
  if (what === 'tb') {
    // Scope the book first, so a person who may not see it still reads "not found".
    await scopedBook(ctx, bookId);
    throw conflict('zoho_tb_not_available');
  }
  if (what !== 'sales') throw invalid('bad_what');
  return syncMisSalesFromZoho(ctx, bookId, month);
}
