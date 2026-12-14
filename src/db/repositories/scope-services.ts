import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { db } from '@/db/client';
import { engagementObligations } from '@/db/schema';
import type { ScopeServiceId } from '@/lib/scope/client-scope';

/**
 * Services switched off on a client's Scope tab (`engagement_obligations` rows of kind `service`
 * and mode `exclude`). A module leaves such a client out of its pickers, lists and reminders.
 */

/** SQL: true when the engagement in `engagementIdColumn` does not have `service` switched off. */
export function serviceNotOff(engagementIdColumn: AnyPgColumn | SQL, service: ScopeServiceId): SQL {
  return sql`not exists (select 1 from ${engagementObligations} where ${engagementObligations.engagementId} = ${engagementIdColumn} and ${engagementObligations.kind} = 'service' and ${engagementObligations.mode} = 'exclude' and ${engagementObligations.obligationId} = ${service})`;
}

/** Database ids of the engagements that have `service` switched off. */
export async function engagementsWithServiceOff(service: ScopeServiceId): Promise<Set<string>> {
  const rows = await db
    .select({ id: engagementObligations.engagementId })
    .from(engagementObligations)
    .where(and(eq(engagementObligations.kind, 'service'), eq(engagementObligations.mode, 'exclude'), eq(engagementObligations.obligationId, service)));
  return new Set(rows.map((r) => r.id));
}
