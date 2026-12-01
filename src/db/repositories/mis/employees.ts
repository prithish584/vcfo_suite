import 'server-only';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '@/db/client';
import { misEmployeeAliases, misEmployeePeriods, misEmployees, misTimesheetColumns } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import type { TimesheetColumnKind } from '@/lib/mis/model';
import { splitCategory, type AllocRow } from '@/lib/mis/timesheet/import-alloc';
import { codeKey, columnKey, nameKey } from '@/lib/mis/timesheet/match';
import { serviceLinesOf } from './setup';
import { conflict, invalid, managedBook, monthDate, notFound, scopedBook, UUID } from './shared';

/**
 * MIS — the employee master that replaces the hand-kept "Sevice Line Alloc" sheet
 * (docs/specs/mis/PLAN.md, section 8). Each person is set up once with a code, department, fixed
 * service line and sub-line; a later move to another line is written to `mis_employee_periods`, so
 * earlier months keep the old line. Names seen in uploads are kept as aliases, so next month's
 * upload matches without asking. Anyone who may edit the book sets people up (it is part of
 * closing a month); the one-off sheet import is for the book's manager.
 */

export type EmployeeDto = {
  id: string;
  code: string | null;
  name: string;
  department: string | null;
  category: string | null;
  serviceLineId: string | null;
  subLine: string | null;
  active: boolean;
  leftMonth: string | null;
  aliases: string[];
};

type EmployeeRow = typeof misEmployees.$inferSelect;

const COLUMN_KINDS = new Set<TimesheetColumnKind>(['customer', 'internal', 'presales']);

async function assertLine(bookId: string, serviceLineId: string | null | undefined) {
  if (!serviceLineId) return;
  const lines = await serviceLinesOf(bookId);
  if (!lines.some((l) => l.id === serviceLineId)) throw invalid('unknown_service_line');
}

async function scopedEmployee(ctx: AuthContext, employeeId: string): Promise<EmployeeRow> {
  if (!UUID.test(employeeId ?? '')) throw notFound();
  const [row] = await db.select().from(misEmployees).where(eq(misEmployees.id, employeeId)).limit(1);
  if (!row) throw notFound();
  await scopedBook(ctx, row.bookId);
  return row;
}

async function saveAlias(bookId: string, employeeId: string, name: string): Promise<void> {
  const key = nameKey(name);
  if (!key) return;
  const [existing] = await db
    .select({ employeeId: misEmployeeAliases.employeeId })
    .from(misEmployeeAliases)
    .where(and(eq(misEmployeeAliases.bookId, bookId), eq(misEmployeeAliases.aliasKey, key)))
    .limit(1);
  if (existing && existing.employeeId !== employeeId) throw conflict('alias_taken');
  if (!existing) await db.insert(misEmployeeAliases).values({ bookId, aliasKey: key, employeeId });
}

export async function listEmployees(ctx: AuthContext, bookId: string): Promise<EmployeeDto[]> {
  const { book } = await scopedBook(ctx, bookId);
  const [people, aliases] = await Promise.all([
    db.select().from(misEmployees).where(eq(misEmployees.bookId, book.id)).orderBy(asc(misEmployees.name)),
    db.select().from(misEmployeeAliases).where(eq(misEmployeeAliases.bookId, book.id)),
  ]);
  return people.map((p) => ({
    id: p.id,
    code: p.employeeCode,
    name: p.name,
    department: p.department,
    category: p.category,
    serviceLineId: p.serviceLineId,
    subLine: p.subLine,
    active: p.active,
    leftMonth: p.leftMonth,
    aliases: aliases.filter((a) => a.employeeId === p.id).map((a) => a.aliasKey),
  }));
}

export type NewEmployee = {
  code?: string | null;
  name: string;
  department?: string | null;
  category?: string | null;
  serviceLineId?: string | null;
  subLine?: string | null;
  /** YYYY-MM from which the line applies. */
  fromMonth: string;
  /** The name as it appeared in an upload, when it differs from `name`. */
  seenAs?: string | null;
};

/** Sets a person up once (the "new employee" card, or Add on the Employees tab). */
export async function createEmployee(ctx: AuthContext, bookId: string, input: NewEmployee): Promise<EmployeeRow> {
  const { book } = await scopedBook(ctx, bookId);
  const name = input.name?.trim().replace(/\s+/g, ' ');
  if (!name) throw invalid('name_required');
  const from = monthDate(input.fromMonth);
  await assertLine(book.id, input.serviceLineId);
  const code = input.code?.trim() || null;
  if (code) {
    const same = await db.select({ id: misEmployees.id, code: misEmployees.employeeCode }).from(misEmployees).where(eq(misEmployees.bookId, book.id));
    if (same.some((e) => e.code && codeKey(e.code) === codeKey(code))) throw conflict('code_taken');
  }
  const [row] = await db
    .insert(misEmployees)
    .values({
      bookId: book.id,
      employeeCode: code,
      name,
      department: input.department?.trim() || null,
      category: input.category?.trim() || null,
      serviceLineId: input.serviceLineId ?? null,
      subLine: input.subLine?.trim() || null,
    })
    .returning();
  await db.insert(misEmployeePeriods).values({
    employeeId: row.id,
    fromMonth: from,
    serviceLineId: row.serviceLineId,
    subLine: row.subLine,
    department: row.department,
    createdBy: ctx.userId,
  });
  if (input.seenAs && nameKey(input.seenAs) !== nameKey(name)) await saveAlias(book.id, row.id, input.seenAs);
  return row;
}

export type EmployeePatch = {
  name?: string;
  code?: string | null;
  department?: string | null;
  category?: string | null;
  serviceLineId?: string | null;
  subLine?: string | null;
  /** Needed when the line, sub-line or department changes: the first month of the new values. */
  fromMonth?: string;
};

export async function updateEmployee(ctx: AuthContext, employeeId: string, patch: EmployeePatch): Promise<EmployeeRow> {
  const current = await scopedEmployee(ctx, employeeId);
  if (patch.serviceLineId !== undefined) await assertLine(current.bookId, patch.serviceLineId);
  const set: Partial<typeof misEmployees.$inferInsert> = { updatedAt: new Date() };
  if (patch.name !== undefined) {
    const name = patch.name.trim().replace(/\s+/g, ' ');
    if (!name) throw invalid('name_required');
    set.name = name;
  }
  if (patch.code !== undefined) set.employeeCode = patch.code?.trim() || null;
  if (patch.category !== undefined) set.category = patch.category?.trim() || null;
  const moved =
    (patch.serviceLineId !== undefined && patch.serviceLineId !== current.serviceLineId) ||
    (patch.subLine !== undefined && (patch.subLine?.trim() || null) !== current.subLine) ||
    (patch.department !== undefined && (patch.department?.trim() || null) !== current.department);
  if (moved) {
    if (!patch.fromMonth) throw invalid('from_month_required');
    if (patch.serviceLineId !== undefined) set.serviceLineId = patch.serviceLineId;
    if (patch.subLine !== undefined) set.subLine = patch.subLine?.trim() || null;
    if (patch.department !== undefined) set.department = patch.department?.trim() || null;
  }
  const [row] = await db.update(misEmployees).set(set).where(eq(misEmployees.id, current.id)).returning();
  if (moved) {
    await db.insert(misEmployeePeriods).values({
      employeeId: current.id,
      fromMonth: monthDate(patch.fromMonth!),
      serviceLineId: row.serviceLineId,
      subLine: row.subLine,
      department: row.department,
      createdBy: ctx.userId,
    });
  }
  return row;
}

/** Marks a person as having left; earlier months keep them. */
export async function markLeft(ctx: AuthContext, employeeId: string, month: string): Promise<void> {
  const current = await scopedEmployee(ctx, employeeId);
  await db.update(misEmployees).set({ active: false, leftMonth: monthDate(month), updatedAt: new Date() }).where(eq(misEmployees.id, current.id));
}

export async function addAlias(ctx: AuthContext, employeeId: string, name: string): Promise<void> {
  const current = await scopedEmployee(ctx, employeeId);
  if (!nameKey(name ?? '')) throw invalid('name_required');
  await saveAlias(current.bookId, current.id, name);
}

export async function removeAlias(ctx: AuthContext, employeeId: string, aliasKey: string): Promise<void> {
  const current = await scopedEmployee(ctx, employeeId);
  await db
    .delete(misEmployeeAliases)
    .where(and(eq(misEmployeeAliases.bookId, current.bookId), eq(misEmployeeAliases.employeeId, current.id), eq(misEmployeeAliases.aliasKey, aliasKey)));
}

export type AllocImportResult = {
  created: number;
  updated: number;
  /** People who were not in the sheet and are now marked as left from the import month. */
  left: number;
  leftNames: string[];
  /** People marked as left earlier who are in the sheet again, and are active again. */
  rejoined: number;
  unassignedCategories: string[];
};

/**
 * Brings the employee master in line with the "Sevice Line Alloc" sheet (owner, 1 Dec 2026). The
 * sheet is the list of who works here:
 *   - a person in the sheet and in the master is updated (a new service line, sub-line or
 *     department is a new period from `fromMonth`, so earlier months keep the old line);
 *   - a person in the sheet but not in the master is added;
 *   - an active person missing from the sheet is marked as left from `fromMonth` (never deleted,
 *     so earlier months keep their salaries and hours);
 *   - a person marked as left who is in the sheet again is active again.
 * People are matched by employee ID (leading zeros ignored), then by name.
 */
export async function importAllocSheet(ctx: AuthContext, bookId: string, rows: AllocRow[], fromMonth: string): Promise<AllocImportResult> {
  const book = await managedBook(ctx, bookId);
  // An empty sheet would mark everyone as left; refuse it.
  if (rows.length === 0) throw invalid('no_rows');
  const from = monthDate(fromMonth);
  const lines = await serviceLinesOf(book.id);
  const lineByCode = new Map(lines.map((l) => [l.code.toLowerCase(), l.id]));
  const existing = await db.select().from(misEmployees).where(eq(misEmployees.bookId, book.id));
  const byCode = new Map(existing.filter((e) => e.employeeCode).map((e) => [codeKey(e.employeeCode!), e]));
  const byName = new Map(existing.map((e) => [nameKey(e.name), e]));
  const unassigned = new Set<string>();
  const seen = new Set<string>();
  let created = 0;
  let updated = 0;
  let rejoined = 0;

  for (const r of rows) {
    const { line, subLine } = splitCategory(r.category);
    const serviceLineId = lineByCode.get(line.toLowerCase()) ?? null;
    if (!serviceLineId) unassigned.add(r.category);
    const values = { employeeCode: r.code, name: r.name, department: r.department, category: r.category, serviceLineId, subLine };
    const found = (r.code && byCode.get(codeKey(r.code))) || byName.get(nameKey(r.name));
    if (found) {
      if (seen.has(found.id)) continue;
      seen.add(found.id);
      const back = !found.active;
      if (back) rejoined++;
      await db
        .update(misEmployees)
        .set({ ...values, ...(back ? { active: true, leftMonth: null } : {}), updatedAt: new Date() })
        .where(eq(misEmployees.id, found.id));
      if (found.serviceLineId !== serviceLineId || (found.subLine ?? null) !== subLine || (found.department ?? null) !== (r.department ?? null)) {
        // One period per month: a second import for the same month replaces it.
        await db.delete(misEmployeePeriods).where(and(eq(misEmployeePeriods.employeeId, found.id), eq(misEmployeePeriods.fromMonth, from)));
        await db.insert(misEmployeePeriods).values({ employeeId: found.id, fromMonth: from, serviceLineId, subLine, department: r.department, createdBy: ctx.userId });
      }
      updated++;
    } else {
      const [row] = await db.insert(misEmployees).values({ bookId: book.id, ...values }).returning();
      seen.add(row.id);
      await db.insert(misEmployeePeriods).values({ employeeId: row.id, fromMonth: from, serviceLineId, subLine, department: r.department, createdBy: ctx.userId });
      created++;
    }
  }

  const gone = existing.filter((e) => e.active && !seen.has(e.id));
  if (gone.length) {
    await db
      .update(misEmployees)
      .set({ active: false, leftMonth: from, updatedAt: new Date() })
      .where(inArray(misEmployees.id, gone.map((e) => e.id)));
  }
  return { created, updated, left: gone.length, leftNames: gone.map((e) => e.name).sort(), rejoined, unassignedCategories: [...unassigned].sort() };
}

/** Says what a timesheet column is: a customer (optionally grouped under one name), internal or pre-sales. */
export async function mapTimesheetColumn(
  ctx: AuthContext,
  bookId: string,
  input: { name: string; kind: TimesheetColumnKind; customerName?: string | null },
): Promise<void> {
  const { book } = await scopedBook(ctx, bookId);
  const name = input.name?.trim();
  if (!name || !COLUMN_KINDS.has(input.kind)) throw invalid('bad_column');
  const customerName = input.kind === 'customer' ? input.customerName?.trim() || null : null;
  await db
    .insert(misTimesheetColumns)
    .values({ bookId: book.id, columnKey: columnKey(name), columnName: name, kind: input.kind, customerName })
    .onConflictDoUpdate({ target: [misTimesheetColumns.bookId, misTimesheetColumns.columnKey], set: { kind: input.kind, customerName, columnName: name } });
}
