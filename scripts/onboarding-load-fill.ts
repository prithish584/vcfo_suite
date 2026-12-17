/**
 * The loader's "Fill the client's details" step (`--fill <file>`): puts values a person has already
 * read from the client's files into the app's fields, through the same path as Ask VCFO's "Accept
 * all and fill". No model reads anything here; the values and their sources come from the file.
 *
 *   1. Each value names its field-catalog key (src/lib/ask/field-catalog), the same keys Ask uses.
 *   2. `planRows` finds each value's place and runs the screen's own rules on it, as for a card.
 *   3. With --apply the card is saved and accepted as the --as person (`decideChangeset`), so every
 *      write is checked again, audited, and can be undone from the card like any Ask card.
 *
 * Without --apply it prints the rows it would write and stores nothing.
 *
 * The file (keep it outside the repository; it holds client data):
 *   {
 *     "fields":      { "<catalog key>": { "value": "…", "source": "<file name> | <url>" } },
 *     "directors":   [ { "<director.* key without the prefix>": { "value": "…", "source": "…" } } ],
 *     "subscribers": [ { "<subscriber.* key without the prefix>": { "value": "…", "source": "…" } } ]
 *   }
 * A director's or subscriber's values carry their name as the person, so they land on that person's
 * row. Keys the catalog does not know are listed and skipped.
 */
import { readFileSync } from 'node:fs';

import type { AuthContext } from '@/auth/guards';
import { createAskChangeset, getAskChangesetForDecision } from '@/db/repositories/ask-changesets';
import { checklistStateFromRow, getEngagementById } from '@/db/repositories/engagements/read';
import { rowCanApply } from '@/lib/actions/checklist/rules';
import { decideChangeset } from '@/lib/ask/changeset/apply';
import { changesetHash } from '@/lib/ask/changeset/hash';
import type { RowSource } from '@/lib/ask/changeset/types';
import { planRows, type PlacedValue } from '@/lib/ask/data-router/plan';
import { catalogEntry } from '@/lib/ask/field-catalog';
import { exactNumberText, parseJsonExact } from '@/lib/exact-number';

interface SourcedValue {
  value: unknown;
  source?: string;
  note?: string;
}

export interface FillFile {
  fields?: Record<string, SourcedValue>;
  directors?: Array<Record<string, SourcedValue>>;
  subscribers?: Array<Record<string, SourcedValue>>;
}

/** How long the saved card stays open, as for an Ask card. */
const CARD_DAYS = 14;

function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  // The file is read with parseJsonExact, so a long code written as a number arrives as its digits.
  // A number that is still too long to be exact is left out rather than saved with wrong digits.
  if (typeof value === 'number' && exactNumberText(value) === null) return null;
  const s = typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : JSON.stringify(value);
  // "NA" in a workbook means the person has none: nothing is filled for it.
  return s.trim() && !/^(n\/?a|nil|none|not applicable|-+)$/i.test(s.trim()) ? s.trim() : null;
}

/** "COI.pdf | https://…" becomes a record source with the file name and its link as the quote. */
function sourceOf(raw: string | undefined): RowSource {
  const [name, url] = (raw ?? '').split(' | ');
  return { kind: 'record', fileName: name?.trim() || undefined, quote: url?.trim() ? `SharePoint: ${url.trim()}` : undefined };
}

/** Every value in the file as a placed value, and the keys the catalog does not know. */
export function placedFromFile(file: FillFile): { placed: PlacedValue[]; unknown: string[]; files: string[] } {
  const placed: PlacedValue[] = [];
  const unknown: string[] = [];
  const files: string[] = [];
  const add = (key: string, item: SourcedValue, person: string | null) => {
    const value = text(item?.value);
    if (!value) return;
    const entry = catalogEntry(key);
    if (!entry) {
      unknown.push(person ? `${key} (${person})` : key);
      return;
    }
    // A file is attached, never typed: its link is listed for the person to attach.
    if (entry.format === 'file') {
      files.push(`${entry.label}: ${value}`);
      return;
    }
    placed.push({
      entry,
      value: { label: entry.label, value, page: null, person, confidence: 1, targetKey: key },
      source: sourceOf(item.source),
    });
  };

  for (const [key, item] of Object.entries(file.fields ?? {})) add(key, item, null);
  for (const [list, prefix] of [
    [file.directors ?? [], 'director'],
    [file.subscribers ?? [], 'subscriber'],
  ] as const) {
    for (const person of list) {
      // A key may be written with its prefix ("director.name") or without it ("name").
      const get = (key: string) => (person[key] ?? person[`${prefix}.${key}`])?.value;
      const name = text(get('name')) ?? text([get('first_name'), get('middle_name'), get('last_name')].filter(Boolean).join(' '));
      for (const [field, item] of Object.entries(person)) {
        const key = field.includes('.') ? field : `${prefix}.${field}`;
        add(key, item, name);
      }
    }
  }
  return { placed, unknown, files };
}

export async function fillClientDetails(input: {
  ctx: AuthContext;
  engagementId: string;
  file: string;
  apply: boolean;
  heading: (text: string) => void;
}): Promise<void> {
  const { ctx, engagementId, apply, heading } = input;
  heading('Fill the client\'s details');
  const file = parseJsonExact(readFileSync(input.file, 'utf8')) as FillFile;
  const row = await getEngagementById(ctx, engagementId);
  if (!row) throw new Error('the project could not be read as this person.');

  const { placed, unknown, files } = placedFromFile(file);
  const plan = planRows({
    role: ctx.role,
    engagementId: row.id,
    companyName: row.companyName,
    engagement: row,
    state: checklistStateFromRow(row),
    placed,
    instruction: 'Fill the client details read from the client folder at onboarding.',
  });
  const rows = plan.draft.rows;
  const held = rows.filter((r) => r.heldReason);
  // A failed format, answer or validator check is not a hold, but it stops the row when it is applied.
  const blocked = rows.filter((r) => !r.heldReason && !rowCanApply(r.checks));
  console.log(`${placed.length} values read from the file; ${rows.length} rows; ${held.length} held; ${blocked.length} blocked by a check.`);
  for (const r of rows) {
    const why = r.heldReason ?? (rowCanApply(r.checks) ? null : r.checks.find((c) => !c.ok && c.message)?.message ?? 'A check failed.');
    const mark = r.heldReason ? 'held' : why ? 'stop' : 'fill';
    console.log(`  ${mark}  ${r.label}: ${r.sensitive ? '(identity value, masked)' : r.displayNew}${r.displayOld ? `  (was: ${r.sensitive ? 'masked' : r.displayOld})` : ''}${why ? `  — ${why}` : ''}`);
  }
  if (unknown.length) console.log(`Skipped, not in the field catalog: ${unknown.join(', ')}`);
  if (files.length) {
    console.log('Files to attach on the step (a link is not typed into a file field):');
    for (const f of files) console.log(`  + ${f}`);
  }
  if (plan.questions.length) {
    console.log('Questions the rules left open:');
    for (const q of plan.questions) console.log(`  ? ${q}`);
  }
  if (!apply || rows.length === 0) return;

  const now = new Date();
  const contentHash = changesetHash(rows.map((r) => ({ action: r.action, target: r.target, newValue: r.newValue })));
  const changesetId = await createAskChangeset(ctx, {
    draft: { ...plan.draft, title: `Onboarding details for ${row.companyName}` },
    contentHash,
    conversationId: null,
    runId: null,
    expiresAt: new Date(now.getTime() + CARD_DAYS * 86_400_000),
  });
  if (!changesetId) throw new Error('the card could not be saved for this project.');
  const saved = await getAskChangesetForDecision(ctx, changesetId);
  if (!saved) throw new Error('the saved card could not be read back.');
  const accept = saved.rows.filter((r) => r.status === 'proposed').map((r) => r.id);
  if (accept.length === 0) {
    console.log(`Card ${changesetId} saved; every row is held, so nothing was written.`);
    return;
  }
  const result = await decideChangeset(ctx, changesetId, { contentHash: saved.changeset.contentHash, accept });
  console.log(`Card ${changesetId}: ${result.applied} written, ${result.failed} failed, ${result.held} held. Undo from the card if needed.`);
  const after = await getAskChangesetForDecision(ctx, changesetId);
  for (const r of after?.rows ?? []) {
    if (r.status === 'failed') console.log(`  failed  ${r.label}: ${r.error ?? 'no reason given'}`);
  }
}
