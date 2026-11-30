import 'server-only';
import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { misEmployeeAliases, misEmployees, misTimesheetColumns } from '@/db/schema';
import type { ColumnSetup } from '@/lib/mis/customers';
import type { TimesheetColumnKind } from '@/lib/mis/model';
import type { MasterEmployee } from '@/lib/mis/timesheet/match';

/**
 * MIS — internal reads of a book's employee master and timesheet columns, for matching an upload and
 * for the dashboard. No AuthContext: every caller has already scoped the book.
 */

export type MasterRow = MasterEmployee & { serviceLineId: string | null; subLine: string | null; department: string | null; active: boolean };

export async function masterOf(bookId: string): Promise<MasterRow[]> {
  const [people, aliases] = await Promise.all([
    db.select().from(misEmployees).where(eq(misEmployees.bookId, bookId)),
    db.select({ employeeId: misEmployeeAliases.employeeId, aliasKey: misEmployeeAliases.aliasKey }).from(misEmployeeAliases).where(eq(misEmployeeAliases.bookId, bookId)),
  ]);
  const byEmployee = new Map<string, string[]>();
  for (const a of aliases) byEmployee.set(a.employeeId, [...(byEmployee.get(a.employeeId) ?? []), a.aliasKey]);
  return people.map((p) => ({
    id: p.id,
    code: p.employeeCode,
    name: p.name,
    aliases: byEmployee.get(p.id) ?? [],
    serviceLineId: p.serviceLineId,
    subLine: p.subLine,
    department: p.department,
    active: p.active,
  }));
}

export type ColumnRow = ColumnSetup & { id: string; key: string };

export async function columnsOf(bookId: string): Promise<ColumnRow[]> {
  const rows = await db.select().from(misTimesheetColumns).where(eq(misTimesheetColumns.bookId, bookId));
  return rows.map((r) => ({ id: r.id, key: r.columnKey, name: r.columnName, kind: r.kind as TimesheetColumnKind, customer: r.customerName }));
}
