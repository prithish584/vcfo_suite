import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { bulkCreateLookups, createOnboardingProject, listRegisterProjects } from '@/db/repositories/onboarding-register';
import { publicErrorMessage } from '@/lib/api-error';
import { isFirmWideAdmin } from '@/lib/auth';
import { clientMessagesOn, firmEmailDomains } from '@/lib/notify/outbound-gate';
import {
  SHAREPOINT_COPY,
  SharepointRefused,
  listClientFolders,
  openClientsRoot,
  type ClientsRoot,
} from '@/lib/sharepoint/client-folder';
import { MAX_BULK_ROWS, readOnboardingCsv } from './csv';
import { mergeRegister, registerCounts, type OnboardingRegister, type RegisterSharepoint } from './register';
import type { BulkCreateOutcome, BulkFolder, BulkLookups, BulkPreview } from './types';
import { planBulkRows, previewBulk } from './validate';

/**
 * The server side of the onboarding register and bulk create (client onboarding M5). SharePoint is
 * read as the signed-in person, through their own Microsoft 365 connection (delegated Graph); a
 * person without one still gets the register of projects, with a note to connect.
 *
 * Bulk create runs inside the request, a few rows per call: the page sends the chunks one after
 * another and shows the progress. Every chunk reads the file, the app and SharePoint again and
 * checks each row again, so a chunk that is sent twice skips the rows the first one created.
 * Production has no Inngest keys, and the plan keeps onboarding steps synchronous in small,
 * resumable chunks for that reason.
 */

/** The most rows one create call takes; the page sends a few at a time. */
export const MAX_CHUNK_ROWS = 5;

type FolderRead = { root: ClientsRoot | null; folders: BulkFolder[] | null; sharepoint: RegisterSharepoint };

async function readFolders(ctx: AuthContext): Promise<FolderRead> {
  try {
    const root = await openClientsRoot(ctx);
    const folders = await listClientFolders(root);
    return { root, folders, sharepoint: { state: 'ok', folders: folders.length } };
  } catch (err) {
    if (err instanceof SharepointRefused) {
      return { root: null, folders: null, sharepoint: { state: 'off', code: err.code, message: SHAREPOINT_COPY[err.code] } };
    }
    throw err;
  }
}

/** Today in India time, `YYYY-MM-DD`. */
const todayIst = (now = new Date()) => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);

export async function loadOnboardingRegister(ctx: AuthContext): Promise<OnboardingRegister> {
  const [projects, folderRead] = await Promise.all([listRegisterProjects(ctx), readFolders(ctx)]);
  const rows = mergeRegister(folderRead.folders, projects);
  return { rows, counts: registerCounts(rows), sharepoint: folderRead.sharepoint, canCreate: isFirmWideAdmin(ctx.role) && !ctx.chat };
}

async function lookupsFor(ctx: AuthContext, folders: BulkFolder[] | null): Promise<BulkLookups> {
  const base = await bulkCreateLookups(ctx);
  return { ...base, folders, today: todayIst(), firmDomains: firmEmailDomains(), clientMessagesOn: clientMessagesOn() };
}

/** Checks every row of the file and says what each would become. Writes nothing. */
export async function previewOnboardingCsv(ctx: AuthContext, csv: string): Promise<BulkPreview> {
  if (!isFirmWideAdmin(ctx.role)) throw new Error('not_permitted');
  const read = readOnboardingCsv(csv);
  if (read.rows.length > MAX_BULK_ROWS) throw new Error('too_many_rows');
  const { folders, sharepoint } = await readFolders(ctx);
  const lookups = await lookupsFor(ctx, folders);
  return previewBulk(read, lookups, sharepoint.state === 'off' ? sharepoint.message : null);
}

/** Plain words for the errors `createProjectWithClient` throws. */
const CREATE_ERROR_COPY: Record<string, string> = {
  email_already_registered: 'The client email already signs in to the app.',
  incorporation_date_required: 'The incorporation date is needed for this start.',
  subsidiary_legal_name_required: 'The subsidiary needs its legal name.',
  subsidiary_registered_address_required: 'The subsidiary needs its registered address.',
  client_not_found: 'The client login was not found.',
  not_permitted: 'Only a firm admin may create projects in bulk.',
};

/**
 * Creates the ready rows among `rowNumbers`, in order, one at a time. A row that is not ready (a
 * draft, already in the app, or with an error) is skipped with its reason. A row that fails does
 * not stop the others.
 */
export async function createOnboardingChunk(ctx: AuthContext, csv: string, rowNumbers: number[]): Promise<BulkCreateOutcome[]> {
  if (!isFirmWideAdmin(ctx.role)) throw new Error('not_permitted');
  const read = readOnboardingCsv(csv);
  if (read.rows.length > MAX_BULK_ROWS) throw new Error('too_many_rows');
  if (read.missing.length > 0) throw new Error('missing_columns');
  const { root, folders } = await readFolders(ctx);
  const plans = planBulkRows(read, await lookupsFor(ctx, folders));
  const byRow = new Map(plans.map((p) => [p.rowNumber, p]));

  const out: BulkCreateOutcome[] = [];
  for (const rowNumber of rowNumbers) {
    const plan = byRow.get(rowNumber);
    if (!plan) {
      out.push({ rowNumber, status: 'failed', error: 'The file has no such row.' });
      continue;
    }
    if (plan.status !== 'ready' || !plan.create) {
      out.push({ rowNumber, status: 'skipped', reason: plan.reasons[0] ?? 'The row is not ready.' });
      continue;
    }
    const input = plan.create;
    const link = input.folder && root ? { driveId: root.driveId, folderId: input.folder.id, folderName: input.folder.name } : null;
    try {
      const made = await createOnboardingProject(ctx, input, link);
      await recordAuditEvent(ctx, {
        engagementId: made.engagementId,
        action: 'engagement.create',
        summary: `Created project ${made.companyName} from the onboarding CSV`,
        metadata: {
          origin: 'onboarding_bulk',
          rowNumber,
          clientUserId: made.clientUserId,
          startPoint: input.startPoint,
          trackFrom: input.trackFrom,
          folderLinked: made.folderLinked,
          welcomeEmailSent: false,
        },
      });
      out.push({
        rowNumber,
        status: 'created',
        engagementId: made.engagementId,
        slug: made.slug,
        companyName: made.companyName,
        folderLinked: made.folderLinked,
        note: made.folderNote,
      });
    } catch (err) {
      const code = publicErrorMessage(err, 'create_failed');
      out.push({ rowNumber, status: 'failed', error: CREATE_ERROR_COPY[code] ?? code });
    }
  }
  return out;
}
