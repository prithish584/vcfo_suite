import { coreName } from '@/lib/ask/data-router/lock';
import { emailSchema } from '@/lib/api/schemas';
import { START_POINT_LABEL, defaultTrackFrom } from '@/lib/projects/start-point';
import { matchClientFolder } from '@/lib/sharepoint/match';
import { CIN_PATTERN, parseDay, parseMonth, parseStartPhase } from './values';
import type {
  BulkCreateInput,
  BulkCsvRead,
  BulkFolder,
  BulkLookups,
  BulkPerson,
  BulkPreview,
  BulkRawRow,
  BulkRowPlan,
  BulkRowStatus,
} from './types';

/**
 * Checks each row of the onboarding CSV against the app and SharePoint (client onboarding M5) and
 * says what it becomes: ready to create, a draft (no client email), already in the app, or an
 * error to fix. It is pure: the server reads the lookups fresh for every preview and every chunk
 * it creates, so a row is checked again just before it is created.
 */

type PersonMatch = { ok: true; ids: string[] } | { ok: false; reason: string };

const collapse = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * People a Lead or Manager cell names, by email or by full name. Several people are separated by a
 * semicolon. A name two people share is refused, so the row has to use the email.
 */
export function matchPeople(cell: string, people: readonly BulkPerson[], role: 'lead' | 'manager'): PersonMatch {
  const word = role === 'lead' ? 'project lead' : 'manager';
  const tokens = cell
    .split(/[;\n]/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return { ok: false, reason: `No ${word} is named.` };
  const ids: string[] = [];
  for (const token of tokens) {
    const want = collapse(token);
    const byEmail = people.filter((p) => p.email.toLowerCase() === want);
    const found = byEmail.length > 0 ? byEmail : people.filter((p) => collapse(p.name) === want);
    if (found.length === 0) return { ok: false, reason: `No ${word} matches "${token}". Use their email as it is in People.` };
    if (found.length > 1) return { ok: false, reason: `Two ${word}s are named "${token}". Use the email instead.` };
    if (!ids.includes(found[0]!.id)) ids.push(found[0]!.id);
  }
  return { ok: true, ids };
}

/** The company a folder stands for: the text in brackets when there is some ("Nimbus (Nimbus Softworks India Private limited)"). */
export function companyFromFolder(folder: string): string {
  const inner = /\(([^()]+)\)\s*$/.exec(folder)?.[1]?.trim();
  return inner || folder.trim();
}

type FolderPick = { folder: BulkFolder | null; warning: string | null };

/** The folder a row links: the one named exactly, else the one the name or the company matches. */
function pickFolder(folderText: string, companyName: string, folders: readonly BulkFolder[] | null): FolderPick {
  if (folders === null) {
    return { folder: null, warning: folderText ? 'The folder was not checked, because SharePoint could not be read. Link it later from the project.' : null };
  }
  if (folderText) {
    const exact = folders.find((f) => f.name.trim().toLowerCase() === folderText.toLowerCase());
    if (exact) return { folder: exact, warning: null };
    const near = matchClientFolder(folderText, folders);
    if (near.kind === 'one') return { folder: near.folder, warning: `Linked to the folder "${near.folder.name}", the closest name under Clients.` };
    return { folder: null, warning: `No folder "${folderText}" under Clients. The project is created without a folder link.` };
  }
  const byCompany = matchClientFolder(companyName, folders);
  if (byCompany.kind === 'one') return { folder: byCompany.folder, warning: `Linked to the folder "${byCompany.folder.name}", found by the company name.` };
  return { folder: null, warning: null };
}

const emailDomain = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase();

function planRow(raw: BulkRawRow, lookups: BulkLookups): Omit<BulkRowPlan, 'status'> & { errors: string[]; exists: string | null; draft: string | null } {
  const v = raw.values;
  const errors: string[] = [];
  const warnings: string[] = [];

  // Company: the column, else the folder's name.
  let companyName = v.company.trim();
  if (!companyName && v.folder) {
    companyName = companyFromFolder(v.folder);
    warnings.push(`The company name was taken from the folder: "${companyName}".`);
  }
  if (!companyName) errors.push('The company name is missing.');
  if (companyName.length > 120) errors.push('The company name is longer than 120 characters.');

  // Client email: none keeps the row a draft.
  let clientEmail = '';
  let draft: string | null = null;
  if (!v.clientEmail) {
    draft = 'No client email, so the row stays a draft. Add an email to create it.';
  } else {
    const parsed = emailSchema.safeParse(v.clientEmail);
    if (!parsed.success) errors.push(`"${v.clientEmail}" is not an email address.`);
    else {
      clientEmail = parsed.data;
      if (lookups.takenEmails.has(clientEmail)) {
        errors.push(`${clientEmail} already signs in to the app. Use another address, for example a plus address such as name+client@sbcllp.in.`);
      } else if (!lookups.clientMessagesOn && !lookups.firmDomains.includes(emailDomain(clientEmail))) {
        warnings.push('Client messages are off, so this address gets nothing. A firm test address such as name+client@sbcllp.in shows what the client would get.');
      }
    }
  }

  // Start phase and its dates.
  const startPoint = parseStartPhase(v.startPhase);
  if (!v.startPhase) errors.push('The start phase is missing. Use Incorporation, Registrations or Compliances.');
  else if (!startPoint) errors.push(`"${v.startPhase}" is not a start phase. Use Incorporation, Registrations or Compliances.`);
  const laterStart = startPoint !== null && startPoint !== 'incorporation';

  let incorporationDate: string | null = null;
  if (v.incorporationDate) {
    const day = parseDay(v.incorporationDate);
    if (!day.ok) errors.push(`"${v.incorporationDate}" is not a date. Use DD-MM-YYYY.`);
    else if (day.iso > lookups.today) errors.push('The incorporation date is in the future.');
    else {
      incorporationDate = day.iso;
      if (day.monthFirst) warnings.push(`The incorporation date was read month first, as ${day.iso}.`);
    }
  } else if (laterStart) {
    errors.push(`A ${START_POINT_LABEL[startPoint!]} start needs the incorporation date.`);
  }

  let trackFrom: string | null = null;
  if (laterStart) {
    if (v.trackFrom) {
      trackFrom = parseMonth(v.trackFrom);
      if (!trackFrom) errors.push(`"${v.trackFrom}" is not a month. Use a month such as Apr 2026.`);
    } else {
      trackFrom = defaultTrackFrom(lookups.today);
      warnings.push(`No track-from month, so compliances are tracked from ${trackFrom.slice(0, 7)}, the start of this financial year.`);
    }
    if (trackFrom && incorporationDate && trackFrom < `${incorporationDate.slice(0, 7)}-01`) {
      warnings.push('The track-from month is before the company was incorporated.');
    }
    if (trackFrom && trackFrom > lookups.today) warnings.push('The track-from month has not started yet, so no period is tracked yet.');
  } else if (startPoint === 'incorporation' && (v.trackFrom || v.incorporationDate)) {
    warnings.push('The dates are not used for an Incorporation start.');
    incorporationDate = null;
  }

  // CIN: optional, but a wrong one is refused rather than stored.
  const cin = v.cin ? v.cin.toUpperCase().replace(/\s+/g, '') : null;
  if (cin && !CIN_PATTERN.test(cin)) errors.push(`"${v.cin}" is not a CIN.`);

  // The team.
  const leads = matchPeople(v.lead, lookups.leads, 'lead');
  if (leads.ok === false) errors.push(leads.reason);
  const managers = matchPeople(v.manager, lookups.managers, 'manager');
  if (managers.ok === false) errors.push(managers.reason);

  // A subsidiary that starts after incorporation needs its registered address on the record.
  const parentCompany = v.parentCompany.trim() || null;
  const registeredAddress = v.registeredAddress.trim() || null;
  if (parentCompany && laterStart && !registeredAddress) {
    errors.push('A subsidiary that starts after incorporation needs its registered address.');
  }

  const { folder, warning: folderWarning } = pickFolder(v.folder, companyName, lookups.folders);
  if (folderWarning) warnings.push(folderWarning);

  // Already in the app: the same folder linked, or a project with the same company name.
  let exists: string | null = null;
  let existingProjectId: string | null = null;
  const linked = folder ? lookups.projects.find((p) => p.sharepointFolderId === folder.id) : undefined;
  const want = coreName(companyName);
  const named = want ? lookups.projects.find((p) => coreName(p.companyName) === want) : undefined;
  if (linked) {
    exists = `The folder is already linked to the project "${linked.companyName}".`;
    existingProjectId = linked.id;
  } else if (named) {
    exists = `The project "${named.companyName}" is already in the app.`;
    existingProjectId = named.id;
  }

  const create: BulkCreateInput | null =
    startPoint && leads.ok && managers.ok
      ? {
          companyName,
          clientEmail,
          startPoint,
          incorporationDate: laterStart ? incorporationDate : null,
          trackFrom: laterStart ? trackFrom : null,
          cin: cin && CIN_PATTERN.test(cin) ? cin : null,
          leadIds: leads.ids,
          managerIds: managers.ids,
          parentCompany,
          registeredAddress,
          folder,
        }
      : null;

  return {
    rowNumber: raw.rowNumber,
    folderText: v.folder,
    companyText: companyName,
    reasons: [],
    warnings,
    create,
    existingProjectId,
    errors,
    exists,
    draft,
  };
}

/** The plan for every row, with rows that repeat a company, folder or email in the file refused. */
export function planBulkRows(read: BulkCsvRead, lookups: BulkLookups): BulkRowPlan[] {
  const seenCompany = new Map<string, number>();
  const seenFolder = new Map<string, number>();
  const seenEmail = new Map<string, number>();
  return read.rows.map((raw) => {
    const p = planRow(raw, lookups);
    const company = coreName(p.companyText);
    const folderId = p.create?.folder?.id ?? '';
    const email = p.create?.clientEmail ?? '';
    const repeat = (seen: Map<string, number>, key: string, what: string) => {
      if (!key) return;
      const first = seen.get(key);
      if (first !== undefined) p.errors.push(`The same ${what} as row ${first}.`);
      else seen.set(key, raw.rowNumber);
    };
    repeat(seenCompany, company, 'company');
    repeat(seenFolder, folderId, 'folder');
    repeat(seenEmail, email, 'client email');

    let status: BulkRowStatus;
    let reasons: string[];
    if (p.errors.length > 0) {
      status = 'error';
      reasons = p.errors;
    } else if (p.exists) {
      status = 'exists';
      reasons = [p.exists];
    } else if (p.draft) {
      status = 'draft';
      reasons = [p.draft];
    } else {
      status = 'ready';
      reasons = [];
    }
    return {
      rowNumber: p.rowNumber,
      folderText: p.folderText,
      companyText: p.companyText,
      status,
      reasons,
      warnings: p.warnings,
      create: status === 'ready' ? p.create : null,
      existingProjectId: status === 'exists' ? p.existingProjectId : null,
    };
  });
}

/** The whole preview: the plan, the counts per status and the file's header findings. */
export function previewBulk(read: BulkCsvRead, lookups: BulkLookups, sharepointNote: string | null): BulkPreview {
  const rows = read.missing.length > 0 ? [] : planBulkRows(read, lookups);
  const counts: Record<BulkRowStatus, number> = { ready: 0, draft: 0, exists: 0, error: 0 };
  for (const r of rows) counts[r.status] += 1;
  return { headerMode: read.headerMode, missing: read.missing, ignored: read.ignored, rows, counts, sharepointNote };
}
